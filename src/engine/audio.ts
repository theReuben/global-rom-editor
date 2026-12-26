/** Sound: imported files, plus built-in effects and original chip tunes. */
import { SongPlayer, wavSamples, type Song } from './song'
import type { Assets, Project, Species } from './project'

/** Notes are `C4`, `-` holds, `.` rests; each is one eighth note. */
interface Tune { bpm: number; lead: string; bass: string; drums?: string }
const TUNES: Record<string, Tune> = {
  town: {
    bpm: 104,
    lead: 'E5 - G5 - C6 - B5 G5 A5 - - G5 E5 - - . F5 - A5 - G5 - E5 C5 D5 - - E5 D5 - - . E5 - G5 - C6 - B5 G5 A5 - C6 - A5 G5 E5 - F5 - E5 D5 G5 - B4 D5 C5 - - - - - . .',
    bass: 'C3 . G3 . E3 . G3 . F3 . A3 . C3 . G3 . D3 . A3 . C3 . E3 . G3 . B3 . G3 . D3 . C3 . G3 . E3 . G3 . F3 . A3 . C3 . E3 . F3 . A3 . G3 . B3 . C3 . G3 . C3 . . .',
  },
  route: {
    bpm: 132,
    lead: 'G4 . C5 D5 E5 - - D5 C5 . E5 . G5 - - - A5 - G5 - E5 - C5 - D5 - - - - . G4 . G4 . C5 D5 E5 - - F5 G5 . C6 . A5 - - - G5 - E5 - D5 - E5 D5 C5 - - - - - . .',
    bass: 'C3 C3 G3 . C3 C3 G3 . C3 C3 G3 . E3 E3 G3 . F3 F3 C4 . F3 F3 C4 . G3 G3 D4 . G3 G3 B3 . C3 C3 G3 . C3 C3 G3 . E3 E3 B3 . F3 F3 C4 . G3 G3 D4 . G3 G3 B3 . C3 C3 G3 . C3 . G3 .',
    drums: 'k . s . k k s .',
  },
  indoor: {
    bpm: 92,
    lead: 'G5 - E5 - C5 - E5 - F5 - D5 - B4 - - . E5 - C5 - A4 - C5 - D5 - - - G4 - - . G5 - E5 - C5 - E5 - A5 - F5 - D5 - - . G5 - F5 - D5 - B4 - C5 - - - - - . .',
    bass: 'C3 . . . E3 . . . D3 . . . G3 . . . A2 . . . F3 . . . G3 . . . B2 . . . C3 . . . E3 . . . F3 . . . D3 . . . G3 . . . G2 . . . C3 . . . C3 . . .',
  },
  battle: {
    bpm: 172,
    lead: 'A4 C5 E5 A5 G5 - E5 - F5 E5 D5 C5 E5 - - . A4 C5 E5 A5 B5 - A5 - G5 F5 E5 D5 E5 - - . F5 - F5 E5 D5 - A4 - G5 - G5 F5 E5 - B4 - C5 D5 E5 F5 G5 A5 B5 C6 B5 - G#5 - E5 - - .',
    bass: 'A2 A2 A3 A2 A2 A2 A3 A2 F2 F2 F3 F2 E2 E2 E3 E2 A2 A2 A3 A2 A2 A2 A3 A2 G2 G2 G3 G2 E2 E2 E3 E2 D3 D3 D3 D3 D3 D3 D3 D3 E3 E3 E3 E3 E3 E3 E3 E3 F3 F3 F3 F3 G3 G3 G3 G3 E3 E3 G#3 G#3 B3 B3 E3 E3',
    drums: 'k h s h k k s h',
  },
  trainer: {
    bpm: 180,
    lead: 'D5 - A4 D5 F5 - D5 F5 A5 - G5 F5 E5 - C5 - D5 - A4 D5 F5 - A5 - A#5 - A5 G5 A5 - - . C6 - A5 F5 C5 - F5 A5 G5 - E5 C5 G4 - C5 E5 F5 - G5 - A5 - A#5 - A5 - G5 E5 C#5 - A4 .',
    bass: 'D3 D3 D3 D3 D3 D3 D3 D3 F3 F3 F3 F3 C3 C3 C3 C3 D3 D3 D3 D3 D3 D3 D3 D3 A#2 A#2 A#2 A#2 A2 A2 A2 A2 F3 F3 F3 F3 F3 F3 F3 F3 C3 C3 C3 C3 C3 C3 C3 C3 A#2 A#2 A#2 A#2 G2 G2 G2 G2 A2 A2 A2 A2 A2 A2 A2 A2',
    drums: 'k h s h k k s s',
  },
  victory: {
    bpm: 140,
    lead: 'C5 C5 C5 E5 G5 - E5 G5 C6 - - - - - . . A5 - F5 A5 G5 - E5 - D5 E5 F5 D5 C5 - - .',
    bass: 'C3 . G3 . C3 . G3 . E3 . G3 . C3 . G3 . F3 . A3 . E3 . G3 . G3 . B3 . C3 . G3 .',
    drums: 'k . s . k . s .',
  },
}
export const BUILTIN_MUSIC: { id: string; name: string }[] = [
  { id: 'chip:town', name: 'Gentle town' }, { id: 'chip:route', name: 'Open road' }, { id: 'chip:indoor', name: 'At home' },
  { id: 'chip:battle', name: 'Wild battle' }, { id: 'chip:trainer', name: 'Trainer battle' }, { id: 'chip:victory', name: 'Victory' },
]

