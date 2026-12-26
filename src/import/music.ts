/** The music and sounds of a game: from a decomp's files, or found in a ROM. */
import type { Project } from '../engine/project'
import type { PackFiles } from './pack'
import { u16 } from './rom-bytes'
import type { RomFamily } from './rom-tables'
import { findSongs, keySplits, kindOf, readMidi, readTrack, romBook, Songbook, songName, sourceBanks, sourceSample, srcTone, type Sample } from './songs'

export interface Heard {
  audio: Project['audio']
  music: NonNullable<Project['music']>
  /** Library ids by number or constant. */
  id(song: number | string): string
  /** The song for a class of trainer, by number or constant; '' when it's the usual one. */
  against(trainerClass: number | string): string
}
type Note = (kind: string, what: string) => void

export interface FromFiles { have: Set<string>; files: PackFiles; read(p: string): Promise<string>; bytes(p: string): Promise<Uint8Array | null>; note: Note; tick(done: number): Promise<void> }
export async function sourceMusic(t: FromFiles): Promise<Heard> {
  const audio: Project['audio'] = {}, id = (s: number | string) => { const k = `ex-${String(s).toLowerCase()}`; return audio[k] ? k : '' }
  const list = [...(await t.read('sound/songs/midi/midi.cfg')).matchAll(/^((?:mus|se)_\w+)\.mid:[ \t]*(.*)$/gm)]
  const inc = await t.read('sound/voice_groups.inc'), banks: string[] = []
  for (const m of inc.matchAll(/\.include\s+"([^"]+)"/g)) banks.push(await t.read(m[1]))
  const paths = async (f: string, end: RegExp) => new Map([...(await t.read(f)).matchAll(/(\w+)::?[^\n]*\n\s*\.incbin\s+"([^"]+)"/g)].map((m) => [m[1], m[2].replace(end, '')]))
  const samples = new Map<string, Sample | null>(), waves = new Map<string, Uint8Array | null>()
  for (const [k, p] of await paths('sound/direct_sound_data.inc', /\.bin$/)) { const b = t.have.has(`${p}.wav`) && !/\/(cries|phonemes)\//.test(p) ? await t.bytes(`${p}.wav`) : null; samples.set(k, b && sourceSample(b)) }
  for (const [k, p] of await paths('sound/programmable_wave_data.inc', /^$/)) waves.set(k, await t.bytes(p))
  const bank = sourceBanks(banks), splits = keySplits(await t.read('sound/keysplit_tables.inc'))
  const book = new Songbook<number>('ex/audio', t.files, srcTone(bank, splits, (n) => waves.get(n) ?? null), (n) => { const s = samples.get(n) ?? null; if (!s) t.note('Recordings that couldn’t be read', n.replace('DirectSoundWaveData_', '')); return s })
  let n = 0
  for (const [, name, options] of list) {
    if (++n % 40 === 0) await t.tick(n / list.length)
    const b = await t.bytes(`sound/songs/midi/${name}.mid`), o = (c: string) => new RegExp(`-${c}(\\S+)`).exec(options)?.[1], symbol = name.toUpperCase()
    try {
      const g = bank.groups.get(`voicegroup${o('G') ?? '_dummy'}`)
      if (!b || g === undefined) throw new Error('missing')
      const tracks = readMidi(b, Number(o('V') ?? 127), options.includes('-X') ? 2 : 1), made = book.add(name, tracks, g, Number(o('R') ?? 0) & 127, Number(o('P') ?? 0))
      if (!made) throw new Error('no instruments')
      audio[`ex-${name}`] = { name: songName(symbol), src: made.src, kind: kindOf(symbol, tracks), samples: made.samples }
    } catch { t.note('Songs that couldn’t be read', songName(symbol)) }
  }
  if (!list.length) t.note('Songs', 'They were missing from this copy.')
  const picks = battleSongs(await t.read('src/pokemon.c'))
  return { audio, id, against: (c) => id(picks.classes.get(String(c)) ?? ''), music: usual((s) => id(s), picks.wild, picks.trainer) }
}
/** What GetBattleBGM picks for each class of trainer. The last word on a class wins: earlier ones are for special fights. */
export function battleSongs(code: string): { wild: string; trainer: string; classes: Map<string, string> } {
  const body = /^(?:static )?u16 GetBattleBGM\(void\)\s*\{[\s\S]*?^\}/m.exec(code)?.[0] ?? '', classes = new Map<string, string>()
  let waiting: string[] = [], told = false
  for (const line of (/^( +)switch \((?!GetMonData)[\s\S]*?^\1\}/m.exec(body)?.[0] ?? '').split('\n')) {
    const c = /\bcase (\w+):|\b(default):/.exec(line), r = /return (MUS_\w+)/.exec(line)
    if (c) { waiting = [...(told ? [] : waiting), c[1] ?? c[2]]; told = false }
    if (r) { told = true; for (const w of waiting) classes.set(w, r[1]) }
  }
  const trainer = classes.get('default') ?? 'MUS_VS_TRAINER'
  classes.delete('default')
  return { wild: [...body.matchAll(/return (MUS_\w+)/g)].pop()?.[1] ?? 'MUS_VS_WILD', trainer, classes }
}
const usual = (id: (s: string) => string, wild: string, trainer: string): Heard['music'] => {
  const all = { title: id('MUS_TITLE'), wild: id(wild), trainer: id(trainer), victory: id('MUS_VICTORY_TRAINER'), caught: id('MUS_CAUGHT') }
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v))
}

export async function romMusic(b: Uint8Array, P: string, family: RomFamily | null, asked: number[], files: PackFiles, note: Note): Promise<Heard> {
  const audio: Project['audio'] = {}, id = (n: number | string) => { const k = `${P}-song${n}`; return audio[k] ? k : '' }
  const songs = findSongs(b, [...new Set(asked)])
  if (!songs) { note('Not found in this ROM', 'music'); return { audio, music: {}, id, against: () => '' } }
  const book = romBook(b, 'rom/audio', files), pause = () => new Promise<void>((r) => setTimeout(r))
  for (const [n, h] of songs.entries()) {
    if (n % 60 === 0) await pause()
    if (!n || !h?.tracks.length) continue
    const symbol = family?.songs[n] && family.songs[n] !== '-' ? family.songs[n] : '', label = symbol ? songName(symbol) : `Song ${n}`
    // The Bard's syllables aren't songs.
    if (symbol.startsWith('PH_')) continue
    const tracks = h.tracks.flatMap((p) => readTrack(b, p) ?? [])
    const made = tracks.length === h.tracks.length ? book.add(String(n), tracks, h.tone, h.reverb, h.priority) : null
    if (!made) { note('Songs that couldn’t be read', label); continue }
    audio[`${P}-song${n}`] = { name: label, src: made.src, kind: kindOf(symbol, tracks), samples: made.samples }
  }
  const at = (s: string) => id(family?.songs.indexOf(s) ?? -1), name = (n: number) => family?.songs[n] ?? ''
  return { audio, id, against: (c) => id(family?.battle.classes[Number(c)] ?? -1), music: family ? usual(at, name(family.battle.wild), name(family.battle.trainer)) : {} }
}
/** The song in a map's header. Route 118 has a number of its own, meaning "whichever neighbour is nearer". */
export const mapSong = (b: Uint8Array, header: number, family: RomFamily | null) => { const n = u16(b, header + 0x10); return n === 0x7fff ? Math.max(0, family?.songs.indexOf('MUS_ROUTE119') ?? 0) : n < 0x7fff ? n : 0 }
