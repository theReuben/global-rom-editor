/**
 * The Battle Frontier inside a ROM: everyone who fights there, their Pokémon,
 * the people in charge and what they pay. Every list is found by its shape and
 * then has to agree with another one before any of it is used.
 */
import { NATURES } from '../engine/battle/formulas'
import type { TrainerMon } from '../engine/project'
import { ptr, u16, u32, words } from './rom-bytes'
import { KINDS, type Kind } from './frontier'

export interface RomFighter { name: string; cls: number; pic: number; walk: number; before: string; defeat: string; team: TrainerMon[] }
export interface RomFrontier {
  fighters: RomFighter[]
  heads: Map<Kind, { trainer: number; at: [number, number]; party: TrainerMon[]; said: string[] }> | null
  award(kind: Kind, double: boolean): number[]
}
export interface FrontierNames {
  species(n: number): string
  move(n: number): string
  /** Our name for something a Pokémon can hold, or ''. */
  held(n: number): string
  /** Trainer classes that really appear with these pictures. */
  pairs: Set<string>
  speciesName(n: number): string
  moveName(n: number): string
}
const FIGHTER = 52, MON = 16, HEAD = 20

/** What people say is kept as six words out of a big list. */
export function findWords(b: Uint8Array): ((w: number) => { group: number; index: number; text: string } | null) | null {
  // Twenty-two groups: a list, how many are in it, and how many of those are open from the start.
  const group = (o: number) => { const p = ptr(b, o), n = u16(b, o + 4), on = u16(b, o + 6); return p !== null && n > 0 && n <= 512 && on <= n ? { p, n } : null }
  const word = (g: { p: number; n: number }, i: number) => { const at = i < g.n ? ptr(b, g.p + i * 12) : null; return at === null || u32(b, g.p + i * 12 + 4) >= g.n || u32(b, g.p + i * 12 + 8) > 1 ? null : words(b, at) }
  const VALUES = [0, 18, 19, 21]
  for (let o = 0; o + 22 * 8 <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || !group(o) || !group(o + 8) || !group(o + 21 * 8)) continue
    const all = Array.from({ length: 22 }, (_, i) => group(o + i * 8))
    if (all.some((g) => !g) || !all.every((g, i) => VALUES.includes(i) || [0, g!.n >> 1, g!.n - 1].every((k) => { const w = word(g!, k); return !!w && w.length <= 16 }))) continue
    return (w) => { const g = w >> 9, i = w & 511; return w === 0xffff ? null : VALUES.includes(g) ? { group: g, index: i, text: '' } : all[g] ? { group: g, index: i, text: word(all[g]!, i) ?? '' } : null }
  }
  return null
}