type Wave = OscillatorType | 'noise'
/** [wave, from Hz, to Hz, seconds, volume, delay] */
type Beep = [Wave, number, number, number, number, number?]
const SOUNDS: Record<string, Beep[]> = {
  select: [['square', 880, 880, 0.04, 0.25], ['square', 1320, 1320, 0.05, 0.25, 0.04]],
  move: [['square', 660, 660, 0.03, 0.15]],
  cancel: [['square', 520, 360, 0.07, 0.2]],
  text: [['square', 740, 740, 0.012, 0.06]],
  bump: [['square', 130, 90, 0.08, 0.3]],
  door: [['noise', 900, 200, 0.18, 0.3], ['triangle', 220, 440, 0.15, 0.3, 0.05]],
  hop: [['square', 300, 700, 0.14, 0.2]],
  alert: [['square', 1100, 1100, 0.07, 0.3], ['square', 1480, 1480, 0.16, 0.3, 0.08]],
  hit: [['noise', 1600, 300, 0.14, 0.45]],
  superhit: [['noise', 2600, 200, 0.24, 0.6], ['square', 220, 70, 0.2, 0.3]],
  weakhit: [['noise', 700, 200, 0.09, 0.3]],
  faint: [['square', 620, 90, 0.5, 0.3]],
  whoosh: [['noise', 500, 2600, 0.16, 0.35]],
  crackle: [['noise', 900, 3000, 0.1, 0.4], ['noise', 700, 2400, 0.12, 0.4, 0.12], ['noise', 1200, 400, 0.24, 0.4, 0.24]],
  splash: [['noise', 3600, 600, 0.34, 0.4], ['triangle', 700, 240, 0.25, 0.25]],
  zap: [0, 1, 2, 3].map((i): Beep => ['sawtooth', i % 2 ? 240 : 1500, i % 2 ? 1300 : 200, 0.07, 0.2, i * 0.07]),
  rustle: [['noise', 5000, 3000, 0.09, 0.22], ['noise', 6000, 3000, 0.1, 0.22, 0.11], ['noise', 4600, 2400, 0.12, 0.2, 0.23]],
  chime: ['E6', 'G6', 'C7'].map((n, i): Beep => ['triangle', hz(n), hz(n), 0.22, 0.3, i * 0.07]),
  bubble: [0, 1, 2].map((i): Beep => ['triangle', 260 + i * 60, 620 + i * 90, 0.09, 0.4, i * 0.11]),
  rumble: [['noise', 260, 90, 0.5, 0.9], ['triangle', 70, 45, 0.45, 0.5]],
  warp: [['triangle', 300, 900, 0.2, 0.35], ['triangle', 900, 300, 0.24, 0.3, 0.2]],
  slash: [['noise', 6000, 1500, 0.1, 0.4], ['square', 1800, 500, 0.08, 0.12]],
  up: [['triangle', 400, 1100, 0.3, 0.4]],
  down: [['triangle', 900, 260, 0.3, 0.4]],
  throw: [['triangle', 300, 1000, 0.25, 0.35]],
  shake: [['square', 260, 200, 0.07, 0.3], ['square', 330, 260, 0.05, 0.25, 0.09]],
  click: [['square', 1200, 1200, 0.04, 0.3]],
  exp: [['triangle', 500, 1300, 0.5, 0.25]],
  ring: [0, 1, 2, 3, 4, 5].map((i) => ['square', i % 2 ? 1180 : 940, i % 2 ? 1180 : 940, 0.05, 0.12, i * 0.055]),
  save: [['square', 660, 660, 0.08, 0.25], ['square', 990, 990, 0.16, 0.25, 0.1]],
  buy: [['square', 1400, 1400, 0.05, 0.25], ['square', 1900, 1900, 0.12, 0.25, 0.06]],
  encounter: [0, 1, 2, 3, 4, 5].map((i): Beep => ['square', i % 2 ? 500 : 900, i % 2 ? 900 : 500, 0.09, 0.25, i * 0.09]),
  item: ['C5', 'E5', 'G5', 'C6'].map((n, i): Beep => ['square', hz(n), hz(n), i === 3 ? 0.3 : 0.09, 0.25, i * 0.1]),
  levelup: ['G4', 'C5', 'E5', 'G5', 'E5', 'G5'].map((n, i): Beep => ['square', hz(n), hz(n), i === 5 ? 0.35 : 0.08, 0.25, i * 0.085]),
  heal: ['E5', 'E5', 'E5', 'G5', 'C6'].map((n, i): Beep => ['triangle', hz(n), hz(n), i === 4 ? 0.5 : 0.14, 0.5, i * 0.18]),
  caught: ['C5', 'C5', 'E5', 'G5', 'E5', 'G5', 'C6'].map((n, i): Beep => ['square', hz(n), hz(n), i === 6 ? 0.5 : 0.1, 0.25, i * 0.11]),
}
/** Beats a minute of a built-in tune, or 0. */
export const builtinTempo = (id: string) => TUNES[id.replace(/^chip:/, '')]?.bpm ?? 0
export const BUILTIN_SOUNDS = Object.keys(SOUNDS)

