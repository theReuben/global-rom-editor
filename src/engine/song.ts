/**
 * Plays songs the way Game Boy Advance games do: notes on a handful of
 * instruments, mixed as they play. Follows the sound driver in the decomps
 * (src/m4a_1.s, src/m4a.c), so looped music never needs a big recording.
 */

interface Tone { pan?: number; key?: number; env: [number, number, number, number]; fix?: boolean }
export type Voice =
  /** A recording; `s` counts into the song's samples. */
  | ({ k: 'pcm'; s: number; back?: boolean } & Tone)
  | ({ k: 'sq1'; duty: number; sweep?: number } & Tone)
  | ({ k: 'sq2'; duty: number } & Tone)
  /** 32 steps of 0 to 15. */
  | ({ k: 'wave'; w: number[] } & Tone)
  | ({ k: 'noise'; short?: boolean } & Tone)
/** One instrument, or a different one for each key. Drums play at their own pitch and place. */
export type Instrument = Voice | { k: 'keys'; drums?: boolean; of: Voice[]; at: Record<string, number> }
/** Ticks since the event before, then what happens and its values, all in one list. `end` is the tick it stops at, or jumps back from. */
export interface Track { e: number[]; loop?: number; end: number }
export interface Song {
  format: 1
  reverb: number
  priority: number
  /** What each sample plays at for middle C, and where it repeats from. */
  samples: { hz: number; loop?: number }[]
  voices: Record<string, Instrument>
  tracks: Track[]
}
/** Events, and how many values follow each. */
export const OP = { note: 0, voice: 1, vol: 2, pan: 3, bend: 4, bendRange: 5, tune: 6, shift: 7, tempo: 8, mod: 9, modType: 10, lfoSpeed: 11, lfoDelay: 12, prio: 13, echoVol: 14, echoLen: 15 } as const
export const SIZES = [3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
export const FPS = 16777216 / 280896
const MASTER = 13 / 16, CHANNELS = 5, HELD = 1e9

/** 8-bit mono WAV, which is all these songs use. */
export function wavSamples(b: Uint8Array): Int8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let o = 12; o + 8 <= b.length;) {
    const n = v.getUint32(o + 4, true)
    if (v.getUint32(o) === 0x64617461) return Int8Array.from(b.subarray(o + 8, o + 8 + n), (x) => x - 128)
    o += 8 + n + (n & 1)
  }
  return new Int8Array()
}
export function toWav(d: Int8Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + d.length + (d.length & 1)), v = new DataView(out.buffer), word = (o: number, s: string) => [...s].forEach((c, i) => { out[o + i] = c.charCodeAt(0) })
  word(0, 'RIFF'); v.setUint32(4, out.length - 8, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); word(36, 'data'); v.setUint32(40, d.length, true)
  d.forEach((x, i) => { out[44 + i] = x + 128 })
  return out
}

