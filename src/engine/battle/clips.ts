/** Plays recorded move animations between any two spots, and recolours them. */
import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate'
import type { AnimStep, Clip } from '../project'
import type { Stage } from './anims'

/** One column: a single number, or a start and then steps with how often each repeats. */
export type Column = number | number[]
/** Picture, first frame, what it's behind (1 yours, 2 theirs), how long it's there, then the columns. */
export type Part = [number, number, number, number, ...Column[]]
export interface Track {
  /** Length in frames. */ f: number
  /** Pictures: x, y, four numbers for turning and stretching, how solid, how tinted, tint, cell. */ p: Part[]
  /** The two Pokémon, the same without a cell. */ u: Column[]; t: Column[]
  /** The place: picture, x, y, solid, tinted, tint, dark. */ b: Column[]
  /** Whole-screen layers: x, y, solid, tinted, tint. The third number is who they're cut to. */ l: Part[]
  s: [number, string][]
}
export interface Tape { you: Track; foe: Track }
/** Pictures that are a copy of the Pokémon themselves. */
export const USER = -1, TARGET = -2

export const squeeze = (c: ArrayLike<number>): Column => {
  const out = [c[0] ?? 0]
  for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; if (out.length > 1 && out[out.length - 2] === d) out[out.length - 1]++; else out.push(d, 1) }
  return out.length === 1 || (out.length === 3 && !out[1]) ? out[0] : out
}
const loosen = (c: Column): ((i: number) => number) => {
  if (typeof c === 'number') return () => c
  const all = [c[0]]
  for (let i = 1; i < c.length; i += 2) for (let n = 0; n < c[i + 1]; n++) all.push(all[all.length - 1] + c[i])
  return (i) => all[Math.min(all.length - 1, i)]
}

export const packTape = (t: Tape): Uint8Array => zlibSync(strToU8(JSON.stringify(t)), { level: 9 })
export const readTape = (b: Uint8Array): Tape => JSON.parse(strFromU8(unzlibSync(b)))

interface Moving { pic: number; from: number; to: number; z: number; col: ((i: number) => number)[] }
interface Ready { f: number; p: Moving[]; u: ((i: number) => number)[]; t: ((i: number) => number)[]; b: ((i: number) => number)[]; l: Moving[]; s: [number, string][] }
const ready = (t: Track): Ready => {
  const timed = ([pic, from, z, n, ...cols]: Part): Moving => ({ pic, from, z, to: from + n, col: cols.map(loosen) })
  return { f: t.f, p: t.p.map(timed), u: t.u.map(loosen), t: t.t.map(loosen), b: t.b.map(loosen), l: t.l.map(timed), s: t.s }
}
const opened = new WeakMap<Uint8Array, { you: Ready; foe: Ready }>()
const open = (b: Uint8Array) => { let r = opened.get(b); if (!r) { const t = readTape(b); r = { you: ready(t.you), foe: ready(t.foe) }; opened.set(b, r) } return r }

/** Where the two stood while it was recorded: the middle of their feet. */
const HOME = { you: [72, 112], foe: [176, 72] } as const
const css = (v: number) => `rgb(${(v & 31) * 8 + 4},${((v >> 5) & 31) * 8 + 4},${((v >> 10) & 31) * 8 + 4})`