function hz(n: string): number {
  const m = /^([A-G])(#?)(\d)$/.exec(n)!
  const semi = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]]! + (m[2] ? 1 : 0) + 12 * (Number(m[3]) - 4)
  return 261.63 * 2 ** (semi / 12)
}

export class Sound {
  private ctx: AudioContext | null = null
  private musicOut!: GainNode
  private soundOut!: GainNode
  private playing = ''
  private stopMusic: (() => void) | null = null
  private files = new Map<string, Promise<AudioBuffer | null>>()
  private noise: AudioBuffer | null = null
  volume = { music: 0.6, sound: 0.7 }

  constructor(private p: Project, private assets: Assets) {}

  /** Browsers only allow sound after a key press or click. */
  unlock() {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return
      this.ctx = new AudioContext()
      this.musicOut = this.ctx.createGain(); this.musicOut.connect(this.ctx.destination)
      this.soundOut = this.ctx.createGain(); this.soundOut.connect(this.ctx.destination)
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate)
      const d = this.noise.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      this.setVolume()
      const want = this.playing
      this.playing = ''
      this.music(want)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  /** Seconds of sound so far, or null while there is none. */
  get clock(): number | null { return this.ctx?.state === 'running' ? this.ctx.currentTime : null }
  setVolume(v = this.volume) {
    this.volume = v
    if (this.ctx) { this.musicOut.gain.value = v.music * 0.5; this.soundOut.gain.value = v.sound * 0.6 }
  }
  dispose() { this.stopMusic?.(); void this.ctx?.close(); this.ctx = null }

