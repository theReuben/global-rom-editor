/** Turns the songs of a decomp (MIDI files) or a ROM into the studio's own kind, with only the instruments each one uses. */
import { OP, SIZES, toWav, type Instrument, type Song, type Track, type Voice } from '../engine/song'
import type { PackFiles } from './pack'
import { ptr, u16, u32 } from './rom-bytes'

/** Lengths the driver can count, from gClockTable; the last is a whole note. */
const CLOCK = [...Array.from({ length: 25 }, (_, i) => i), 28, 30, 32, 36, 40, 42, 44, 48, 52, 54, 56, 60, 64, 66, 68, 72, 76, 78, 80, 84, 88, 90, 92, 96]
const HOLD = 1e6
type Told = { t: number; v: number[] }

function track(list: Told[], end: number, loop?: number): Track {
  const e: number[] = []
  let was = 0
  for (const { t, v } of list) if (t < end) { e.push(t - was, ...v); was = t }
  return { e, end, ...(loop !== undefined ? { loop } : {}) }
}

/** A song's or sound's name from its constant: MUS_RG_VS_WILD, SE_PC_ON. */
export function songName(symbol: string): string {
  const s = symbol.replace(/^(MUS|SE)_/, ''), kanto = /^RG_/.test(s), hoenn = /^RS_/.test(s)
  const words = s.replace(/^R[GS]_/, '').toLowerCase().split('_').map((w) => (/^(pc|tv|hp|exp|tm|hm|ss|gba|npc|pvp|b)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
  return words.join(' ').replace(/^Vs /, 'Battle: ').replace(/^B (?=[A-Z])/, 'Battle ').replace(/^M (?=\w)/, 'Move: ').replace(/([a-z])(\d+)/gi, '$1 $2').replace(/Poke\b/g, 'Poké').replace(/Pokemon/g, 'Pokémon') + (kanto ? ' (FireRed)' : hoenn ? ' (Ruby)' : '')
}
/** Seconds until it ends or goes round. */
export function seconds(tracks: Track[]): number {
  let at = 0, tick = 0, tempo = 150, t = 0
  const e = tracks[0]?.e ?? [], end = Math.max(0, ...tracks.map((x) => x.end))
  for (; at < e.length; at += 2 + SIZES[e[at + 1]]) { t += (e[at] * 150) / tempo; tick += e[at]; if (e[at + 1] === OP.tempo) tempo = e[at + 2] || 1 }
  return (t + (Math.max(0, end - tick) * 150) / tempo) / 59.7275
}
/** Background music repeats or is long; the rest are sounds to play once. */
export const kindOf = (symbol: string, tracks: Track[]): 'music' | 'sound' => (!symbol.startsWith('SE_') && (tracks.some((t) => t.loop !== undefined) || seconds(tracks) > 15 || /VICTORY|CAUGHT|TITLE/.test(symbol)) ? 'music' : 'sound')

/* -------------------------------------------------------------- MIDI */

/** Follows tools/mid2agb, which makes the games' songs from the same files. `volume` scales everything, out of 127. */
export function readMidi(b: Uint8Array, volume = 127, clocks = 1): Track[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 14 || v.getUint32(0) !== 0x4d546864 || v.getUint16(8) > 1) throw new Error('not a MIDI file')
  const div = v.getUint16(12), n = v.getUint16(10), when = (t: number) => Math.floor((24 * clocks * t) / div)
  type Raw = { t: number; s: number; a: number; b: number; meta?: string; tempo?: number }
  const read = (o: number): { list: Raw[]; end: number; next: number } => {
    if (v.getUint32(o) !== 0x4d54726b) throw new Error('a track is missing')
    const next = o + 8 + v.getUint32(o + 4), list: Raw[] = []
    let p = o + 8, t = 0, run = 0
    const long = () => { let x = 0, c; do { c = b[p++]; x = (x << 7) | (c & 127) } while (c & 128 && p < next); return x }
    while (p < next) {
      t += long()
      let s = b[p]
      if (s < 128) s = run; else p++
      if (s === 0xff) {
        const kind = b[p++], len = long()
        if (kind === 0x2f) return { list, end: t, next }
        if (kind >= 1 && kind <= 7 && len <= 2) list.push({ t, s, a: 0, b: 0, meta: String.fromCharCode(...b.subarray(p, p + len)) })
        if (kind === 0x51) list.push({ t, s, a: 0, b: 0, tempo: (b[p] << 16) | (b[p + 1] << 8) | b[p + 2] })
        p += len; run = 0
      } else if (s >= 0xf0) { p += long(); run = 0 } else if (s < 128) throw new Error('it is damaged')
      else { run = s; const two = s >> 4 !== 0xc && s >> 4 !== 0xd; list.push({ t, s, a: b[p], b: two ? b[p + 1] : 0 }); p += two ? 2 : 1 }
    }
    return { list, end: t, next }
  }
  const out: Track[] = []
  let at = 14, first: ReturnType<typeof read> | undefined
  for (let k = 0; k < n && at + 8 <= b.length; k++) {
    const r = read(at)
    at = r.next; first ??= r
    let from: number | undefined, end = Infinity, seen: number | undefined
    for (const m of first.list) { if (m.meta === ']' || m.meta === '][') { if (seen !== undefined) { from = seen; end = when(m.t); break } } if (m.meta === '[' ) seen = when(m.t) }
    const stop = Math.min(end, when(Math.max(first.end, r.end)))
    for (let chan = 0; chan < 16; chan++) {
      const mine = r.list.filter((e) => e.s < 0xf0 && (e.s & 15) === chan)
      if (!mine.some((e) => e.s >> 4 === 9 && e.b)) continue
      // The order things happen in when they fall together: `o` is EventType in midi.h.
      const list: (Told & { o: number })[] = []
      if (!out.length) for (const e of first.list) if (e.tempo) list.push({ t: when(e.t), o: 0x19, v: [OP.tempo, Math.floor((Math.round(60000000 / e.tempo) * clocks) / 2) * 2] })
      let extra = 0
      mine.forEach((e, i) => {
        const t = when(e.t), put = (o: number, ...x: number[]) => list.push({ t, o, v: x }), kind = e.s >> 4
        if (kind === 9 && e.b) {
          const off = mine.find((x, j) => j > i && x.a === e.a && (x.s >> 4 === 8 || (x.s >> 4 === 9 && !x.b)))
          if (!off) throw new Error('a note never ends')
          put(0x40 + e.a, OP.note, e.a, Math.min(127, Math.ceil(e.b / 4) * 4), Math.max(1, Math.floor((24 * clocks * (off.t - e.t)) / div)))
        } else if (kind === 0xc) put(0x21, OP.voice, e.a)
        else if (kind === 0xe) put(0x23, OP.bend, e.b - 64)
        else if (kind === 0xb) {
          const c = (op: number, x = e.b) => put(0x22, op, x)
          if (e.a === 1) c(OP.mod); else if (e.a === 7) c(OP.vol, Math.floor((e.b * volume) / 127)); else if (e.a === 10) c(OP.pan, e.b - 64)
          else if (e.a === 0x14) c(OP.bendRange); else if (e.a === 0x15) c(OP.lfoSpeed); else if (e.a === 0x16) c(OP.modType); else if (e.a === 0x18) c(OP.tune, e.b - 64)
          else if (e.a === 0x1a) c(OP.lfoDelay); else if (e.a === 0x21 || e.a === 0x27) c(OP.prio); else if (e.a === 0x1e) extra = e.b
          else if (e.a === 0x1d || e.a === 0x1f) { if (extra === 8) c(OP.echoVol); if (extra === 9) c(OP.echoLen) }
        }
      })
      list.sort((x, y) => x.t - y.t || x.o - y.o)
      const note = list.findIndex((e) => e.v[0] === OP.note), vol = list.findIndex((e) => e.v[0] === OP.vol)
      if (vol < 0 || vol > note) list.unshift({ t: 0, o: 0, v: [OP.vol, volume] })
      out.push(track(list, stop, from))
    }
  }
  return out
}

/* --------------------------------------------------------------- ROM */

/** One track as the driver would run it (ply_* in m4a_1.s and m4a.c), up to where it ends or starts repeating. */
export function readTrack(b: Uint8Array, start: number): Track | null {
  const list: Told[] = [], met = new Map<number, number>(), back: number[] = []
  let p = start, t = 0, run = 0, key = 60, vel = 0, repeats = 0
  const open = new Map<number, Told>()
  for (let n = 0; n < 60000 && p < b.length; n++) {
    if (!back.length && !met.has(p)) met.set(p, t)
    let c = b[p]
    if (c < 0x80) c = run; else { p++; if (c >= 0xbd) run = c }
    if (c < 0x80) return null
    if (c <= 0xb0) { t += CLOCK[c - 0x80]; continue }
    if (c >= 0xcf) {
      let gate = CLOCK[c - 0xcf]
      if (b[p] < 0x80) { key = b[p++]; if (b[p] < 0x80) { vel = b[p++]; if (b[p] < 0x80) gate += b[p++] } }
      const e = { t, v: [OP.note, key, vel, gate || HOLD] }
      if (c === 0xcf) open.set(key, e)
      list.push(e)
      continue
    }
    const one = (op: number, f = (x: number) => x) => { list.push({ t, v: [op, f(b[p++])] }) }, signed = (x: number) => x - 64
    switch (c) {
      case 0xb1: return track(list, t)
      case 0xb2: { const to = ptr(b, p), from = to === null ? undefined : met.get(to); if (from === undefined) return null; return track(list, t, from < t ? from : undefined) }
      case 0xb3: { const to = ptr(b, p); if (to === null || back.length > 2) return null; back.push(p + 4); p = to; break }
      case 0xb4: if (back.length) p = back.pop()!; break
      case 0xb5: { const times = b[p], to = ptr(b, p + 1); if (to === null) return null; if (!times) return track(list, t, met.get(to)); if (++repeats < times) p = to; else { repeats = 0; p += 5 } break }
      case 0xb9: { const op = b[p]; p += 3; if (op >= 6) p += 4; break }
      case 0xba: one(OP.prio); break
      case 0xbb: one(OP.tempo, (x) => x * 2); break
      // Almost every track begins by saying its key isn't moved.
      case 0xbc: if (b[p] || list.some((e) => e.v[0] === OP.shift)) one(OP.shift, (x) => (x << 24) >> 24); else p++; break
      case 0xbd: one(OP.voice); break
      case 0xbe: one(OP.vol); break
      case 0xbf: one(OP.pan, signed); break
      case 0xc0: one(OP.bend, signed); break
      case 0xc1: one(OP.bendRange); break
      case 0xc2: one(OP.lfoSpeed); break
      case 0xc3: one(OP.lfoDelay); break
      case 0xc4: one(OP.mod); break
      case 0xc5: one(OP.modType); break
      case 0xc8: one(OP.tune, signed); break
      case 0xcc: p += 2; break
      case 0xcd: { const x = b[p++]; if (x === 8) one(OP.echoVol); else if (x === 9) one(OP.echoLen); else p += [0, 4, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 2, 4][x] ?? 0; break }
      case 0xce: { if (b[p] < 0x80) key = b[p++]; const e = open.get(key); if (e) { e.v[3] = Math.max(1, t - e.t); open.delete(key) } break }
      default: return null
    }
  }
  return null
}

export interface Header { at: number; tracks: number[]; priority: number; reverb: number; tone: number }
function header(b: Uint8Array, at: number): Header | null {
  const n = b[at]
  if (at % 4 || n > 16 || at + 8 + n * 4 > b.length) return null
  const tone = ptr(b, at + 4), tracks = Array.from({ length: n }, (_, i) => ptr(b, at + 8 + i * 4))
  if ((n && tone === null) || tracks.some((x) => x === null)) return null
  return { at, tracks: tracks as number[], priority: b[at + 2], reverb: b[at + 3] & 0x80 ? b[at + 3] & 0x7f : 0, tone: tone ?? 0 }
}
/**
 * gSongTable: pointers to song headers, each with the player it belongs to
 * written twice or once. Only trusted when the music that maps ask for is there.
 */
export function findSongs(b: Uint8Array, asked: number[]): (Header | null)[] | null {
  const entry = (o: number) => { const p = o < 0 || o + 8 > b.length ? null : ptr(b, o); return p !== null && u16(b, o + 4) < 32 && u16(b, o + 6) < 32 ? header(b, p) : null }
  let best: { at: number; n: number } | null = null
  for (let o = 0; o + 8 <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || b[o + 5] || b[o + 7] || !entry(o)) continue
    let n = 0, sung = 0
    for (let h = entry(o); h && n < 4096; h = entry(o + n * 8)) { n++; if (h.tracks.length) sung++ }
    if (n >= 50 && sung > n / 2 && (!best || n > best.n)) best = { at: o, n }
    if (n > 1) o += (n - 1) * 8
  }
  if (!best) return null
  const songs = Array.from({ length: best.n }, (_, i) => entry(best!.at + i * 8)), good = asked.filter((i) => songs[i]?.tracks.length && songs[i]!.tracks.every((p) => readTrack(b, p))).length
  return asked.length && good >= asked.length * 0.95 ? songs : null
}

