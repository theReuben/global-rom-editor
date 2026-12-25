/** Small PNG tools for indexed pictures, with no canvas, so they work anywhere. */
import { unzlibSync, zlibSync } from 'fflate'

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

export interface PngInfo { w: number; h: number; depth: number; indexed: boolean }
export function pngInfo(b: Uint8Array): PngInfo | null {
  if (b.length < 33 || b[0] !== 0x89 || b[1] !== 0x50) return null
  const v = new DataView(b.buffer, b.byteOffset)
  return { w: v.getUint32(16), h: v.getUint32(20), depth: b[24], indexed: b[25] === 3 }
}

/** JASC-PAL text → [r, g, b] colours. */
export function readPal(text: string): number[][] {
  const l = text.split(/\r?\n/)
  if (!l[0]?.startsWith('JASC-PAL')) return []
  return l.slice(3, 3 + Number(l[2])).map((x) => x.trim().split(/\s+/).map(Number)).filter((c) => c.length >= 3 && c.every(Number.isFinite))
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const c = new Uint8Array(data.length + 12), v = new DataView(c.buffer)
  v.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i)
  c.set(data, 8)
  v.setUint32(8 + data.length, crc(c.subarray(4, 8 + data.length)))
  return c
}
function join(out: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(out.reduce((n, x) => n + x.length, 0))
  let at = 0
  for (const x of out) { all.set(x, at); at += x.length }
  return all
}

/** The colour number of every pixel, or null for a kind of PNG we don't use. */
export function pixelsOf(b: Uint8Array): { w: number; h: number; px: Uint8Array } | null {
  const i = pngInfo(b)
  if (!i || (b[25] !== 3 && b[25] !== 0) || (i.depth !== 4 && i.depth !== 8) || b[28] !== 0) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), data: Uint8Array[] = []
  for (let p = 8; p + 12 <= b.length;) { const n = v.getUint32(p); if (String.fromCharCode(...b.subarray(p + 4, p + 8)) === 'IDAT') data.push(b.subarray(p + 8, p + 8 + n)); p += 12 + n }
  const raw = unzlibSync(join(data)), row = Math.ceil((i.w * i.depth) / 8), px = new Uint8Array(i.w * i.h)
  if (raw.length < (row + 1) * i.h) return null
  let up = new Uint8Array(row)
  for (let y = 0; y < i.h; y++) {
    const f = raw[y * (row + 1)], cur = raw.slice(y * (row + 1) + 1, (y + 1) * (row + 1))
    for (let x = 0; x < row; x++) {
      const a = x ? cur[x - 1] : 0, u = up[x], c = x ? up[x - 1] : 0
      if (f === 1) cur[x] += a
      else if (f === 2) cur[x] += u
      else if (f === 3) cur[x] += (a + u) >> 1
      else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); cur[x] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c }
    }
    up = cur
    for (let x = 0; x < i.w; x++) px[y * i.w + x] = i.depth === 8 ? cur[x] : (cur[x >> 1] >> (x & 1 ? 0 : 4)) & 15
  }
  return { w: i.w, h: i.h, px }
}

/** An indexed PNG; colour 0 is see-through. */
export function writePng(w: number, h: number, px: Uint8Array, colours: number[][]): Uint8Array {
  const head = new Uint8Array(13), v = new DataView(head.buffer), raw = new Uint8Array((w + 1) * h)
  v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = 3
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w, (y + 1) * w), y * (w + 1) + 1)
  return join([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Uint8Array.from(colours.flatMap((c) => c.slice(0, 3)))), chunk('tRNS', new Uint8Array([0])), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())])
}

/** Swaps in a palette (or keeps the picture's own) and makes colour 0 see-through. */
export function recolour(b: Uint8Array, palette?: number[][]): Uint8Array {
  if (!pngInfo(b)?.indexed) return b
  const v = new DataView(b.buffer, b.byteOffset)
  const out: Uint8Array[] = [b.subarray(0, 8)]
  for (let p = 8; p + 12 <= b.length;) {
    const len = v.getUint32(p), type = String.fromCharCode(...b.subarray(p + 4, p + 8)), next = p + 12 + len
    if (type === 'PLTE') {
      const old = b.slice(p + 8, p + 8 + len)
      palette?.forEach((c, i) => { if (i * 3 + 2 < old.length) old.set(c.slice(0, 3), i * 3) })
      out.push(chunk('PLTE', old), chunk('tRNS', new Uint8Array([0])))
    } else if (type === 'IHDR' || type === 'IDAT' || type === 'IEND') out.push(b.subarray(p, next))
    p = next
  }
  return join(out)
}

/** The colours in an indexed picture. */
export function paletteOf(b: Uint8Array): number[][] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let p = 8; p + 12 <= b.length; p += 12 + v.getUint32(p)) if (String.fromCharCode(...b.subarray(p + 4, p + 8)) === 'PLTE') { const c = b.subarray(p + 8, p + 8 + v.getUint32(p)); return Array.from({ length: c.length / 3 }, (_, i) => [...c.subarray(i * 3, i * 3 + 3)]) }
  return null
}
