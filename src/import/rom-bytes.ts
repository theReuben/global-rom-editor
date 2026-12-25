/**
 * Small readers for the inside of a Gen 3 ROM. Everything is found by what
 * it looks like, never by a fixed address, and what isn't found is left out.
 */
import { decompressGraphics } from '../core/gba/compress'
import { readGbaPointer as ptr } from '../core/freespace'
import { gen3Codec } from '../core/text'
import { decodeTile4bpp, readPalette } from '../core/tiles'

export { ptr }
export const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
export const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0
export const s16 = (b: Uint8Array, o: number) => (u16(b, o) << 16) >> 16

/** A picture made of 8×8 tiles, as colour numbers. */
export interface Pic { w: number; h: number; px: Uint8Array }
export function tilesToPic(gfx: Uint8Array, w: number, h: number): Pic {
  const px = new Uint8Array(w * h), across = w / 8
  for (let t = 0; t < (w * h) / 64; t++) {
    const tile = decodeTile4bpp(gfx, t * 32), X = (t % across) * 8, Y = Math.floor(t / across) * 8
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px[(Y + y) * w + X + x] = tile[y * 8 + x]
  }
  return { w, h, px }
}
export const unpack = (b: Uint8Array, o: number | null): Uint8Array | null => { if (o === null) return null; try { return decompressGraphics(b, o) } catch { return null } }

/**
 * The expansion's own run-length packing (tools/rl_compress), which holds
 * several same-sized frames: tiles per frame less one, how many frames, then
 * where each starts. Null when it isn't one.
 */
export function unpackRuns(b: Uint8Array, at: number, size: number): Uint8Array | null {
  const frames = b[at + 1]
  if ((b[at] + 1) * 32 !== size || !frames || frames > 16 || u16(b, at + 2) !== frames * 2) return null
  const out = new Uint8Array(size * frames)
  for (let f = 0; f < frames; f++) {
    let o = at + 2 + u16(b, at + 2 + f * 2), w = f * size
    const end = w + size
    while (w < end) {
      const c = u16(b, o)
      o += 2
      if (c & 1) { const n = ((c >> 9) + 1) * 2; if (w + n > end || o + n > b.length) return null; out.set(b.subarray(o, o + n), w); o += n; w += n + ((c >> 1) & 255) * 2 } else { if (!c) return null; w += (c >> 1) * 2 }
    }
    if (w !== end) return null
  }
  return out
}

/* --------------------------------------------------------------- words */

/** How many bytes follow each control code, from GetExtCtrlCodeLength in string_util.c. */
const CONTROL = [0, 1, 1, 1, 3, 1, 1, 0, 1, 0, 0, 2, 1, 1, 1, 0, 2, 1, 1, 1, 1, 0, 0, 0, 0]
/** Reads spoken words; null when it isn't text, '' when part of it is filled in by code. */
export function words(b: Uint8Array, at: number, sign = false, fill?: (slot: number) => string | null): string | null {
  let out = '', holes = false
  const run: number[] = [], flush = () => { out += gen3Codec.decode(Uint8Array.from(run)); run.length = 0 }
  for (let o = at; o < at + 2000 && o < b.length; o++) {
    const c = b[o]
    if (c === 0xff) { flush(); return /\?{3}/.test(out) && out.length < 8 ? null : holes ? '' : out.replace(/ +/g, ' ').trim() }
    if (c < 0xf7) { run.push(c); continue }
    flush()
    if (c === 0xfe || c === 0xfa) out += sign ? '\n' : ' '
    else if (c === 0xfb) out += '\n'
    else if (c === 0xfd) { const v = b[++o], w = v === 1 ? null : fill?.(v); if (v === 1) out += '{player}'; else if (v === 5) continue; else if (typeof w === 'string') out += w; else if (v === 6) out += 'your rival'; else holes = true }
    else if (c === 0xfc) o += CONTROL[b[o + 1]] === undefined ? 1 : 1 + CONTROL[b[o + 1]]
    else o++ // arrows and button pictures
  }
  return null
}

/* -------------------------------------------------------------- tables */

/**
 * Lists of {picture, size, number} or {colours, number} where the numbers
 * simply count up from 0. `at` is where the number sits.
 */
export function countingTables(b: Uint8Array, at: 4 | 6, least: number): { offset: number; count: number }[] {
  const out: { offset: number; count: number }[] = [], ok = (o: number, i: number) => { const p = ptr(b, o); return p !== null && b[p] === 0x10 && u16(b, o + at) === i && (at === 4 ? u16(b, o + 6) === 0 : u16(b, o + 4) >= 0x800 && u16(b, o + 4) <= 0x4000 && !(u16(b, o + 4) & 0x7ff)) }
  for (let o = 0; o + 8 * least <= b.length; o += 4) {
    if (b[o + 3] !== 8 && b[o + 3] !== 9) continue
    let n = 0
    while (o + n * 8 + 8 <= b.length && ok(o + n * 8, n)) n++
    if (n >= least) { out.push({ offset: o, count: n }); o += n * 8 - 4 }
  }
  return out
}