class TrackState {
  at = 0; tick = 0; next = 0; done = false
  vol = 0; pan = 0; bend = 0; bendRange = 2; tune = 0; shift = 0; mod = 0; modType = 0; lfoSpeed = 0x16; lfoDelay = 0; prio = 0; echoVol = 0; echoLen = 0; voice: Instrument | null = null
  lfoWait = 0; lfoAt = 0; modNow = 0; right = 0; left = 0; pitch = 0; changed = true
  constructor(readonly t: Track, readonly n: number) { this.next = t.e.length ? t.e[0] : Infinity }
  settle() {
    let x = (this.vol * 64) >> 5, y = 2 * this.pan
    if (this.modType === 1) x = (x * (this.modNow + 128)) >> 7
    if (this.modType === 2) y += this.modNow
    y = Math.max(-128, Math.min(127, y))
    this.right = ((y + 128) * x) >> 8; this.left = ((127 - y) * x) >> 8
    this.pitch = (this.tune + this.bend * this.bendRange) * 4 + this.shift * 256 + (this.modType === 0 ? 16 * this.modNow : 0)
    this.changed = false
  }
}
const enum Stage { off, attack, decay, sustain, release, echo }
class Channel {
  stage: Stage = Stage.off; starting = false; stopping = false
  gate = 0; prio = 0; key = 0; vel = 0; pan = 0; track: TrackState | null = null; voice!: Voice
  env = 0; right = 0; left = 0; echoVol = 0; echoLen = 0; hz = 0; pos = 0
  // Only for the four built-in sound makers.
  count = 0; goal = 0; hold = 0; reg = 0; lfsr = 0x7fff; bit = 0; swept = 0
  outL = 0; outR = 0
  get on() { return this.stage !== Stage.off || this.starting }
  volumes() {
    const t = this.track!
    this.right = Math.min(255, ((128 + this.pan) * this.vel * t.right) >> 14)
    this.left = Math.min(255, ((127 - this.pan) * this.vel * t.left) >> 14)
  }
}
/** Period register for a key in 256ths, from MidiKeyToCgbFreq: 2048 less the period. */
const toneReg = (key: number) => { const k = key < 36 * 256 ? 0 : Math.min(130 * 256 + 255, key - 36 * 256); return Math.min(2047, Math.round(2048 - 2004 * 2 ** (-k / 3072))) }
/** From gNoiseTable: keys 21 to 80 step down through the shift and divider. */
const noiseReg = (key: number) => { const k = key <= 20 ? 0 : Math.min(59, key - 21); return k > 55 ? 59 - k : ((13 - (k >> 2)) << 4) | (7 - (k & 3)) }
const WAVE_VOL = [0, 0, 0.25, 0.25, 0.25, 0.25, 0.5, 0.5, 0.5, 0.5, 0.75, 0.75, 0.75, 0.75, 1, 1]
/** How fast a song starts out, in beats a minute: 24 ticks to a beat, 150 of the clock's steps to a tick. */
export function tempoOf(s: Song): number {
  let best = 150, first = Infinity
  for (const { e } of s.tracks) for (let at = 0, t = 0; at < e.length; at += 2 + SIZES[e[at + 1]]) { t += e[at]; if (t >= first) break; if (e[at + 1] === OP.tempo) { best = e[at + 2]; first = t; break } }
  return Math.round(((best * FPS * 60) / 150 / 24) * 10) / 10
}
/** One built-in sound maker at its loudest, next to a full-scale recording. */
export const CHIP = 0.25

export class SongPlayer {
  private tracks: TrackState[]
  private pcm = Array.from({ length: CHANNELS }, () => new Channel())
  private chip = { sq1: new Channel(), sq2: new Channel(), wave: new Channel(), noise: new Channel() }
  private beat = 0; private tempo = 150; private left = 0; private c15 = 14
  private echo: Float32Array; private echoAt = 0; private near: number
  /** Every track has ended and the last note has faded. */
  done = false
  /** `once` stops where the song would go round again. */
  constructor(readonly song: Song, private readonly samples: Int8Array[], readonly rate: number, private readonly once = false) {
    this.tracks = song.tracks.map((t, i) => new TrackState(t, i))
    this.echo = new Float32Array(Math.round((7 * rate) / FPS)); this.near = Math.round((6 * rate) / FPS)
  }
  /** Does it go round forever? */
  get loops() { return !this.once && this.song.tracks.some((t) => t.loop !== undefined) }

  render(l: Float32Array, r: Float32Array, from = 0, n = l.length) {
    l.fill(0, from, from + n); r.fill(0, from, from + n)
    for (let o = from; o < from + n;) {
      if (this.left < 1) { this.left += this.rate / FPS; this.frame() }
      const c = Math.min(Math.floor(this.left), from + n - o)
      this.mix(l, r, o, c)
      this.left -= c; o += c
    }
  }

  /* ----------------------------------------------- sixty times a second */

  private frame() {
    this.beat += this.tempo
    while (this.beat >= 150) { this.beat -= 150; for (const t of this.tracks) if (!t.done) this.tick(t) }
    for (const t of this.tracks) if (t.changed) { t.settle(); for (const c of this.all()) if (c.on && c.track === t) { c.volumes(); this.pitch(c) } }
    this.chips()
    for (const c of this.pcm) if (c.on) this.envelope(c)
    this.done = this.tracks.every((t) => t.done) && !this.all().some((c) => c.on)
  }
  private everyone: Channel[] | undefined
  private all() { return (this.everyone ??= [...this.pcm, ...Object.values(this.chip)]) }