export function readRomFrontier(b: Uint8Array, names: FrontierNames): RomFrontier | null {
  // These are asked millions of times while searching, for the same few hundred numbers.
  const once = (f: (n: number) => string) => { const had: (string | undefined)[] = []; return (n: number) => had[n] ?? (had[n] = f(n)) }
  const k = { ...names, species: once(names.species), move: once(names.move), held: once(names.held) }
  const pair = new Uint8Array(65536), pictured = new Uint8Array(256)
  for (const p of names.pairs) { const [cls, pic] = p.split('.').map(Number); if (cls < 256 && pic < 256) { pair[(cls << 8) | pic] = 1; pictured[pic] = 1 } }
  /* Three hundred people: a class, a name, three sayings, and which Pokémon they choose from. */
  const person = (o: number) => o + FIGHTER <= b.length && b[o] < 128 && !b[o + 1] && !b[o + 2] && !b[o + 3] && b[o + 4] > 0xa0 && b[o + 4] < 0xff && b.subarray(o + 5, o + 12).includes(0xff) && ptr(b, o + 48) !== null
  const list = (o: number) => { const l: number[] = [], p = ptr(b, o + 48)!; for (let q = p; l.length < 1024 && u16(b, q) !== 0xffff; q += 2) l.push(u16(b, q)); return l }
  let from = -1, many = 0
  for (let o = 0; o + FIGHTER * 100 <= b.length; o += 4) {
    if (!person(o) || !person(o + FIGHTER) || !person(o + FIGHTER * 2)) continue
    let n = 0
    while (person(o + n * FIGHTER)) n++
    if (n > many) { many = n; from = o }
    o += (n - 1) * FIGHTER
  }
  if (many < 100) return null
  const picks = Array.from({ length: many }, (_, i) => list(from + i * FIGHTER)), most = Math.max(...picks.flat())
  if (picks.some((l) => l.length < 3 || l.length > 1000)) return null

  /* Their Pokémon: as many as the lists above count up to. */
  const mon = (o: number) => o + MON <= b.length && !!k.species(u16(b, o)) && !!k.move(u16(b, o + 2)) && [4, 6, 8].every((i) => !u16(b, o + i) || !!k.move(u16(b, o + i))) && b[o + 10] < 128 && b[o + 11] > 0 && b[o + 11] < 64 && b[o + 12] < 25 && !b[o + 13]
  let mons = -1
  for (let o = 0; o + MON * (most + 1) <= b.length && mons < 0; o += 2) {
    if (!mon(o) || !mon(o + MON)) continue
    let n = 0
    while (mon(o + n * MON)) n++
    if (n === most + 1) mons = o
    o += (n - 1) * MON
  }
  if (mons < 0) return null

  /* What they hold: one number for each kind, all things the battle engine knows, none twice. */
  const kinds = Math.max(...Array.from({ length: most + 1 }, (_, i) => b[mons + i * MON + 10])) + 1
  let items = -1
  for (let o = 0; o + kinds * 2 <= b.length && items < 0; o += 2) {
    if (u16(b, o) || !u16(b, o + 2) || !u16(b, o + 4)) continue
    const l = new Set<number>()
    let i = 1
    for (; i < kinds; i++) { const v = u16(b, o + i * 2); if (l.has(v) || !k.held(v)) break; l.add(v) }
    if (i === kinds && kinds > 20) items = o
  }
  const nature = (n: number) => Object.keys(NATURES)[n], ivs = (iv: number) => ({ hp: iv, atk: iv, def: iv, spa: iv, spd: iv, spe: iv })
  // Training is shared out evenly between the marked numbers: health, attack, defence, speed, then the special ones.
  const spread = (bits: number) => { const n = [0, 1, 2, 3, 4, 5].filter((i) => (bits >> i) & 1).length, each = Math.min(255, Math.floor(510 / Math.max(1, n))), of = (i: number) => ((bits >> i) & 1 ? each : 0); return { hp: of(0), atk: of(1), def: of(2), spe: of(3), spa: of(4), spd: of(5) } }
  const made = (i: number): TrainerMon => { const o = mons + i * MON, held = items < 0 ? 0 : u16(b, items + b[o + 10] * 2); return { species: k.species(u16(b, o)), level: 50, item: held ? k.held(held) : '', moves: [2, 4, 6, 8].map((x) => k.move(u16(b, o + x))).filter(Boolean), nature: nature(b[o + 12]), evs: spread(b[o + 11]), ivs: ivs(31) } }

  /* Which picture and class each has: two lists of equal length, which the ordinary Trainers bear out. */
  const used = [...new Set(Array.from({ length: many }, (_, i) => b[from + i * FIGHTER]))], top = Math.max(...used)
  let pics = -1, classes = -1, least = used.length * 0.4, twice = false
  // Pictures no Trainer has, or the same few over and over, can't fit however far along the classes are.
  const seen = new Int32Array(256).fill(-1), repeats = used.length - used.length * 0.9
  const hopeless = (o: number) => {
    let miss = 0, same = 0
    for (let i = 0; i < used.length; i++) { const v = b[o + used[i]]; if (!pictured[v] && ++miss > least) return true; if (seen[v] === o && ++same > repeats) return true; seen[v] = o }
    return false
  }
  for (let o = 0; o + top + 1 <= b.length; o += 4) if (!hopeless(o)) for (let n = top + 1; n <= 160; n++) {
    let miss = 0
    for (const u of used) if (!pair[(b[o + n + u] << 8) | b[o + u]] && ++miss > least) break
    if (miss > least) continue
    // Further along the same two lists things still fit; they begin where the first pair does.
    if (miss === least && pics >= 0 && n === classes - pics && o - pics <= n) continue
    twice = miss === least && pics >= 0
    if (miss < least || pics < 0) { least = miss; pics = o; classes = o + n }
  }
  // Two places that fit equally well are no answer.
  if (twice) pics = classes = -1
  /* How they look on foot: thirty classes of men and twenty of women, then a look for each. */
  const looks = new Map<number, number>()
  const known = new Uint8Array(256)
  for (const u of used) known[u] = 1
  // Some compilers round each list up to a multiple of four and some don't.
  for (let o = 0; o + 104 <= b.length && !looks.size; o++) if (known[b[o]] && known[b[o + 1]] && known[b[o + 2]]) for (const gap of [0, 2]) {
    if (!known[b[o + 30 + gap]] || (gap && (b[o + 30] || b[o + 31] || o & 3))) continue
    const women = o + 30 + gap, from = women + 20, cls = [...b.subarray(o, o + 30), ...b.subarray(women, women + 20)]
    if (new Set(cls).size !== 50 || !used.every((u) => cls.includes(u))) continue
    ;[...b.subarray(from, from + 30), ...b.subarray(from + 30 + gap, from + 50 + gap)].forEach((g, i) => looks.set(cls[i], g))
    break
  }

  const word = findWords(b)
  const said = (o: number) => speech(Array.from({ length: 6 }, (_, i) => word?.(u16(b, o + i * 2)) ?? null).map((w) => (!w ? '' : w.group === 0 || w.group === 21 ? k.speciesName(w.index) : w.group === 18 || w.group === 19 ? k.moveName(w.index) : w.text)))
  const fighters = picks.map((l, n): RomFighter => {
    const o = from + n * FIGHTER, cls = b[o], team: TrainerMon[] = []
    const order = [...l.map((_, i) => l[(n * 5 + i * 7 + Math.floor((i * 7) / l.length)) % l.length]), ...l]
    for (const i of order) { if (team.length === 6) break; const m = made(i); if (!team.some((x) => x.species === m.species || (x.item && x.item === m.item))) team.push(m) }
    return { name: words(b, o + 4) ?? '', cls: classes < 0 ? -1 : b[classes + cls], pic: pics < 0 ? -1 : b[pics + cls], walk: looks.get(cls) ?? -1, before: said(o + 12), defeat: said(o + 36), team }
  })

  /* The seven in charge: two teams of three each, with when they show up just before. */
  const best = (o: number): TrainerMon | null | undefined => {
    if (!u16(b, o)) return b.subarray(o, o + HEAD).every((x) => !x) ? null : undefined
    // Some are trained a little past what's allowed.
    const e = [...b.subarray(o + 6, o + 12)], moves = [12, 14, 16, 18].map((x) => u16(b, o + x)), held = u16(b, o + 2)
    if (!k.species(u16(b, o)) || b[o + 4] > 31 || !b[o + 4] || b[o + 5] > 24 || (held && !k.held(held)) || e.reduce((x, y) => x + y, 0) > 700 || !moves.every((m) => k.move(m))) return undefined
    return { species: k.species(u16(b, o)), level: 50, item: held ? k.held(held) : '', moves: moves.map(k.move), nature: nature(b[o + 5]), evs: { hp: e[0], atk: e[1], def: e[2], spe: e[3], spa: e[4], spd: e[5] }, ivs: ivs(b[o + 4]) }
  }
  let boss = -1
  for (let o = 28; o + 42 * HEAD <= b.length && boss < 0; o += 2) {
    if (!best(o) || !best(o + HEAD)) continue
    const l = Array.from({ length: 42 }, (_, i) => best(o + i * HEAD))
    // The one who lends Pokémon needn't have any of their own.
    if (l.every((m, i) => (Math.floor(i / 6) === 4 ? m !== undefined : !!m)) && KINDS.every((_, i) => b[o - 28 + i * 4] > 0 && b[o - 28 + i * 4] < b[o - 27 + i * 4] && b[o - 25 + i * 4] < 2)) boss = o
  }
  let heads: RomFrontier['heads'] = null, awards = -1, rows = 0
  if (boss >= 0) {
    // What a win pays follows: a row for each run, with a place for every way of playing.
    const ways = [4, 2, 2, 1, 2, 1, 1], row = (o: number) => ways.every((n, i) => [0, 1, 2, 3].every((j) => (j < n ? b[o + i * 4 + j] > 0 && b[o + i * 4 + j] < 100 : b[o + i * 4 + j] === 0)))
    for (let o = boss + 42 * HEAD; o < boss + 0x2000 && awards < 0; o += 4) if (row(o) && row(o + 28)) { awards = o; while (row(o + rows * 28)) rows++ }
    // Then who they are, followed by what each says after winning or losing.
    for (let o = awards < 0 ? b.length : awards + rows * 28; o < awards + 0x1000 && !heads; o += 2) {
      const ids = KINDS.map((_, i) => u16(b, o + i * 2)), texts = (o + 14 + 3) & ~3
      if (new Set(ids).size !== 7 || ids.some((x) => !x || x > 4000)) continue
      const lines = Array.from({ length: 28 }, (_, i) => { const p = ptr(b, texts + i * 4); return p === null ? null : words(b, p) })
      if (lines.some((l) => !l)) continue
      heads = new Map(KINDS.map((kind, i) => [kind, { trainer: ids[i], at: [b[boss - 28 + i * 4], b[boss - 27 + i * 4]], party: Array.from({ length: 6 }, (_, j) => best(boss + (i * 6 + j) * HEAD)).filter((m): m is TrainerMon => !!m), said: [lines[7 + i]!, lines[21 + i]!].map((x) => x.replace(/\s*\n\s*/g, ' ')) }]))
    }
  }
  return { fighters, heads, award: (kind, double) => (awards < 0 ? [] : Array.from({ length: rows }, (_, r) => b[awards + r * 28 + KINDS.indexOf(kind) * 4 + (double ? 1 : 0)])) }
}