/**
 * Trainer portraits: the picture list and the colour list are separate, and
 * must agree on how many there are.
 */
export function trainerPics(b: Uint8Array): ((id: number) => { pic: Pic; colours: number[][] } | null) | null {
  const pals = countingTables(b, 4, 40)
  for (const t of countingTables(b, 6, 40)) {
    const p = t.count < 400 && pals.find((x) => x.count === t.count)
    if (p) return (id) => {
      const gfx = id < t.count ? unpack(b, ptr(b, t.offset + id * 8)) : null, pal = gfx && unpack(b, ptr(b, p.offset + id * 8))
      return gfx && pal && gfx.length >= 0x800 && pal.length >= 32 ? { pic: tilesToPic(gfx, 64, 64), colours: readPalette(pal, 0) } : null
    }
  }
  return null
}

const TAG = 56000 // POKE_ICON_BASE_PAL_TAG in pokemon_icon.c
/** Party icons: 3 numbered palettes, just after a list of which one each uses, just after the pictures. */
export function monIcons(b: Uint8Array, species: number): ((id: number) => { pic: Pic; colours: number[][] } | null) | null {
  for (let o = 0; o + 24 <= b.length; o += 4) {
    if (u16(b, o + 4) !== TAG || u16(b, o + 12) !== TAG + 1 || u16(b, o + 20) !== TAG + 2) continue
    const pals = [0, 1, 2].map((i) => ptr(b, o + i * 8))
    if (pals.some((p) => p === null)) continue
    let which = o
    while (which > 0 && b[which - 1] <= 5) which--
    // The list may start a little later than it seems, as pointers can end in small numbers.
    for (let start = which; start < o - species; start++) {
      if (start % 4) continue
      const n = o - start
      // Up to 3 bytes of padding follow the list, so try the longest first.
      for (let count = n; count > species && count >= n - 3; count--) {
        const table = start - count * 4
        if (table < 0) break
        if (ptr(b, table) === null || ptr(b, start - 4) === null || ptr(b, table + 4 * (count >> 1)) === null ) continue
        let good = true
        for (let i = 0; i < count && good; i++) good = ptr(b, table + i * 4) !== null
        if (!good) continue
        return (id) => { const p = id < count ? ptr(b, table + id * 4) : null; return p === null || p + 1024 > b.length ? null : { pic: tilesToPic(b.subarray(p, p + 1024), 32, 64), colours: readPalette(b, pals[Math.min(2, b[start + id])]!) } }
      }
    }
  }
  return null
}

/** Item pictures: pairs of packed 24×24 pictures and their colours, one per item. */
export function itemIcons(b: Uint8Array, items: number): ((id: number) => { pic: Pic; colours: number[][] } | null) | null {
  // An LZ77 block says how big it is when unpacked: 24×24 at half a byte, then 16 colours.
  const size = (o: number) => { const p = ptr(b, o); return p === null || b[p] !== 0x10 ? 0 : u32(b, p) >>> 8 }
  let best = { offset: -1, count: 0 }
  for (let o = 0; o + 8 * items <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || size(o) !== 288 || size(o + 4) !== 32) continue
    let n = 1
    while (o + n * 8 + 8 <= b.length && size(o + n * 8) === 288 && size(o + n * 8 + 4) === 32) n++
    if (n > best.count) best = { offset: o, count: n }
    o += n * 8 - 4
  }
  if (best.count < items) return null
  return (id) => {
    const gfx = id < best.count ? unpack(b, ptr(b, best.offset + id * 8)) : null, pal = unpack(b, ptr(b, best.offset + id * 8 + 4))
    return gfx && pal && gfx.length >= 288 && pal.length >= 32 ? { pic: tilesToPic(gfx, 24, 24), colours: readPalette(pal, 0) } : null
  }
}

/** Item 13 on: what each does when used. The five cures in a row give it away. */
export function itemEffects(b: Uint8Array): ((id: number) => Uint8Array | null) | null {
  const FIRST = 13, CURES = [0x10, 8, 4, 0x20, 2] // antidote, burn, ice, awakening, paralyze
  for (let o = 4; o + 24 <= b.length; o += 4) {
    if (b[o + 3] !== 8 && b[o + 3] !== 9) continue
    if (!CURES.every((c, i) => { const p = ptr(b, o + i * 4); return p !== null && b[p + 3] === c && !b[p] && !b[p + 1] && !b[p + 2] && !b[p + 4] && !b[p + 5] })) continue
    const table = o - 4, potion = ptr(b, table)
    if (potion === null || !(b[potion + 4] & 4)) continue
    return (id) => { if (id < FIRST || id > 175) return null; const p = ptr(b, table + (id - FIRST) * 4); return p === null ? null : b.subarray(p, p + 12) }
  }
  return null
}