  private tick(t: TrackState) {
    for (const c of this.all()) if (c.on && c.track === t && c.gate && !--c.gate) c.stopping = true
    const { e, end } = t.t, loop = this.once ? undefined : t.t.loop
    if (t.tick >= end) {
      if (loop === undefined || loop >= end) { t.done = true; for (const c of this.all()) if (c.on && c.track === t) c.stopping = true; return }
      // Every event keeps its distance from where the loop starts.
      t.at = 0; t.next = e.length ? e[0] : Infinity; t.tick = loop
      while (t.next < loop) { t.at += 2 + SIZES[e[t.at + 1]]; t.next = t.at < e.length ? t.next + e[t.at] : Infinity }
    }
    while (t.next <= t.tick) {
      const op = e[t.at + 1], a = e[t.at + 2]
      if (op === OP.note) this.note(t, a, e[t.at + 3], e[t.at + 4])
      else this.set(t, op, a)
      t.at += 2 + SIZES[op]
      t.next = t.at < e.length ? t.next + e[t.at] : Infinity
    }
    t.tick++
    if (!t.lfoSpeed || !t.mod) return
    if (t.lfoWait) { t.lfoWait--; return }
    t.lfoAt = (t.lfoAt + t.lfoSpeed) & 255
    const s = t.lfoAt >= 64 && t.lfoAt < 192 ? 128 - t.lfoAt : (t.lfoAt << 24) >> 24, m = (t.mod * s) >> 6
    if (m !== t.modNow) { t.modNow = m; t.changed = true }
  }
  private set(t: TrackState, op: number, a: number) {
    switch (op) {
      case OP.voice: t.voice = this.song.voices[a] ?? null; return
      case OP.vol: t.vol = a; break
      case OP.pan: t.pan = a; break
      case OP.bend: t.bend = a; break
      case OP.bendRange: t.bendRange = a; break
      case OP.tune: t.tune = a; break
      case OP.shift: t.shift = a; break
      case OP.tempo: this.tempo = a; return
      case OP.mod: t.mod = a; if (!a) this.still(t); return
      case OP.modType: t.modType = a; break
      case OP.lfoSpeed: t.lfoSpeed = a; if (!a) this.still(t); return
      case OP.lfoDelay: t.lfoDelay = a; return
      case OP.prio: t.prio = a; return
      case OP.echoVol: t.echoVol = a; return
      case OP.echoLen: t.echoLen = a; return
    }
    t.changed = true
  }
  private still(t: TrackState) { t.lfoAt = 0; t.modNow = 0; t.changed = true }

  private note(t: TrackState, key: number, vel: number, gate: number) {
    const i = t.voice
    if (!i) return
    const v = i.k === 'keys' ? i.of[i.at[key]] : i, drums = i.k === 'keys' && i.drums
    if (!v) return
    const prio = Math.min(255, this.song.priority + t.prio), c = v.k === 'pcm' ? this.free(prio, t) : this.chip[v.k]
    if (!c || (v.k !== 'pcm' && c.on && !c.stopping && (c.prio > prio || (c.prio === prio && c.track!.n < t.n)))) return
    t.lfoWait = t.lfoDelay
    if (t.lfoDelay) this.still(t)
    t.settle()
    Object.assign(c, { stage: Stage.off, starting: true, stopping: false, gate: gate || HELD, prio, key: drums ? (v.key ?? 60) : key, vel, pan: drums ? (v.pan ?? 0) : 0, track: t, voice: v, echoVol: t.echoVol, echoLen: t.echoLen, pos: 0, swept: 0 })
    c.volumes(); this.pitch(c)
  }
  /** An idle channel, or the least important one to take over. */
  private free(prio: number, t: TrackState): Channel | null {
    let best: Channel | null = null, p = prio, n = t.n, fading = false
    for (const c of this.pcm) {
      if (!c.on) return c
      if (c.stopping && !fading) { fading = true; p = c.prio; n = c.track!.n; best = c; continue }
      if (fading && !c.stopping) continue
      if (c.prio < p || (c.prio === p && c.track!.n >= n)) { p = c.prio; n = c.track!.n; best = c }
    }
    return best
  }
  private pitch(c: Channel) {
    const v = c.voice, key = Math.max(0, c.key * 256 + c.track!.pitch)
    if (v.k === 'pcm') c.hz = v.fix ? 13379 : (this.song.samples[v.s]?.hz ?? 0) * 2 ** ((key / 256 - 60) / 12)
    else if (v.k === 'noise') { const r = noiseReg(key >> 8); c.hz = 524288 / ((r & 7) || 0.5) / 2 ** ((r >> 4) + 1) }
    else { let r = toneReg(key); if (v.fix) r = (r + 1) & 0x7fe; c.reg = r; c.hz = (v.k === 'wave' ? 65536 : 131072) / (2048 - r) }
  }

