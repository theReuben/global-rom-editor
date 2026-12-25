import { describe, expect, it } from 'vitest'
import { usedAssets } from '../src/engine/pack'
import { musicFor, type Assets } from '../src/engine/project'
import { OP, SongPlayer, toWav, wavSamples, type Song, type Track } from '../src/engine/song'
import { addFromPack, emptyPack, updateFromPack } from '../src/import/library'
import { battleSongs, romMusic, sourceMusic } from '../src/import/music'
import { FAMILIES } from '../src/import/rom-tables'
import { findSongs, keySplits, kindOf, readMidi, readTrack, seconds, songName, sourceBanks, sourceSample, srcTone } from '../src/import/songs'
import { tinyProject } from './studio-fixture'

const enc = (s: string) => new TextEncoder().encode(s), word = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255], ptr = (o: number) => word(o + 0x8000000)
const wave = (n = 64) => Int8Array.from({ length: n }, (_, i) => Math.round(100 * Math.sin((i / n) * 2 * Math.PI)))
const song = (over: Partial<Song> = {}, tracks: Track[] = [{ e: [0, OP.voice, 0, 0, OP.vol, 127, 0, OP.note, 69, 127, 48], end: 48 }]): Song => ({ format: 1, reverb: 0, priority: 0, samples: [], voices: { 0: { k: 'sq2', duty: 2, env: [0, 0, 15, 0] } }, tracks, ...over })
function hear(s: Song, secs = 1, samples: Int8Array[] = [], once = false) {
  const rate = 32000, p = new SongPlayer(s, samples, rate), q = once ? new SongPlayer(s, samples, rate, true) : p, l = new Float32Array(rate * secs), r = new Float32Array(rate * secs)
  q.render(l, r)
  return { l, r, p: q, rate }
}
const loud = (a: Float32Array, from: number, to: number) => Math.sqrt(a.slice(from, to).reduce((t, x) => t + x * x, 0) / (to - from))
const pitch = (a: Float32Array, rate: number) => { let n = 0; for (let i = 1; i < a.length; i++) if (a[i - 1] <= 0 && a[i] > 0) n++; return (n * rate) / a.length }

describe('playing songs', () => {
  it('plays the right notes, for the right time', () => {
    const { l, rate, p } = hear(song())
    expect(pitch(l.slice(1000, 20000), rate)).toBeCloseTo(440, -1)
    // 48 ticks at 150 is 48 frames: 0.8 s.
    expect(loud(l, 1000, 24000)).toBeGreaterThan(0.1)
    expect(loud(l, 27500, 32000)).toBe(0)
    expect(p.done).toBe(true)
  })
  it('plays recordings at their pitch, round and round', () => {
    const { l, rate } = hear(song({ samples: [{ hz: 64 * 262, loop: 0 }], voices: { 0: { k: 'pcm', s: 0, env: [255, 0, 255, 0] } } }), 1, [wave()])
    expect(pitch(l.slice(1000, 20000), rate)).toBeCloseTo(262 * 2 ** (9 / 12), -1)
  })
  it('sounds the same in small pieces as in one go', () => {
    const s = song({ reverb: 50, samples: [{ hz: 13379, loop: 10 }], voices: { 0: { k: 'pcm', s: 0, env: [60, 250, 100, 200] } } }), whole = hear(s, 1, [wave()]).l
    const p = new SongPlayer(s, [wave()], 32000), l = new Float32Array(32000), r = new Float32Array(32000)
    for (let i = 0; i < 32000; i += 777) p.render(l, r, i, Math.min(777, 32000 - i))
    expect(l).toEqual(whole)
  })
  it('puts sounds on the left or right, and drums at their own pitch', () => {
    const t = [{ e: [0, OP.voice, 0, 0, OP.vol, 127, 0, OP.pan, -64, 0, OP.note, 69, 127, 40], end: 48 }], a = hear(song({}, t))
    expect([loud(a.l, 0, 9000) > 0.1, loud(a.r, 0, 9000)]).toEqual([true, 0])
    const d = hear(song({ voices: { 0: { k: 'keys', drums: true, of: [{ k: 'sq1', duty: 2, key: 57, env: [0, 0, 15, 0] }], at: { 69: 0 } } } }))
    expect(pitch(d.l.slice(1000, 20000), d.rate)).toBeCloseTo(220, -1)
  })
  it('goes round for ever, or once when asked', () => {
    const t = [{ e: [0, OP.voice, 0, 0, OP.vol, 127, 12, OP.note, 69, 127, 4], end: 24, loop: 6 }], a = hear(song({}, t), 3), at = (tick: number) => loud(a.l, Math.round((tick / 59.7275) * 32000), Math.round(((tick + 4) / 59.7275) * 32000))
    expect(a.p.done).toBe(false)
    // First at 12, then every 18 ticks.
    for (const n of [12, 30, 48, 66]) { expect(at(n)).toBeGreaterThan(0.05); expect(at(n + 7)).toBe(0) }
    expect(hear(song({}, t), 1, [], true).p.done).toBe(true)
  })
  it('keeps every sound maker within bounds', () => {
    for (const v of [{ k: 'noise', env: [0, 0, 15, 0] }, { k: 'noise', short: true, env: [1, 2, 5, 3] }, { k: 'wave', w: Array.from({ length: 32 }, (_, i) => i >> 1), env: [0, 1, 9, 2] }, { k: 'sq1', duty: 0, sweep: 0x17, env: [0, 0, 15, 0] }] as Song['voices'][string][]) {
      const { l } = hear(song({ voices: { 0: v } }))
      expect(loud(l, 0, 8000)).toBeGreaterThan(0.01)
      expect(Math.max(...l.map(Math.abs))).toBeLessThan(0.6)
    }
  })
  it('copes with missing recordings and empty loops', () => {
    expect(loud(hear(song({ samples: [{ hz: 8000 }], voices: { 0: { k: 'pcm', s: 0, env: [255, 0, 255, 0] } } })).l, 0, 32000)).toBe(0)
    expect(hear(song({}, [{ e: [], end: 0, loop: 0 }])).p.done).toBe(true)
  })
})