/** Pokédex pages: kind, height, weight and description. Bulbasaur, Ivysaur and Venusaur mark the spot. */
export function dexPages(b: Uint8Array): ((num: number) => { category: string; height: number; weight: number; text: string } | null) | null {
  const SIZE = [[7, 69], [10, 130], [20, 1000]]
  for (const step of [32, 36]) for (let o = step; o + step * 4 <= b.length; o += 4) {
    if (!SIZE.every(([h, w], i) => u16(b, o + i * step + 12) === h && u16(b, o + i * step + 14) === w)) continue
    if (ptr(b, o + 16) === null) continue
    return (num) => {
      const e = o + (num - 1) * step, t = num > 0 && e + step <= b.length ? ptr(b, e + 16) : null
      if (t === null) return null
      // FireRed splits the text in two; the second part is usually empty.
      return { category: gen3Codec.decode(b.subarray(e, e + 12)), height: u16(b, e + 12) / 10, weight: u16(b, e + 14) / 10, text: words(b, t, true)?.replace(/-\n/g, '-').replace(/\s*\n\s*/g, ' ') ?? '' }
    }
  }
  return null
}

/** The story switches a new game begins with: the longest list of "set this" commands there is. */
export function newGameFlags(b: Uint8Array): Set<number> {
  let best = new Set<number>()
  for (let o = 0; o + 3 <= b.length; o++) {
    if (b[o] !== 0x29) continue
    const flags = new Set<number>()
    let p = o, steps = 0
    for (; p + 5 <= b.length; steps++) {
      if (b[p] === 0x29 && u16(b, p + 1) < 0x1000) { flags.add(u16(b, p + 1)); p += 3 } else if (b[p] === 0x16 && u16(b, p + 1) >= 0x4000 && u16(b, p + 1) < 0x4200) p += 5
      else break
    }
    // It ends in a proper way, and doesn't say the same thing over and over.
    if (flags.size > best.size && flags.size > steps * 0.6 && (b[p] === 2 || b[p] === 3 || b[p] === 4 || b[p] === 5)) best = flags
    if (steps > 4) o = p - 1
  }
  return best.size >= 20 ? best : new Set()
}

/**
 * What the expansion keeps inside each Pokémon's own entry. These places come
 * before anything optional in struct SpeciesInfo, or are counted back from the
 * learnset pointer, which is found separately.
 */
export function expansionExtras(b: Uint8Array, t: { base: number; stride: number; pointers: number | null }, count: number) {
  const at = (id: number) => t.base + id * t.stride
  let pals: (number | null)[] = []
  for (let o = 0; o + 48 <= b.length && !pals.length; o += 4) if ([0, 1, 2].every((i) => u16(b, o + i * 8 + 4) === TAG + i && ptr(b, o + i * 8) !== null)) for (let i = 0; i < 8 && u16(b, o + i * 8 + 4) === TAG + i; i++) pals.push(ptr(b, o + i * 8))
  // Which colours an icon uses sits just before the flags, sometimes with padding between.
  const all = Array.from({ length: Math.min(400, count) }, (_, i) => i + 1), back = t.pointers === null ? null : all.some((i) => b[at(i) + t.pointers! - 10] || b[at(i) + t.pointers! - 9]) ? 10 : 12
  const which = (id: number) => (back === null ? 0 : b[at(id) + t.pointers! - back] & 7)
  const iconOk = pals.length >= 3 && back !== null && all.every((i) => which(i) < pals.length)
  const heights = u16(b, at(1) + 62) === 7 && u16(b, at(1) + 64) === 69 && u16(b, at(3) + 62) === 20
  return {
    icon: iconOk ? (id: number) => { const p = ptr(b, at(id) + 104); return p === null || p + 1024 > b.length ? null : { pic: tilesToPic(unpackRuns(b, p, 512) ?? b.subarray(p, p + 1024), 32, 64), colours: readPalette(b, pals[which(id)]!) } } : null,
    page: heights ? (id: number) => { const e = at(id), p = ptr(b, e + 76); return { category: gen3Codec.decode(b.subarray(e + 31, e + 44)), height: u16(b, e + 62) / 10, weight: u16(b, e + 64) / 10, text: (p === null ? '' : words(b, p, true)?.replace(/-\n/g, '-').replace(/\s*\n\s*/g, ' ')) ?? '' } } : null,
    teach: (id: number) => { const p = t.pointers === null ? null : ptr(b, at(id) + t.pointers + 4), out: number[] = []; if (p === null) return out; for (let o = p; u16(b, o) !== 0xffff && out.length < 400; o += 2) out.push(u16(b, o)); return out },
  }
}