/* ------------------------------------------------------- instruments */

/** One instrument as the games store it (struct ToneData). */
export interface Tone<G> {
  type: number; key: number; pan: number; env: [number, number, number, number]
  sample?: string; value?: number; wave?: number[]
  group?: G; split?: (key: number) => number
}
export interface Sample { data: Int8Array; hz: number; loop?: number }

/** Builds songs that share their recordings. */
export class Songbook<G> {
  private paths = new Map<string, string>()
  constructor(private readonly dir: string, private readonly files: PackFiles, private readonly tone: (g: G, i: number) => Tone<G> | null, private readonly sample: (id: string) => Sample | null) {}

  /** Writes the song, and says which files it needs; null when none of its instruments can be played. */
  add(id: string, tracks: Track[], g: G, reverb: number, priority: number): { src: string; samples: string[] } | null {
    const samples: Song['samples'] = [], from: string[] = [], voices: Song['voices'] = {}, keys = new Map<number, Set<number>>()
    for (const { e } of tracks) {
      let now = -1
      for (let i = 0; i < e.length; i += 2 + SIZES[e[i + 1]]) {
        if (e[i + 1] === OP.voice) now = e[i + 2]
        if (e[i + 1] === OP.note && now >= 0) { if (!keys.has(now)) keys.set(now, new Set()); keys.get(now)!.add(e[i + 2]) }
      }
    }
    const voice = (t: Tone<G> | null): Voice | null => {
      if (!t || t.type & 0xc0) return null
      const chip = t.type & 7, env = (chip ? [t.env[0] & 7, t.env[1] & 7, t.env[2] & 15, t.env[3] & 7] : t.env) as Tone<G>['env']
      const base = { env, ...(t.key !== 60 ? { key: t.key } : {}), ...(t.pan & 0x80 && (t.pan - 0xc0) * 2 ? { pan: (t.pan - 0xc0) * 2 } : {}), ...(t.type & 8 ? { fix: true } : {}) }
      if (chip === 1) return { k: 'sq1', duty: (t.value ?? 0) & 3, ...base, ...(!(t.pan & 0x80) && t.pan & 0x70 ? { sweep: t.pan } : {}) }
      if (chip === 2) return { k: 'sq2', duty: (t.value ?? 0) & 3, ...base }
      if (chip === 3) return t.wave ? { k: 'wave', w: t.wave, ...base } : null
      if (chip === 4) return { k: 'noise', ...((t.value ?? 0) & 1 ? { short: true } : {}), ...base }
      if (chip || !t.sample) return null
      const s = this.sample(t.sample)
      if (!s?.data.length) return null
      let path = this.paths.get(t.sample)
      if (!path) { path = `${this.dir}/samples/${t.sample.replace(/^DirectSoundWaveData_/, '')}.wav`; this.files.set(path, toWav(s.data, Math.max(1, Math.round(s.hz)))); this.paths.set(t.sample, path) }
      let i = from.indexOf(path)
      if (i < 0) { i = from.push(path) - 1; samples.push({ hz: Math.round(s.hz * 1024) / 1024, ...(s.loop !== undefined ? { loop: s.loop } : {}) }) }
      return { k: 'pcm', s: i, ...(t.type & 0x10 ? { back: true } : {}), ...base }
    }
    for (const [n, used] of keys) {
      const t = this.tone(g, n)
      let made: Instrument | null = null
      if (t && t.type & 0xc0 && t.group !== undefined) {
        const of: Voice[] = [], at: Record<string, number> = {}, seen = new Map<number, number>()
        for (const k of [...used].sort((a, b) => a - b)) {
          const i = t.split ? t.split(k) : k
          if (!seen.has(i)) { const v = voice(this.tone(t.group, i)); seen.set(i, v ? of.push(v) - 1 : -1) }
          if (seen.get(i)! >= 0) at[k] = seen.get(i)!
        }
        if (of.length) made = { k: 'keys', ...(t.type & 0x80 ? { drums: true } : {}), of, at }
      } else made = voice(t)
      if (made) voices[n] = made
    }
    if (!Object.keys(voices).length) return null
    const song: Song = { format: 1, reverb, priority, samples, voices, tracks }, src = `${this.dir}/songs/${id}.song`
    this.files.set(src, new TextEncoder().encode(JSON.stringify(song)))
    return { src, samples: from }
  }
}