/** One channel: tempo 120, program 0, notes, and a loop from the first beat. */
function midi() {
  const track = [
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0xc0, 0, 0, 0xb0, 7, 100, 0, 0xb0, 10, 32,
    24, 0xff, 6, 1, 0x5b, 0, 0x90, 60, 90, 24, 60, 0, 0, 0xe0, 0, 80, 24, 0x90, 64, 127, 12, 0x80, 64, 0, 12, 0xff, 6, 1, 0x5d, 0, 0xff, 0x2f, 0,
  ]
  return new Uint8Array([...enc('MThd'), 0, 0, 0, 6, 0, 1, 0, 1, 0, 24, ...enc('MTrk'), 0, 0, 0, track.length, ...track])
}
const PLAYED = [0, OP.tempo, 120, 0, OP.voice, 0, 0, OP.vol, 62, 0, OP.pan, -32, 24, OP.note, 60, 92, 24, 24, OP.bend, 16, 24, OP.note, 64, 127, 12]

describe('reading songs', () => {
  it('reads MIDI the way the games are built', () => { expect(readMidi(midi(), 80)).toEqual([{ e: PLAYED, end: 96, loop: 24 }]); expect(() => readMidi(enc('nonsense, really'))).toThrow() })
  /** The same song, as the driver stores it. */
  const stored = (at: number) => [0xbc, 0, 0xbb, 60, 0xbd, 0, 0xbe, 62, 0xbf, 32, 0x98, 0xd0 + 23, 60, 92, 0x98, 0xc0, 80, 0x98, 0xd0 + 11, 64, 127, 0x98, 0xb2, ...ptr(at + 11)]
  it('reads the same song from a ROM', () => {
    const b = new Uint8Array(256); b.set(stored(64), 64)
    expect(readTrack(b, 64)).toEqual({ e: PLAYED, end: 96, loop: 24 })
  })
  it('follows held notes, phrases used again, and short forms', () => {
    const b = new Uint8Array(256)
    b.set([0xcf, 60, 100, 0x84, 0xce, 0xb3, ...ptr(40), 0xb3, ...ptr(40), 0xb1]); b.set([0xd3, 50, 0x82, 52, 0x82, 0xb4], 40)
    expect(readTrack(b, 0)).toEqual({ e: [0, 0, 60, 100, 4, 4, 0, 50, 100, 4, 2, 0, 52, 100, 4, 2, 0, 50, 100, 4, 2, 0, 52, 100, 4], end: 12 })
  })
  it('gives up on what isn’t a song', () => { const b = new Uint8Array(64); expect(readTrack(b, 0)).toBe(null); b.set([0xb2, ...ptr(60)]); expect(readTrack(b, 0)).toBe(null); b.set([0xb3, ...ptr(0)]); expect(readTrack(b, 0)).toBe(null) })

  /** Song 0 is silence; the others play one square wave. */
  function rom(n = 60) {
    const b = new Uint8Array(0x4000).fill(0xff), table = 0x100
    b.set([0, 0, 0, 0, ...ptr(0x1000)], 0x800)
    b.set([1, 0, 5, 0x80 | 40, ...ptr(0x1000), ...ptr(0x900)], 0x810)
    b.set(stored(0x900), 0x900)
    b.set([2, 60, 0, 0, 2, 0, 0, 0, 0, 0, 15, 0], 0x1000)
    for (let i = 0; i < n; i++) b.set([...ptr(i ? 0x810 : 0x800), 0, 0, 0, 0], table + i * 8)
    return b
  }
  it('finds the songs in a ROM, and only trusts them when maps agree', async () => {
    expect(findSongs(rom(), [3, 59])).toHaveLength(60)
    expect(findSongs(rom(), [3, 200])).toBe(null)
    expect(findSongs(rom(), [])).toBe(null)
    const files = new Map(), h = await romMusic(rom(), 'rom-x', null, [3], files, () => {})
    expect(h.audio[h.id(3)]).toMatchObject({ name: 'Song 3', kind: 'music', samples: [] })
    expect(JSON.parse(new TextDecoder().decode(files.get('rom/audio/songs/3.song')))).toMatchObject({ reverb: 40, priority: 5, voices: { 0: { k: 'sq2', duty: 2 } } })
    expect([h.id(0), h.id(99)]).toEqual(['', ''])
    const notes: string[] = []
    expect((await romMusic(rom(5), 'rom-x', null, [3], files, (_, w) => notes.push(w))).audio).toEqual({})
    expect(notes).toEqual(['music'])
  })
  it('names songs, and tells music from sounds', () => {
    expect(['MUS_RG_VS_WILD', 'SE_PC_ON', 'SE_M_CUT', 'MUS_ROUTE101', 'MUS_POKE_CENTER'].map(songName)).toEqual(['Battle: Wild (FireRed)', 'PC On', 'Move: Cut', 'Route 101', 'Poké Center'])
    const [t] = readMidi(midi())
    expect([kindOf('MUS_X', [t]), kindOf('SE_X', [t]), kindOf('MUS_X', [{ ...t, loop: undefined }])]).toEqual(['music', 'sound', 'sound'])
    expect(seconds([t])).toBeCloseTo(2, 1)
  })
  it('knows the names in every family', () => { for (const f of Object.values(FAMILIES)) { expect(f.songs[f.battle.wild]).toMatch(/VS_WILD/); expect(f.songs[f.battle.trainer]).toMatch(/VS_TRAINER/) } })
})