  private envelope(c: Channel) {
    const [a, d, s, r] = c.voice.env
    if (c.starting) { c.starting = false; if (c.stopping) { c.stage = Stage.off; return } c.stage = Stage.attack; c.env = 0 }
    if (c.stage === Stage.echo) { if (--c.echoLen <= 0) c.stage = Stage.off }
    else if (c.stopping) { c.env = (c.env * r) >> 8; if (c.env <= c.echoVol) this.fade(c) }
    else if (c.stage === Stage.decay) { c.env = (c.env * d) >> 8; if (c.env <= s) { c.env = s; if (s) c.stage = Stage.sustain; else this.fade(c) } }
    else if (c.stage === Stage.attack) { c.env += a; if (c.env >= 255) { c.env = 255; c.stage = Stage.decay } }
    const e = c.env * MASTER / 65536
    c.outL = c.left * e; c.outR = c.right * e
  }
  private fade(c: Channel) { c.env = c.echoVol; c.stage = c.echoVol ? Stage.echo : Stage.off }

  /** The four built-in sound makers step their volume from 0 to 15, 64 times a second. */
  private chips() {
    const twice = this.c15 === 0
    this.c15 = this.c15 ? this.c15 - 1 : 14
    for (const c of Object.values(this.chip)) {
      if (!c.on) continue
      const [a, d, s, r] = c.voice.env
      const goals = () => { const hard = c.right >= c.left ? c.right >> 1 >= c.left : c.left >> 1 >= c.right; c.goal = Math.min(15, (c.left + c.right) >> 4); c.hold = (c.goal * s + 15) >> 4; c.outL = hard && c.right >= c.left ? 0 : 1; c.outR = hard && c.right < c.left ? 0 : 1 }
      const echo = () => { c.env = (c.goal * c.echoVol + 255) >> 8; c.stage = c.env ? Stage.echo : Stage.off }
      const sustain = () => { if (s) { c.stage = Stage.sustain; c.env = c.hold; c.count = 7 } else echo() }
      const decay = () => { c.stage = Stage.decay; c.count = d; if (d) c.env = c.goal; else sustain() }
      const step = () => {
        if (c.count === 0) {
          goals()
          if (c.stage === Stage.release) { if (--c.env <= 0) echo(); else c.count = r }
          else if (c.stage === Stage.sustain) { c.env = c.hold; c.count = 7 }
          else if (c.stage === Stage.decay) { if (--c.env <= c.hold) sustain(); else c.count = d }
          else if (c.stage === Stage.attack) { if (++c.env >= c.goal) decay(); else c.count = a }
        }
        if (c.stage !== Stage.off && c.stage !== Stage.echo) c.count--
      }
      if (c.starting) {
        c.starting = false
        if (c.stopping) { c.stage = Stage.off; continue }
        goals(); c.stage = Stage.attack; c.lfsr = 0x7fff; c.count = a; c.env = 0
        if (a) c.count--; else { decay(); if (c.on && (c.stage as Stage) !== Stage.echo) c.count-- }
      } else if (c.stage === Stage.echo) { if (--c.echoLen <= 0) c.stage = Stage.off; continue }
      else if (c.stopping && c.stage !== Stage.release) { c.stage = Stage.release; c.count = r; if (r) c.count--; else echo() }
      else step()
      if (twice && c.on && (c.stage as Stage) !== Stage.echo) step()
      if (c.voice.k === 'sq1' && c.voice.sweep) this.sweep(c, c.voice.sweep)
    }
  }
  /** Slides the pitch: how often (128ths of a second), which way, and how far. */
  private sweep(c: Channel, s: number) {
    const every = (s >> 4) & 7, by = s & 7
    if (!every || !by) return
    for (c.swept += 128 / FPS; c.swept >= every; c.swept -= every) {
      const d = c.reg >> by
      c.reg = s & 8 ? c.reg - d : c.reg + d
      if (c.reg > 2047) { c.stage = Stage.off; return }
      c.hz = 131072 / (2048 - c.reg)
    }
  }