/** Instruments straight from a ROM; groups are offsets. */
export function romBook(b: Uint8Array, dir: string, files: PackFiles): Songbook<number> {
  const tone = (g: number, i: number): Tone<number> | null => {
    const o = g + i * 12, type = b[o]
    if (o < 0 || o + 12 > b.length) return null
    const p = ptr(b, o + 4), base = { type, key: b[o + 1], pan: b[o + 3], env: [b[o + 8], b[o + 9], b[o + 10], b[o + 11]] as Tone<number>['env'] }
    if (type & 0xc0) {
      // Groups and key maps may start before the ROM's own data for them does.
      const to = u32(b, o + 4) - 0x08000000, map = u32(b, o + 8) - 0x08000000
      return { ...base, group: to, ...(type & 0x40 ? { split: (k: number) => b[map + k] ?? 0 } : {}) }
    }
    const chip = type & 7
    if (chip === 3) return p === null ? null : { ...base, wave: Array.from({ length: 32 }, (_, k) => (b[p + (k >> 1)] >> (k & 1 ? 0 : 4)) & 15) }
    if (chip) return { ...base, value: b[o + 4] }
    return p === null ? null : { ...base, sample: p.toString(16).padStart(6, '0') }
  }
  const sample = (id: string): Sample | null => {
    const o = parseInt(id, 16), n = u32(b, o + 12), loop = u32(b, o + 8)
    if (o + 16 + n > b.length || n > 1 << 20 || u16(b, o)) return null
    return { data: Int8Array.from(b.subarray(o + 16, o + 16 + n), (x) => (x << 24) >> 24), hz: u32(b, o + 4) / 1024, ...(b[o + 3] & 0xc0 && loop < n ? { loop } : {}) }
  }
  return new Songbook(dir, files, tone, sample)
}