const SOURCE: Record<string, string | Uint8Array> = {
  'sound/songs/midi/midi.cfg': 'mus_field.mid:  -E -R40 -G_field -V080 -P5\nmus_gone.mid: -E -G_field\nph_a.mid: -E -G_field\n', 'sound/songs/midi/mus_field.mid': midi(),
  'sound/voice_groups.inc': '.include "sound/a.inc"\n.include "sound/b.inc"\n',
  'sound/a.inc': 'voice_group field\n\tvoice_keysplit_all voicegroup_kit\n', 'sound/b.inc': 'voice_group kit, 60\n\tvoice_directsound_no_resample 48, 32, DirectSoundWaveData_thud, 255, 250, 0, 200 @ boom\n\tvoice_square_1 60, 0, 0, 1, 0, 0, 15, 0\n\tvoice_noise 60, 0, 0, 0, 1, 2, 3\n\tvoice_noise 60, 0, 0, 0, 1, 2, 3\n\tvoice_programmable_wave 60, 0, Wave_1, 0, 1, 2, 3\n',
  'sound/keysplit_tables.inc': 'keysplit two, 10\n\tsplit 0, 40\n\tsplit 1, 128\n',
  'sound/direct_sound_data.inc': '\t.align 2\nDirectSoundWaveData_thud:: @ odd\n\t.incbin "sound/thud.bin"\n', 'sound/thud.wav': toWav(wave(), 8000),
  'sound/programmable_wave_data.inc': 'Wave_1::\n\t.incbin "sound/1.pcm"\n', 'sound/1.pcm': new Uint8Array(16).fill(0x1f),
  'src/pokemon.c': 'u16 GetBattleBGM(void)\n{\n    if (x)\n        switch (GetMonData(a))\n        {\n        case SPECIES_A:\n            return MUS_ODD;\n        }\n    switch (class)\n    {\n    case CLASS_A:\n    case CLASS_B:\n        if (y)\n            return MUS_WRONG;\n        return MUS_FIELD;\n    default:\n        return MUS_VS_TRAINER;\n    }\n    return MUS_FIELD;\n}\n',
}
const heard = async () => {
  const files = new Map<string, Uint8Array>(), notes: string[] = [], bytes = async (p: string) => { const f = SOURCE[p]; return f === undefined ? null : typeof f === 'string' ? enc(f) : f }
  return { files, notes, h: await sourceMusic({ have: new Set(Object.keys(SOURCE)), files, bytes, read: async (p) => new TextDecoder().decode((await bytes(p)) ?? new Uint8Array()), note: (k, w) => notes.push(`${k}: ${w}`), tick: async () => {} }) }
}
describe('reading a decomp’s music', () => {
  it('gives each song only the instruments it plays', async () => {
    const { files, notes, h } = await heard()
    expect(Object.keys(h.audio)).toEqual(['ex-mus_field'])
    const s: Song = JSON.parse(new TextDecoder().decode(files.get(h.audio['ex-mus_field'].src)))
    expect(s).toMatchObject({ reverb: 40, priority: 5, samples: [{ hz: 8000 }], tracks: [{ e: PLAYED }] })
    expect(s.voices).toEqual({ 0: { k: 'keys', drums: true, of: [{ k: 'pcm', s: 0, env: [255, 250, 0, 200], key: 48, pan: -64, fix: true }, { k: 'wave', w: Array.from({ length: 32 }, (_, i) => (i & 1 ? 15 : 1)), env: [0, 1, 2, 3] }], at: { 60: 0, 64: 1 } } })
    expect(notes).toEqual(['Songs that couldn’t be read: Gone'])
    expect([h.id('MUS_FIELD'), h.id('MUS_NONE'), h.against('CLASS_B'), h.against('CLASS_C'), h.music.wild]).toEqual(['ex-mus_field', '', 'ex-mus_field', '', 'ex-mus_field'])
  })
  it('reads battle music, key maps and recordings', () => {
    expect([...battleSongs(String(SOURCE['src/pokemon.c'])).classes]).toEqual([['CLASS_A', 'MUS_FIELD'], ['CLASS_B', 'MUS_FIELD']])
    expect(battleSongs('').trainer).toBe('MUS_VS_TRAINER')
    const s = keySplits(String(SOURCE['sound/keysplit_tables.inc'])).get('keysplit_two')!
    expect([s[10], s[39], s[40], s[127]]).toEqual([0, 0, 1, 1])
    expect(sourceSample(toWav(wave(), 8000))).toEqual({ data: wave(), hz: 8000 })
    expect(wavSamples(toWav(wave(5), 8000))).toEqual(wave(5))
    expect(sourceSample(enc('not a sound'))).toBe(null)
    const t = srcTone(sourceBanks([String(SOURCE['sound/b.inc'])]), new Map(), () => null)
    expect(t(0, 1)).toMatchObject({ type: 1, value: 1, env: [0, 0, 15, 0] })
  })
})