export class ClipPlay {
  private r: Ready | null
  private at = -1
  private much = 0
  private dark = 0
  private wash = ''
  private heard: number
  private from: number
  private to: number
  private side: 'you' | 'foe'
  constructor(readonly clip: Clip, private s: AnimStep, private st: Stage) {
    const b = st.tape?.(clip.file)
    this.side = st.user[0] <= st.target[0] ? 'you' : 'foe'
    this.r = b ? open(b)[this.side] : null
    // The two recordings can differ a little in length.
    const k = this.r ? this.r.f / Math.max(1, clip.frames) : 1
    this.from = Math.round((s.from ?? 0) * k); this.to = Math.max(this.from + 1, Math.round((s.to ?? clip.frames) * k))
    this.heard = this.from - 1
  }
  get on() { return !!this.r && this.at >= 0 }
  go(k: number) {
    const { r, st, s } = this
    if (!r) return
    const last = Math.max(0, r.f - 1), f = Math.min(last, Math.floor(this.from + k * (this.to - this.from)))
    if (!s.quiet) for (const [t, id] of r.s) if (t > this.heard && t <= f) { if (id === 'cry') st.cry?.('user'); else st.play(id) }
    this.heard = Math.max(this.heard, f)
    this.at = k >= 1 ? -1 : f
    if (s.still) return
    for (const [who, cols, home] of [['user', r.u, this.side], ['target', r.t, this.side === 'you' ? 'foe' : 'you']] as const) {
      const me = st.bodies[who]
      if (k >= 1 || cols.length < 9) { me.dx = 0; me.dy = 0; me.tint = undefined; me.pose = undefined; continue }
      const [x, y, a, b, c, d, solid, much, tint] = cols.map((q) => q(f)), [hx, hy] = HOME[home]
      me.dx = x - hx; me.dy = y + 32 - hy
      me.tint = much ? { color: this.toned('', css(tint)), much: much / 16 } : undefined
      const plain = a === 256 && d === 256 && !b && !c, alpha = Math.min(1, (solid & 31) / 16)
      me.pose = plain && alpha === 1 ? undefined : { m: turn(a, b, c, d), alpha }
    }
  }
  private tone(name: string) { return this.s.tones?.[name] ?? this.s.color }
  private toned(name: string, color: string) { const t = this.tone(name); return t ? shade(color, t) : color }
  private spot(x: number, y: number): [number, number] {
    const { you, foe } = HOME, [a, b] = this.side === 'you' ? [this.st.user, this.st.target] : [this.st.target, this.st.user], t = (x - you[0]) / (foe[0] - you[0]), q = Math.min(1, Math.max(0, t))
    return [a[0] + t * (b[0] - a[0]), a[1] + q * (b[1] - a[1]) + (y - you[1] - q * (foe[1] - you[1]))]
  }
  /** `where`: 2 behind both, 1 behind yours only, 0 in front of everyone. */
  draw(c: CanvasRenderingContext2D, where: 0 | 1 | 2) {
    const { r, st, clip, at: f } = this, hidden = this.s.hide ?? []
    if (!r || f < 0) return
    if (where === 2 && !hidden.includes(PLACE) && r.b.length) this.place(c, r.b.map((q) => q(f)))
    for (const p of r.p) {
      if (f < p.from || f >= p.to || (p.z & 2 ? 2 : p.z & 1 ? 1 : 0) !== where) continue
      const i = f - p.from, [x, y, a, b, cc, d, solid, much, tint, cell] = p.col.map((q) => q(i)), pic = clip.pics[p.pic]
      if (pic && hidden.includes(pic.name)) continue
      const [X, Y] = this.spot(x, y), m = turn(a, b, cc, d), k = this.s.size ?? 1
      if (!m || !(solid & 31)) continue
      c.save()
      c.translate(Math.round(X), Math.round(Y)); c.transform(m[0] * k, m[1] * k, m[2] * k, m[3] * k, 0, 0)
      blend(c, solid)
      if (!pic) st.twin?.(c, p.pic === USER ? 'user' : 'target')
      else {
        const img = st.sheet?.(pic.file), use = img && dyed(img, this.tone(pic.name), much ? css(tint) : '', much)
        if (use) c.drawImage(use, 0, cell * pic.h, pic.w, pic.h, -pic.w / 2, -pic.h / 2, pic.w, pic.h)
      }
      c.restore()
    }
    if (where === 0 && !hidden.includes(PLACE)) for (const l of r.l) {
      if (f < l.from || f >= l.to) continue
      const [x, y, solid, much, tint, high, end] = l.col.map((q) => q(f - l.from)), img = st.sheet?.(clip.backs[l.pic]), use = img && dyed(img, this.tone(PLACE), much ? css(tint) : '', much)
      if (!use || !(solid & 31)) continue
      if (l.z < TARGET) { c.save(); if (end) { c.beginPath(); c.rect(-9, high, st.W + 18, end - high); c.clip() } blend(c, solid); tile(c, use, x, y, st.W, st.H); c.restore(); continue }
      // Only on the Pokémon itself: draw it apart, then keep what overlaps.
      const who = l.z === USER ? 'user' : 'target', [w, h] = [96, 96], cut = scrap(w, h), feet = st[who], me = st.bodies[who], left = Math.round(feet[0] + me.dx - w / 2), top = Math.round(feet[1] + me.dy - 80)
      cut.translate(w / 2, 48); st.twin?.(cut, who); cut.setTransform(1, 0, 0, 1, 0, 0)
      cut.globalCompositeOperation = 'source-in'
      const full = scrap(w, h, 1); tile(full, use, x - left, y - top, w, h)
      cut.drawImage(full.canvas, 0, 0)
      c.save(); blend(c, solid); c.drawImage(cut.canvas, left, top); c.restore()
    }
  }
  private place(c: CanvasRenderingContext2D, [n, x, y, , much, tint, dark]: number[]) {
    const { st, clip } = this, img = clip.backs[n - 1] ? st.sheet?.(clip.backs[n - 1]) : null
    c.save()
    if (img) tile(c, dyed(img, this.tone(PLACE), '', 0), x, y, st.W + 8, st.H, -4)
    // Never faster than this: quick flashes over the whole screen can hurt people.
    const step = (was: number, to: number) => was + Math.min(1, Math.max(-1, to - was))
    if (much) this.wash = css(tint)
    this.much = step(this.much, much); this.dark = step(this.dark, dark)
    if (this.much > 0) { c.globalAlpha = this.much / 16; c.fillStyle = this.toned(PLACE, this.wash); c.fillRect(-4, 0, st.W + 8, st.H) }
    if (this.dark > 0) { c.globalAlpha = Math.min(1, this.dark / 16); c.fillStyle = '#000'; c.fillRect(-4, 0, st.W + 8, st.H) }
    c.restore()
  }
}
export const PLACE = 'Background'

