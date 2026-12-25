/** Pokémon cries: recordings from a decomp's files, or found in a ROM. */
import { toWav } from '../engine/song'
import type { FromFiles } from './music'
import type { PackFiles } from './pack'
import { ptr, u16, u32 } from './rom-bytes'

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** CRY_… → a file in the pack. Forms that sound alike share one. */
export async function sourceCries(t: Pick<FromFiles, 'files' | 'read' | 'bytes' | 'note'>): Promise<(constant: string) => Promise<string>> {
  const paths = new Map([...(await t.read('sound/direct_sound_data.inc')).matchAll(/\bCry_(\w+)::?[^\n]*\n(?:\s*\.if[^\n]*\n)?\s*\.incbin\s+"([^"]+)"/g)].map((m) => [plain(m[1]), m[2].replace(/\.bin$/, '.wav')]))
  return async (constant) => {
    const k = plain(constant.replace(/^CRY_/, '')), from = paths.get(k) ?? paths.get(k.replace(/(form|face|style|mode)$/, '')), to = `expansion/cries/${k}.wav`
    if (!from || k === 'none') return ''
    if (!t.files.has(to)) { const b = await t.bytes(from); if (!b || String.fromCharCode(...b.subarray(0, 4)) !== 'RIFF') { t.note('Cries that couldn’t be read', constant.replace('CRY_', '')); return '' } t.files.set(to, b) }
    return to
  }
}

/** Steps between samples in a squeezed recording; the same in every game (m4a_tables.c). */
const STEP = [0, 1, 4, 9, 16, 25, 36, 49, -64, -49, -36, -25, -16, -9, -4, -1]
/** A recording as the games keep it: plain, or 64 samples squeezed into 33 bytes. */
export function readRecording(b: Uint8Array, o: number, squeezed: boolean): { d: Int8Array; rate: number } | null {
  const rate = Math.round(u32(b, o + 4) / 1024), size = u32(b, o + 12), at = o + 16
  if (rate < 2000 || rate > 48000 || size < 64 || size > 200000 || at + (squeezed ? Math.ceil(size / 64) * 33 : size) > b.length) return null
  const d = new Int8Array(size)
  if (!squeezed) for (let i = 0; i < size; i++) d[i] = b[at + i]
  else for (let i = 0, p = at, v = 0; i < size; i++) {
    const k = i & 63
    if (!k) { v = b[p]; d[i] = v; continue }
    v += STEP[k & 1 ? b[p + 1 + (k >> 1)] & 15 : b[p + 1 + (k >> 1)] >> 4]
    d[i] = v
    if (k === 63) p += 33
  }
  return { d, rate }
}

/** Where each cry's recording is. There are two lists, forwards and backwards, and both must agree. */
export function findCries(b: Uint8Array): { at: number; squeezed: boolean }[] | null {
  const runs: { back: boolean; list: { at: number; squeezed: boolean }[] }[] = []
  for (let o = 0; o + 12 <= b.length;) {
    const list: { at: number; squeezed: boolean }[] = []
    let back = false, p = o
    for (; p + 12 <= b.length; p += 12) {
      if ((b[p] & ~0x30) || b[p + 1] !== 60 || b[p + 2] || b[p + 3] || b[p + 8] !== 255 || b[p + 9] || b[p + 10] !== 255 || b[p + 11]) break
      const at = ptr(b, p + 4)
      if (at === null || (list.length && !!(b[p] & 16) !== back)) break
      back = !!(b[p] & 16)
      list.push({ at, squeezed: !!(b[p] & 32) })
    }
    if (list.length >= 100) { runs.push({ back, list }); o = p } else o += 4
  }
  for (const r of runs) if (!r.back && runs.some((x) => x.back && x.list.length === r.list.length && x.list.every((c, i) => c.at === r.list[i].at))) return r.list
  return null
}

/** Pokémon number → place in the list, for games that keep 25 empty numbers after Celebi. */
export function cryOrder(b: Uint8Array, count: number, cries: number): ((id: number) => number) | null {
  const n = Math.min(135, count - 277), fits = (o: number) => {
    const seen = new Set<number>()
    for (let i = 0; i < n; i++) { const v = u16(b, o + i * 2); if (v < 251 || v >= cries || seen.has(v)) return false; seen.add(v) }
    return true
  }
  if (n < 100) return null
  const spots: number[] = []
  for (let o = 0; o + n * 2 <= b.length; o += 2) { const v = u16(b, o); if (v >= 251 && v < cries && fits(o)) spots.push(o) }
  // The game's own code must point right at it; the Pokédex keeps similar lists, but those start earlier.
  const used = spots.filter((o) => { for (let p = 0; p + 4 <= b.length; p += 4) if (ptr(b, p) === o) return true; return false })
  return used.length === 1 ? (id) => (id <= 251 ? id - 1 : id < 277 ? 200 : u16(b, used[0] + (id - 277) * 2)) : null
}
/** The same for emerald-expansion, where every Pokémon’s own details say which, sometimes at an odd address. */
export function cryColumn(b: Uint8Array, base: number, stride: number, count: number, cries: number): ((id: number) => number) | null {
  const good: number[] = []
  for (let c = 0; c + 1 < stride; c++) {
    const at = (id: number) => u16(b, base + id * stride + c)
    if (at(1) !== 1 || at(2) !== 2 || at(3) !== 3) continue
    let most = 0
    const seen = new Set<number>()
    for (let id = 1; id < count; id++) { most = Math.max(most, at(id)); seen.add(at(id)) }
    if (most === cries && seen.size > cries * 0.9) good.push(c)
  }
  return good.length === 1 ? (id) => u16(b, base + id * stride + good[0]) - 1 : null
}

export function romCries(b: Uint8Array, P: PackFiles, count: number, wide: { base: number; stride: number } | null, note: FromFiles['note']): (id: number) => string {
  const list = findCries(b), order = list && (wide ? cryColumn(b, wide.base, wide.stride, count, list.length) : cryOrder(b, count, list.length))
  if (!list || !order) { note('Not found in this ROM', 'cries'); return () => '' }
  return (id) => {
    const c = list[order(id)], path = c && `rom/cries/${c.at.toString(16).padStart(6, '0')}.wav`
    if (!c) return ''
    if (!P.has(path)) { const r = readRecording(b, c.at, c.squeezed); if (!r) return ''; P.set(path, toWav(r.d, r.rate)) }
    return path
  }
}