describe('music in a project', () => {
  const pack = async () => {
    const { files, h } = await heard(), p = emptyPack('ex', 'Ex'), base = tinyProject(), place = structuredClone(Object.values(base.maps)[0])
    p.audio = h.audio; p.music = h.music
    p.maps = { far: { ...place, id: 'far', name: 'Far', music: 'ex-mus_field', tilesets: [], objects: [], connections: {} } }
    return { p, files, base }
  }
  it('comes with a map, and brings battle music unless some is chosen', async () => {
    const { p, files, base } = await pack(), r = addFromPack(base, p, files, { maps: ['far'] })
    expect(r.project.audio['ex-mus_field'].samples).toHaveLength(1)
    expect(musicFor(r.project, 'wild')).toBe('ex-mus_field')
    expect([musicFor(r.project, 'victory'), musicFor(base, 'wild')]).toEqual(['chip:victory', 'chip:battle'])
    expect(musicFor(addFromPack({ ...base, music: { wild: '' } }, p, files, { maps: ['far'] }).project, 'wild')).toBe('')
    const assets: Assets = new Map([...r.files, ['unused.png', new Uint8Array(1)]])
    expect(usedAssets(r.project, assets).size).toBe(2)
  })
  it('arrives with an update too', async () => {
    const { p, files, base } = await pack(), before = { ...p, audio: {}, music: {}, maps: { far: { ...p.maps!.far, music: '' } } }
    const u = updateFromPack(addFromPack(base, before, files, { maps: ['far'] }).project, { ...p, hash: '1'.repeat(64) }, files)
    expect(u.project.maps.far.music).toBe('ex-mus_field')
    expect(u.project.audio['ex-mus_field']).toBeTruthy()
  })
})