/** The console stores how the screen maps back to the picture; drawing needs the opposite. */
function turn(a: number, b: number, c: number, d: number): [number, number, number, number] | null {
  const det = a * d - b * c
  return Math.abs(det) < 64 ? null : [(d * 256) / det, (-c * 256) / det, (-b * 256) / det, (a * 256) / det]
}
function blend(c: CanvasRenderingContext2D, solid: number) {
  const a = Math.min(16, solid & 31), b = Math.min(16, solid >> 5)
  c.globalAlpha *= a / 16
  if (a + b > 20) c.globalCompositeOperation = 'lighter'
}
type Pic = ImageBitmap | HTMLCanvasElement
function tile(c: CanvasRenderingContext2D, img: Pic, x: number, y: number, w: number, h: number, left = 0) {
  const X = ((x % img.width) + img.width) % img.width, Y = ((y % img.height) + img.height) % img.height
  for (let j = Y - img.height; j < h; j += img.height) for (let i = left + X - img.width; i < w; i += img.width) c.drawImage(img, i, j)
}
const scraps: HTMLCanvasElement[] = []
function scrap(w: number, h: number, n = 0) { const e = (scraps[n] ??= document.createElement('canvas')); e.width = w; e.height = h; const c = e.getContext('2d')!; c.imageSmoothingEnabled = false; return c }

/* ------------------------------------------------------------- colours */

type HSL = [number, number, number]
export function toHsl(r: number, g: number, b: number): HSL {
  const a = Math.max(r, g, b) / 255, i = Math.min(r, g, b) / 255, l = (a + i) / 2, d = a - i
  if (!d) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1)), R = r / 255, G = g / 255, B = b / 255
  return [((a === R ? (G - B) / d + 6 : a === G ? (B - R) / d + 2 : (R - G) / d + 4) * 60) % 360, s, l]
}
export function fromHsl([h, s, l]: HSL): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) }
  return [f(0), f(8), f(4)]
}
const hex = (s: string): [number, number, number] => { const m = /^#(..)(..)(..)$/.exec(s); if (m) return [1, 2, 3].map((i) => parseInt(m[i], 16)) as [number, number, number]; const n = s.match(/\d+/g)?.map(Number) ?? []; return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0] }
/** Gives a colour another hue, keeping its light and dark. `mean`: how light the whole picture is. */
export function hue(rgb: [number, number, number], to: HSL, mean = 0.5, grey = false): [number, number, number] {
  const [, s, l] = toHsl(...rgb)
  // Outlines and glints stay as they are, unless there's nothing else to colour.
  if (s < 0.12 && !grey) return rgb
  const mid = 1 - Math.abs(2 * l - 1), much = grey ? to[1] : Math.min(1, to[1] * Math.min(1, 0.35 + s))
  return fromHsl([to[0], much, Math.min(1, Math.max(0, l + (to[2] - mean) * 0.6 * mid))])
}
const shade = (color: string, to: string) => { const c = hue(hex(color), toHsl(...hex(to)), 0.5); return `rgb(${c.join(',')})` }

const dyes = new WeakMap<object, Map<string, HTMLCanvasElement>>()
/** A picture in other colours, then faded towards one more. Kept, as the same few are drawn every frame. */
function dyed(img: ImageBitmap, tone: string | undefined, tint: string, much: number): Pic {
  if (!tone && !much) return img
  if (tone && tint) tint = shade(tint, tone)
  const key = `${tone ?? ''}|${much ? tint : ''}|${much}`, all = dyes.get(img) ?? new Map<string, HTMLCanvasElement>()
  dyes.set(img, all)
  const old = all.get(key)
  if (old) return old
  const e = document.createElement('canvas'); e.width = img.width; e.height = img.height
  const c = e.getContext('2d')!
  c.drawImage(tone && much ? dyed(img, tone, '', 0) : img, 0, 0)
  if (much) { c.globalCompositeOperation = 'source-atop'; c.globalAlpha = much / 16; c.fillStyle = tint; c.fillRect(0, 0, e.width, e.height) } else if (tone) {
    const d = c.getImageData(0, 0, e.width, e.height), px = d.data, to = toHsl(...hex(tone))
    let light = 0, colour = 0, n = 0
    for (let i = 0; i < px.length; i += 4) if (px[i + 3]) { const [, s, l] = toHsl(px[i], px[i + 1], px[i + 2]); light += l; colour += s >= 0.12 ? 1 : 0; n++ }
    const grey = colour < n * 0.15, seen = new Map<number, [number, number, number]>()
    for (let i = 0; i < px.length; i += 4) if (px[i + 3]) { const k = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2]; let v = seen.get(k); if (!v) { v = hue([px[i], px[i + 1], px[i + 2]], to, light / Math.max(1, n), grey); seen.set(k, v) } px[i] = v[0]; px[i + 1] = v[1]; px[i + 2] = v[2] }
    c.putImageData(d, 0, 0)
  }
  if (all.size > 60) all.clear()
  all.set(key, e)
  return e
}