/** Words in capitals, one after the other, as someone would write them. */
export function speech(parts: string[]): string {
  const s = parts.filter(Boolean).map((w) => (/[a-z]/.test(w) ? w : w.toLowerCase()).replace(/\bi\b/g, 'I').replace(/pok[eé](mon|dex)/g, 'Poké$1').replace(/pok[eé]nav/g, 'PokéNav')).join(' ').replace(/ ([!?.…]+)/g, '$1').replace(/\bI am(?= \w)/g, "I'm").replace(/(^|[!?]\s)([a-z])/g, (_, a, x) => a + x.toUpperCase())
  return !s || /[!?.…]$/.test(s) ? s : `${s}.`
}

/* ------------------------------------------------- people on the phone */

export interface RomCall { type: number; who: number; flag: number; name: string; about: string; lines: [text: number, flag: number, sets: number][] }
/** Twenty or so people the player can ring: each kind keeps the same things in slightly different places. */
export function findCalls(b: Uint8Array): RomCall[] {
  const said = (o: number) => { const p = ptr(b, o); return p === null ? null : words(b, p) }
  const lines = (p: number | null): RomCall['lines'] | null => {
    const out: RomCall['lines'] = []
    for (let o = p ?? b.length; o + 8 <= b.length && out.length < 40; o += 8) { const t = u32(b, o); if (!t) return out.length && u16(b, o + 4) === 0xffff ? out : null; const at = ptr(b, o); if (at === null) return null; out.push([at, u16(b, o + 4), u16(b, o + 6)]) }
    return null
  }
  const at = (o: number): RomCall | null => {
    const p = ptr(b, o)
    if (p === null || p & 3 || b[p] > 5 || p + 24 > b.length) return null
    const type = b[p], d = type === 1 || type === 2 || type === 5 ? p + 8 : p + 4, about = said(d), l = type === 3 ? [] : lines(ptr(b, d + (type === 2 ? 4 : 8))), name = type === 2 || ((type === 1 || type === 5) && !u32(b, d + 4)) ? '' : said(d + 4)
    if (about === null || name === null || !l || about.length > 60 || name.length > 24) return null
    return { type, who: b[p + 1], flag: u16(b, p + 2), name, about, lines: l }
  }
  for (let o = 0; o + 80 <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || !at(o) || !at(o + 4) || !at(o + 8)) continue
    const out: RomCall[] = []
    for (let q = o; ; q += 4) { const c = at(q); if (!c) break; out.push(c) }
    // Two rivals, one professor and one boy who moves about: nothing else looks like this.
    if (out.length >= 10 && out.filter((c) => c.type === 4).length === 2 && out.some((c) => c.type === 3)) return out
    o += out.length * 4
  }
  return []
}