/* ------------------------------------------------------- decomp files */

/** The project's own instrument lists: every group in the order it is built, one after another, as in the ROM. */
export function sourceBanks(inc: string[]) {
  const tones: { op: string; a: string[] }[] = [], groups = new Map<string, number>()
  for (const text of inc) for (const line of text.split('\n')) {
    const m = /^\s*(voice_\w+)\s+([^@]*)/.exec(line)
    if (!m) continue
    const a = m[2].split(',').map((x) => x.trim())
    if (m[1] === 'voice_group') groups.set(`voicegroup_${a[0]}`, tones.length - (Number(a[1]) || 0)); else tones.push({ op: m[1], a })
  }
  return { tones, groups }
}
/** Which part of a split instrument each key uses, from keysplit_tables.inc. */
export function keySplits(text: string): Map<string, number[]> {
  const out = new Map<string, number[]>()
  let now: number[] = [], at = 0
  for (const line of text.split('\n')) {
    const k = /^\s*keysplit\s+(\w+)(?:\s*,\s*(\d+))?/.exec(line), s = /^\s*split\s+(\d+)\s*,\s*(\d+)/.exec(line)
    if (k) { now = []; at = Number(k[2]) || 0; out.set(`keysplit_${k[1]}`, now) }
    if (s) for (; at < Number(s[2]); at++) now[at] = Number(s[1])
  }
  return out
}
/** A recording and its GBA settings, the way tools/wav2agb reads them. */
export function sourceSample(b: Uint8Array): Sample | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 44 || v.getUint32(0) !== 0x52494646) return null
  let rate = 0, key = 60, tune = 0, loop: number | undefined, end = Infinity, pitch = 0, data: Uint8Array | undefined, over: number | undefined
  for (let o = 12; o + 8 <= b.length;) {
    const id = v.getUint32(o), n = v.getUint32(o + 4, true), p = o + 8
    if (id === 0x666d7420) { if (v.getUint16(p, true) !== 1 || v.getUint16(p + 2, true) !== 1 || v.getUint16(p + 14, true) !== 8) return null; rate = v.getUint32(p + 4, true) }
    if (id === 0x64617461) data = b.subarray(p, p + n)
    if (id === 0x736d706c) { key = Math.min(127, v.getUint32(p + 12, true)); tune = v.getUint32(p + 16, true) / 2 ** 32 / 100; if (v.getUint32(p + 28, true)) { loop = v.getUint32(p + 44, true); end = v.getUint32(p + 48, true) + 1 } }
    if (id === 0x61676270) pitch = v.getUint32(p, true)
    if (id === 0x6167626c) over = v.getUint32(p, true)
    o = p + n + (n & 1)
  }
  if (!data || !rate) return null
  const hz = pitch ? pitch / 1024 : Math.floor((key === 60 && !tune ? rate : rate * 2 ** ((60 - key) / 12 + tune / 1200)) * 1024) / 1024
  return { data: Int8Array.from(data.subarray(0, over ?? end), (x) => x - 128), hz, ...(loop !== undefined ? { loop } : {}) }
}
/** Reads instruments from those lists, with the arguments in the order asm/macros/music_voice.inc has them. */
export function srcTone(bank: ReturnType<typeof sourceBanks>, splits: Map<string, number[]>, wave: (name: string) => Uint8Array | null) {
  const KINDS: Record<string, number> = { directsound: 0, directsound_no_resample: 8, directsound_alt: 16, square_1: 1, square_1_alt: 9, square_2: 2, square_2_alt: 10, programmable_wave: 3, programmable_wave_alt: 11, noise: 4, noise_alt: 12 }
  return (g: number, i: number): Tone<number> | null => {
    const t = bank.tones[g + i]
    if (!t) return null
    const op = t.op.slice(6), env = t.a.slice(-4).map(Number) as Tone<number>['env'], base = { key: 60, pan: 0, env }
    if (op === 'keysplit' || op === 'keysplit_all') {
      const group = bank.groups.get(t.a[0]), split = splits.get(t.a[1])
      return group === undefined ? null : { ...base, type: split ? 0x40 : 0x80, group, ...(split ? { split: (k: number) => split[k] ?? 0 } : {}) }
    }
    const type = KINDS[op], pan = Number(t.a[1]) || 0
    if (type === undefined) return null
    const chip = type & 7, own = { type, key: Number(t.a[0]), env }
    if (!chip) return { ...own, pan: pan ? pan | 0x80 : 0, sample: t.a[2] }
    if (chip === 1) return { ...own, pan: Number(t.a[2]) || 0, value: Number(t.a[3]) }
    if (chip === 3) { const w = wave(t.a[2]); return w ? { ...own, pan: 0, wave: Array.from({ length: 32 }, (_, k) => (w[k >> 1] >> (k & 1 ? 0 : 4)) & 15) } : null }
    return { ...own, pan: 0, value: Number(t.a[2]) }
  }
}
