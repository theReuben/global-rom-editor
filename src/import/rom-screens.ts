/**
 * Box frames, places behind battles and fonts inside a ROM. Each list is found
 * by its shape and only used when its parts agree with each other.
 */
import { gen3EncodeText } from '../core/text'
import type { Art, Look, SceneKind } from '../engine/project'
import type { PackFiles } from './pack'
import { writePng } from './png'
import { ptr, u16, u32, unpack } from './rom-bytes'
import { scenePicture } from './screens'

const colours = (b: Uint8Array, o: number, n: number) => Array.from({ length: n }, (_, i) => { const v = u16(b, o + i * 2), c = (k: number) => { const x = (v >> k) & 31; return (x << 3) | (x >> 2) }; return [c(0), c(5), c(10)] })
/** Squares of 8 in 16 colours, `per` to a row. */
function sheet(b: Uint8Array, per: number): { w: number; px: Uint8Array } {
  const n = b.length >> 5, w = per * 8, px = new Uint8Array(w * Math.ceil(n / per) * 8)
  for (let t = 0; t < n; t++) for (let i = 0; i < 64; i++) px[((t / per | 0) * 8 + (i >> 3)) * w + (t % per) * 8 + (i & 7)] = (b[t * 32 + (i >> 1)] >> ((i & 1) * 4)) & 15
  return { w, px }
}

/** Ten or twenty frames, each nine squares and sixteen colours. */
export function findFrames(b: Uint8Array): { gfx: number; pal: number }[] {
  const row = (o: number) => { const gfx = ptr(b, o), pal = ptr(b, o + 4); return gfx !== null && pal !== null && gfx !== pal && !(gfx & 3) && !(pal & 1) && gfx + 288 <= b.length && pal + 32 <= b.length ? { gfx, pal } : null }
  for (let o = 0; o + 80 <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || !row(o) || !row(o + 8) || !row(o + 16)) continue
    const l: { gfx: number; pal: number }[] = []
    for (let r = row(o); r && l.length <= 32; r = row(o + l.length * 8)) l.push(r)
    if (l.length < 10) continue
    // They lie one after the other: all the pictures then all the colours, or in turns.
    const steps = (k: 'gfx' | 'pal', d: number) => l.slice(1).filter((x, i) => x[k] - l[i][k] === d).length
    for (const n of [20, 10]) {
      if (l.length < n) continue
      const own = l.splice(n), apart = steps('gfx', 288) >= n * 0.6 && steps('pal', 32) >= n * 0.6, turns = steps('gfx', 320) >= n * 0.8 && l.every((x) => x.pal === x.gfx + 288)
      // A real frame has its colours filled in, and something in every corner or edge.
      if ((apart || turns) && l.every((x) => new Set(b.subarray(x.gfx, x.gfx + 288)).size > 1 && new Set(b.subarray(x.pal, x.pal + 32)).size > 2)) return l
      l.push(...own)
    }
  }
  return []
}

/** At least ten places: squares, map, two for the grass that rushes past, and colours, all squeezed. */
export function findScenes(b: Uint8Array): { tiles: Uint8Array; map: Uint8Array; pal: number[][] }[] {
  const size = (o: number) => { const p = ptr(b, o); return p !== null && !(p & 3) && b[p] === 0x10 ? u32(b, p) >>> 8 : 0 }
  const row = (o: number) => { const t = size(o), m = size(o + 4); return t >= 0x400 && t <= 0x4000 && !(t & 31) && m >= 0x500 && m <= 0x1000 && size(o + 8) > 0 && size(o + 12) > 0 && size(o + 16) === 96 }
  for (let o = 0; o + 200 <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || !row(o)) continue
    let n = 0
    while (n < 40 && row(o + n * 20)) n++
    if (n < 10) { o += Math.max(0, n * 20 - 4); continue }
    const out = Array.from({ length: n }, (_, i) => { const [tiles, map, , , pal] = [0, 4, 8, 12, 16].map((k) => unpack(b, ptr(b, o + i * 20 + k))); return tiles && map && pal ? { tiles, map, pal: colours(pal, 0, 48) } : null })
    if (out.every((x) => x)) return out as { tiles: Uint8Array; map: Uint8Array; pal: number[][] }[]
  }
  return []
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', MORE = '!?.,-/:;\'()+=%&*"“”…♂♀$×éÉèàâêîôûäöüÄÖÜñç '
/** One dot of a letter: writing, its shadow, the space it takes up, or nothing. Rows of eight are kept last dot first. */
const dot = (b: Uint8Array, g: number, x: number, y: number) => (u16(b, g + (y >> 3) * 32 + (x >> 3) * 16 + (y & 7) * 2) >> (14 - (x & 7) * 2)) & 3
/** Fonts: 512 letters of 16 × 16 in four shades, then how wide each is. */
interface RomFont { at: number; widths: Uint8Array; /** Ruby's: 8 × 16 in 16 colours. */ slim?: boolean }
const code = [...LETTERS].map((c) => gen3EncodeText(c)![0])
/** Ruby and Sapphire list fourteen fonts by how each is laid out; the eleventh is the one people talk in. */
function findOlder(b: Uint8Array): RomFont[] {
  const kinds = [0, 1, 2, 4, 1, 2, 3, 0, 1, 2, 0, 1, 2, 3]
  for (let o = 0; o + 168 <= b.length; o += 4) {
    if (b[o] || b[o + 12] !== 1 || b[o + 24] !== 2 || !kinds.every((k, i) => u32(b, o + i * 12) === k && ptr(b, o + i * 12 + 4) !== null) || u32(b, o + 128) !== 0x200040) continue
    const at = ptr(b, o + 124)!, ends = code.map((c) => { let far = -1; for (let y = 0; y < 16; y++) for (let x = 7; x > far; x--) if (slim(b, at + c * 64, x, y)) { far = x; break } return far + 1 })
    // Widths are kept near the list, and have to agree with how far each letter reaches.
    for (let w = Math.max(0, o - 0x4000); w < o + 0x4000 && w + 254 <= b.length; w++) if (b[w + code[0]] === ends[0] && b[w + code[1]] === ends[1] && code.filter((c, i) => b[w + c] === ends[i]).length >= code.length * 0.9) return [{ at, widths: b.slice(w, w + 254), slim: true }]
  }
  return []
}
const slim = (b: Uint8Array, g: number, x: number, y: number) => { const v = (b[g + y * 4 + (x >> 1)] >> ((x & 1) * 4)) & 15; return v === 15 ? 1 : v === 14 ? 2 : 0 }
export function findFonts(b: Uint8Array): RomFont[] {
  const digits = code.slice(52), out: RomFont[] = []
  for (let o = 0x8000; o + 512 <= b.length; o += 4) {
    const w = b[o + digits[0]]
    if (w < 4 || w > 8 || digits.some((d) => b[o + d] !== w && d !== digits[1])) continue
    if (code.some((c) => b[o + c] < 2 || b[o + c] > 12) || b[o + code[34]] >= b[o + code[38]] || b.subarray(o, o + 256).some((x) => x > 16)) continue
    // How far each letter reaches has to agree with how wide it says it is.
    let fits = 0
    for (const c of code) {
      const g = o - 0x8000 + c * 64
      let far = -1
      for (let y = 0; y < 16; y++) for (let x = 15; x > far; x--) if (dot(b, g, x, y)) { far = x; break }
      if (far + 1 === b[o + c]) fits++
    }
    if (fits >= code.length * 0.9) { out.push({ at: o - 0x8000, widths: b.slice(o, o + 512) }); o += 508 }
  }
  return out.length ? out : findOlder(b)
}