  private resolve(id: string) { return this.p.audio[id]?.src ?? id }
  /** A song from a game, with its recordings; null when a file is missing. */
  private player(id: string, src: string, once = false): SongPlayer | null {
    try {
      const own = this.assets.get(src), song = own && (JSON.parse(new TextDecoder().decode(own)) as Song)
      return song && this.ctx ? new SongPlayer(song, (this.p.audio[id]?.samples ?? []).map((s) => { const b = this.assets.get(s); return b ? wavSamples(b) : new Int8Array() }), this.ctx.sampleRate, once) : null
    } catch { return null }
  }
  /** Keeps a little ahead of what's being heard. */
  private stream(p: SongPlayer): () => void {
    const ctx = this.ctx!, out = ctx.createGain(), n = Math.round(ctx.sampleRate / 4)
    out.connect(this.musicOut)
    let at = ctx.currentTime + 0.06
    const fill = () => {
      if (at < ctx.currentTime) at = ctx.currentTime + 0.06
      // Enough for a window in the background, where timers run once a second.
      for (let k = 0; k < 4 && !p.done && at < ctx.currentTime + 2; k++) {
        const b = ctx.createBuffer(2, n, ctx.sampleRate), s = ctx.createBufferSource()
        p.render(b.getChannelData(0), b.getChannelData(1))
        s.buffer = b; s.connect(out); s.start(at)
        at += n / ctx.sampleRate
      }
      if (p.done) clearInterval(timer)
    }
    const timer = setInterval(fill, 100)
    fill()
    return () => { clearInterval(timer); out.gain.setTargetAtTime(0, ctx.currentTime, 0.02); setTimeout(() => out.disconnect(), 150) }
  }
  private load(path: string, id = path) {
    let f = this.files.get(path)
    if (!f) {
      const bytes = this.assets.get(path)
      f = path.endsWith('.song') ? Promise.resolve(this.short(id, path)) : bytes && this.ctx ? this.ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer).catch(() => null) : Promise.resolve(null)
      this.files.set(path, f)
    }
    return f
  }

  /** A sound effect, played through once ahead of time. */
  private short(id: string, src: string): AudioBuffer | null {
    const p = this.player(id, src, true), rate = this.ctx?.sampleRate ?? 0
    if (!p) return null
    const l = new Float32Array(rate * 12), r = new Float32Array(rate * 12)
    let n = 0
    for (const step = Math.round(rate / 20); !p.done && n + step <= l.length; n += step) p.render(l, r, n, step)
    if (!n) return null
    const b = this.ctx!.createBuffer(2, n, rate)
    b.copyToChannel(l.subarray(0, n), 0); b.copyToChannel(r.subarray(0, n), 1)
    return b
  }

  play(id: string) {
    const ctx = this.ctx
    if (!ctx) return
    const src = this.resolve(id)
    const beeps = SOUNDS[src.replace(/^chip:/, '')]
    if (!beeps) {
      void this.load(src, id).then((b) => { if (b && this.ctx) { const n = ctx.createBufferSource(); n.buffer = b; n.connect(this.soundOut); n.start() } })
      return
    }
    for (const [wave, from, to, len, vol, delay = 0] of beeps) this.beep(this.soundOut, wave, from, to, ctx.currentTime + delay, len, vol)
  }

  /** `rate` slows it down, which is how fainting sounds. */
  cry(s: Species, rate = 1) {
    const ctx = this.ctx
    if (!ctx) return
    if (s.cry) {
      void this.load(s.cry).then((b) => { if (b && this.ctx) { const n = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = 0.9; n.buffer = b; n.playbackRate.value = rate; n.connect(g).connect(this.soundOut); n.start() } })
      return
    }
    // Made up, but always the same for the same Pokémon: small ones are high and quick.
    let h = 7
    for (const c of s.id) h = (h * 31 + c.charCodeAt(0)) >>> 0
    const pick = (n: number) => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 16) % n }
    const base = Math.max(110, 760 / (1 + Math.log10(1 + s.weight))) * rate, parts = 2 + pick(3)
    let at = ctx.currentTime
    for (let i = 0; i < parts; i++) {
      const len = (0.08 + pick(12) / 100) / rate, from = base * (0.7 + pick(80) / 100), to = from * (0.6 + pick(90) / 100)
      this.beep(this.soundOut, pick(3) ? 'square' : 'sawtooth', from, to, at, len, 0.2)
      this.beep(this.soundOut, 'square', from * 1.02, to * 1.01, at, len, 0.12)
      at += len * 0.85
    }
  }

  private beep(out: AudioNode, wave: Wave, from: number, to: number, at: number, len: number, vol: number) {
    const ctx = this.ctx!
    const g = ctx.createGain()
    g.gain.setValueAtTime(vol, at)
    g.gain.setValueAtTime(vol, at + len * 0.6)
    g.gain.linearRampToValueAtTime(0, at + len)
    g.connect(out)
    if (wave === 'noise') {
      const n = ctx.createBufferSource()
      n.buffer = this.noise
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + len)
      n.connect(f).connect(g); n.start(at); n.stop(at + len)
    } else {
      const o = ctx.createOscillator()
      o.type = wave
      o.frequency.setValueAtTime(from, at)
      if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + len)
      o.connect(g); o.start(at); o.stop(at + len)
    }
  }

  music(id: string) {
    if (id === this.playing) return
    this.playing = id
    this.stopMusic?.()
    this.stopMusic = null
    if (!this.ctx || !id) return
    const src = this.resolve(id)
    if (src.startsWith('chip:')) { const t = TUNES[src.slice(5)]; if (t) this.stopMusic = this.sequence(t); return }
    if (src.endsWith('.song')) { const p = this.player(id, src); if (p) this.stopMusic = this.stream(p); return }
    let node: AudioBufferSourceNode | null = null, stopped = false
    this.stopMusic = () => { stopped = true; node?.stop() }
    void this.load(src).then((b) => {
      if (!b || stopped || !this.ctx) return
      node = this.ctx.createBufferSource()
      node.buffer = b; node.loop = true
      node.connect(this.musicOut); node.start()
    })
  }

  private sequence(t: Tune): () => void {
    const ctx = this.ctx!
    const out = ctx.createGain()
    out.connect(this.musicOut)
    const step = 30 / t.bpm
    const part = (s: string) => {
      const a = s.split(' ')
      return a.map((n, i) => { let len = 1; while (a[i + len] === '-') len++; return n === '-' || n === '.' ? null : { f: hz(n), len } })
    }
    const lead = part(t.lead), bass = part(t.bass), drums = t.drums?.split(' ')
    let i = 0, at = ctx.currentTime + 0.05
    const fill = () => {
      while (at < ctx.currentTime + 0.4) {
        const l = lead[i % lead.length], b = bass[i % bass.length], d = drums?.[i % drums.length]
        if (l) { this.beep(out, 'square', l.f, l.f, at, step * l.len * 0.92, 0.13); this.beep(out, 'triangle', l.f, l.f, at, step * l.len * 0.92, 0.1) }
        if (b) this.beep(out, 'triangle', b.f, b.f, at, step * b.len * 0.9, 0.34)
        if (d === 'k') this.beep(out, 'sine', 140, 45, at, 0.09, 0.4)
        if (d === 's') this.beep(out, 'noise', 3000, 1200, at, 0.07, 0.13)
        if (d === 'h') this.beep(out, 'noise', 8000, 6000, at, 0.025, 0.08)
        at += step; i++
      }
    }
    fill()
    const timer = setInterval(fill, 100)
    return () => { clearInterval(timer); out.gain.setTargetAtTime(0, ctx.currentTime, 0.04); setTimeout(() => out.disconnect(), 400) }
  }
}
