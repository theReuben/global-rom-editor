/** Tiny pixel-art toolkit: an RGBA buffer, shaded shapes and a PNG writer. */
import { deflateSync } from 'node:zlib'

export type RGB = [number, number, number]
export const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB
export const mix = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB

/** Repeatable noise in 0..1. */
export function noise(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

export class Px {
  d: Uint8Array
  constructor(public w: number, public h: number) { this.d = new Uint8Array(w * h * 4) }
  set(x: number, y: number, c: RGB | string | null) {
    x = Math.round(x); y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const i = (y * this.w + x) * 4
    if (!c) { this.d.fill(0, i, i + 4); return }
    const [r, g, b] = typeof c === 'string' ? hex(c) : c
    this.d[i] = r; this.d[i + 1] = g; this.d[i + 2] = b; this.d[i + 3] = 255
  }
  get(x: number, y: number): RGB | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null
    const i = (y * this.w + x) * 4
    return this.d[i + 3] ? [this.d[i], this.d[i + 1], this.d[i + 2]] : null
  }
  rect(x: number, y: number, w: number, h: number, c: RGB | string | null) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c)
    return this
  }
  /** Outlined box. */
  box(x: number, y: number, w: number, h: number, fill: RGB | string, line: RGB | string) {
    return this.rect(x, y, w, h, line).rect(x + 1, y + 1, w - 2, h - 2, fill)
  }
  blit(src: Px, x: number, y: number, flip = false) {
    for (let j = 0; j < src.h; j++)
      for (let i = 0; i < src.w; i++) {
        const c = src.get(flip ? src.w - 1 - i : i, j)
        if (c) this.set(x + i, y + j, c)
      }
    return this
  }
  crop(x: number, y: number, w: number, h: number): Px {
    const o = new Px(w, h)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) o.set(i, j, this.get(x + i, y + j))
    return o
  }
  /** Rows of characters looked up in a palette; '.' and ' ' are clear. */
  art(rows: string[], pal: Record<string, RGB | string>, x = 0, y = 0) {
    rows.forEach((r, j) => [...r].forEach((ch, i) => {
      if (ch === '.' || ch === ' ') return
      if (!pal[ch]) throw new Error(`no colour for "${ch}"`)
      this.set(x + i, y + j, pal[ch])
    }))
    return this
  }
  get empty() { for (let i = 3; i < this.d.length; i += 4) if (this.d[i]) return false; return true }
  png(): Uint8Array {
    const raw = Buffer.alloc((this.w * 4 + 1) * this.h)
    for (let y = 0; y < this.h; y++) raw.set(this.d.subarray(y * this.w * 4, (y + 1) * this.w * 4), y * (this.w * 4 + 1) + 1)
    const chunk = (type: string, data: Uint8Array) => {
      const b = Buffer.alloc(12 + data.length)
      b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); b.set(data, 8)
      b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length)
      return b
    }
    const head = Buffer.alloc(13)
    head.writeUInt32BE(this.w, 0); head.writeUInt32BE(this.h, 4); head[8] = 8; head[9] = 6
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())])
  }
}
const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
function crc(b: Uint8Array) { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

/* ----------------------------------------------- shaded creature shapes */

/** Dark → light, five steps; index 0 is the outline. */
export type Ramp = RGB[]
export function ramp(base: string): Ramp {
  const b = hex(base)
  return [mix(b, [24, 16, 48], 0.78), mix(b, [40, 24, 72], 0.42), mix(b, [48, 32, 88], 0.18), b, mix(b, [255, 252, 224], 0.42)]
}

type Shape =
  | { k: 'oval'; x: number; y: number; rx: number; ry: number; a?: number; c: Ramp; flat?: number }
  /** Tapered limb from one point to another. */
  | { k: 'limb'; x1: number; y1: number; r1: number; x2: number; y2: number; r2: number; c: Ramp }
  | { k: 'poly'; p: [number, number][]; c: Ramp; flat?: number }

/**
 * Paints shapes back to front with light from the top left. Every shape gets
 * its own dark edge, which is what makes overlapping parts read clearly.
 */
export function sculpt(w: number, h: number, shapes: Shape[]): Px {
  const o = new Px(w, h)
  for (const s of shapes) {
    const inside = new Float32Array(w * h).fill(-1)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let nx = 0, ny = 0, inn = false
        if (s.k === 'oval') {
          const a = ((s.a ?? 0) * Math.PI) / 180
          const dx = x - s.x, dy = y - s.y
          const u = (dx * Math.cos(a) + dy * Math.sin(a)) / s.rx, v = (-dx * Math.sin(a) + dy * Math.cos(a)) / s.ry
          inn = u * u + v * v <= 1
          nx = u * Math.cos(a) - v * Math.sin(a); ny = u * Math.sin(a) + v * Math.cos(a)
        } else if (s.k === 'limb') {
          const dx = s.x2 - s.x1, dy = s.y2 - s.y1
          const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy || 1)))
          const r = s.r1 + (s.r2 - s.r1) * t
          nx = (x - s.x1 - dx * t) / r; ny = (y - s.y1 - dy * t) / r
          inn = nx * nx + ny * ny <= 1
        } else {
          let c = false
          for (let i = 0, j = s.p.length - 1; i < s.p.length; j = i++) {
            const [xi, yi] = s.p[i], [xj, yj] = s.p[j]
            if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
          }
          inn = c
          const xs = s.p.map((p) => p[0]), ys = s.p.map((p) => p[1])
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
          nx = ((x - cx) / (Math.max(...xs) - Math.min(...xs))) * 1.3; ny = ((y - cy) / (Math.max(...ys) - Math.min(...ys))) * 1.3
        }
        if (!inn) continue
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))
        inside[y * w + x] = 'flat' in s && s.flat ? s.flat : -0.5 * nx - 0.62 * ny + 0.6 * nz
      }
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : inside[y * w + x])
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const l = at(x, y)
        if (l === -1) continue
        const edge = at(x - 1, y) === -1 || at(x + 1, y) === -1 || at(x, y - 1) === -1 || at(x, y + 1) === -1
        const step = l > 0.86 ? 4 : l > 0.34 ? 3 : l > -0.05 ? 2 : 1
        o.set(x, y, edge ? s.c[l > 0.7 ? 1 : 0] : s.c[step])
      }
  }
  return o
}
export const oval = (x: number, y: number, rx: number, ry: number, c: Ramp, a = 0, flat = 0): Shape => ({ k: 'oval', x, y, rx, ry, c, a, flat })
export const limb = (x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, c: Ramp): Shape => ({ k: 'limb', x1, y1, r1, x2, y2, r2, c })
export const poly = (c: Ramp, ...p: [number, number][]): Shape => ({ k: 'poly', p, c })
export type { Shape }