  /* ------------------------------------------------------------- mixing */

  private mix(l: Float32Array, r: Float32Array, o: number, n: number) {
    for (const c of this.pcm) if (c.stage !== Stage.off && c.voice.k === 'pcm') this.recording(c, c.voice, l, r, o, n)
    if (this.song.reverb) {
      // The echo is heard on both sides, and echoes again itself.
      const e = this.echo, len = e.length, g = this.song.reverb / 512
      for (let i = o; i < o + n; i++) {
        const at = this.echoAt, w = (e[at] + e[(at + len - this.near) % len]) * g
        l[i] += w; r[i] += w
        e[at] = l[i] + r[i]
        this.echoAt = at + 1 === len ? 0 : at + 1
      }
    }
    for (const c of Object.values(this.chip)) if (c.stage !== Stage.off) this.maker(c, l, r, o, n)
  }
  private recording(c: Channel, v: Voice & { k: 'pcm' }, l: Float32Array, r: Float32Array, o: number, n: number) {
    const d = this.samples[v.s], step = c.hz / this.rate, loop = this.song.samples[v.s]?.loop
    if (!d?.length) { c.stage = Stage.off; return }
    const end = d.length, L = c.outL / 128, R = c.outR / 128
    let p = c.pos
    for (let i = o; i < o + n; i++) {
      if (p >= end) { if (loop === undefined || loop >= end) { c.stage = Stage.off; break } p = loop + ((p - loop) % (end - loop)) }
      const j = p | 0, q = j + 1 < end ? j + 1 : (loop ?? j)
      const at = v.back ? end - 1 - j : j, x = v.fix ? d[at] : d[at] + (d[v.back ? Math.max(0, at - 1) : q] - d[at]) * (p - j)
      l[i] += x * L; r[i] += x * R
      p += step
    }
    c.pos = p
  }
  /** Averages the wave across each step, so high notes stay clean. */
  private maker(c: Channel, l: Float32Array, r: Float32Array, o: number, n: number) {
    const v = c.voice, step = c.hz / this.rate, g = v.k === 'wave' ? WAVE_VOL[c.env & 15] * CHIP : ((c.env & 15) / 15) * CHIP
    let p = c.pos
    const put = (i: number, x: number) => { l[i] += x * g * c.outL; r[i] += x * g * c.outR }
    if (v.k === 'noise') {
      const next = () => { const b = (c.lfsr ^ (c.lfsr >> 1)) & 1; c.lfsr = (c.lfsr >> 1) | (b << 14); if (v.short) c.lfsr = (c.lfsr & ~64) | (b << 6) }
      // The hardware listens 65,536 times a second, so faster noise is picked from, not smoothed.
      const looks = Math.max(1, Math.round(65536 / this.rate)), by = step / looks
      for (let i = o; i < o + n; i++) {
        let sum = 0
        for (let k = 0; k < looks; k++) { sum += c.lfsr & 1 ? -1 : 1; for (p += by; p >= 1; p--) next() }
        put(i, sum / looks)
      }
    } else if (v.k === 'wave') {
      const w = v.w
      for (let i = o; i < o + n; i++) {
        let left = step * 32, at = p * 32, sum = 0
        const all = left
        while (left > 1e-9) { const use = Math.min(left, Math.floor(at) + 1 - at); sum += (w[Math.floor(at) & 31] / 7.5 - 1) * use; at += use; left -= use }
        put(i, sum / all)
        p += step; p -= Math.floor(p)
      }
    } else if (v.k !== 'pcm') {
      const on = [0.125, 0.25, 0.5, 0.75][v.duty & 3], area = (x: number) => Math.floor(x) * on + Math.min(on, x - Math.floor(x))
      for (let i = o; i < o + n; i++) { put(i, ((area(p + step) - area(p)) / step) * 2 - 1); p += step; p -= Math.floor(p) }
    }
    c.pos = p
  }
}
