/** Recolours indexed PNGs without decoding them, so it works anywhere. */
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

/** Swaps in a palette (or keeps the picture's own) and makes colour 0 see-through. */
export function recolour(b: Uint8Array, palette?: number[][]): Uint8Array {
  if (!pngInfo(b)?.indexed) return b
  const v = new DataView(b.buffer, b.byteOffset)
  const chunk = (type: string, data: Uint8Array) => {
    const c = new Uint8Array(data.length + 12), cv = new DataView(c.buffer)
    cv.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i)
    c.set(data, 8)
    cv.setUint32(8 + data.length, crc(c.subarray(4, 8 + data.length)))
    return c
  }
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
  const all = new Uint8Array(out.reduce((n, x) => n + x.length, 0))
  let at = 0
  for (const x of out) { all.set(x, at); at += x.length }
  return all
}