const PLACES: [string, SceneKind?][] = [['Grass', 'field'], ['Tall grass'], ['Sand'], ['Underwater'], ['Open water', 'water'], ['Pond'], ['Mountain'], ['Cave', 'cave'], ['Building', 'indoor'], ['Plain']]
export function readRomArt(b: Uint8Array, prefix: string, group: string, files: PackFiles, note: (why: string, what: string) => void): { art: Record<string, Art>; scenes: NonNullable<Look['scenes']> } {
  const art: Record<string, Art> = {}, scenes: NonNullable<Look['scenes']> = {}
  const frames = findFrames(b), places = findScenes(b), fonts = findFonts(b)
  frames.forEach((f, i) => {
    const id = `${prefix}-frame${i + 1}`, file = `rom/frames/${i + 1}.png`, s = sheet(b.subarray(f.gfx, f.gfx + 288), 3)
    files.set(file, writePng(24, 24, s.px, colours(b, f.pal, 16)))
    art[id] = { id, name: `Frame ${i + 1}`, use: 'frame', file, group }
  })
  places.forEach((p, i) => {
    const [name, kind] = PLACES[i] ?? [`Battle place ${i + 1}`], id = `${prefix}-scene${i + 1}`, file = `rom/scenes/${i + 1}.png`
    files.set(file, scenePicture(sheet(p.tiles, 16), p.map, p.pal))
    art[id] = { id, name, use: 'scene', file, pads: true, group }
    if (kind) scenes[kind] = id
  })
  const seen = new Set<string>()
  for (const f of fonts) {
    const px = new Uint8Array(256 * 256), shape = b.subarray(f.at, f.at + 0x4000).join()
    if (seen.has(shape)) continue
    seen.add(shape)
    for (let g = 0; g < (f.slim ? 254 : 256); g++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = !f.slim ? dot(b, f.at + g * 64, x, y) : x < 8 ? slim(b, f.at + g * 64, x, y) : 0; if (v === 1 || v === 2) px[((g >> 4) * 16 + y) * 256 + (g & 15) * 16 + x] = v }
    const n = seen.size, id = `${prefix}-font${n}`, file = `rom/fonts/${n}.png`
    const letters = Object.fromEntries([...LETTERS, ...MORE].flatMap((c) => { const e = gen3EncodeText(c); return e?.length === 1 && f.widths[e[0]] > 0 && f.widths[e[0]] <= 16 ? [[c, [e[0], f.widths[e[0]]] as [number, number]]] : [] }))
    files.set(file, writePng(256, 256, px, [[0, 0, 0], [56, 56, 56], [216, 216, 216]]))
    art[id] = { id, name: `${group} font ${n}`, use: 'font', file, cell: [16, 16], letters, ink: '#383838', group }
  }
  for (const [l, what] of [[frames, 'text box frames'], [places, 'battle backgrounds'], [fonts, 'fonts']] as const) if (!l.length) note('Not found in this ROM', what)
  return { art, scenes }
}
