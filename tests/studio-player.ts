/** Plays a project without a screen: presses buttons, runs frames, reads the game's state. */
import { Game } from '../src/engine/game'
import type { Door } from '../src/engine/link'
import type { Block, Project } from '../src/engine/project'
import type { GameState } from '../src/engine/state'

const nothing: any = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : nothing), set: () => true, apply: () => nothing })
class Canvas { constructor(public width = 1, public height = 1) {} getContext() { return nothing } }

export class Player {
  readonly game: Game
  said: string[] = []
  saved: GameState | null = null
  private raf: ((t: number) => void) | null = null
  private listeners = new Map<string, ((e: any) => void)[]>()
  private now = 0
  error: unknown = null
  /** The whole save file, once written. */
  file: any = null

  constructor(p: Project, o: { fromTitle?: boolean; at?: { map: string; x: number; y: number }; random?: () => number; state?: (s: GameState) => void; save?: GameState; testing?: { ghost: boolean; calm: boolean }; door?: Door } = {}) {
    const g = globalThis as any
    g.window = { addEventListener: (t: string, f: any) => this.listeners.set(t, [...(this.listeners.get(t) ?? []), f]), removeEventListener() {} }
    g.document = { createElement: () => new Canvas(), hasFocus: () => false }
    g.OffscreenCanvas = Canvas
    g.createImageBitmap = async () => ({ width: 64, height: 64 })
    g.requestAnimationFrame = (f: any) => { this.raf = f; return 1 }
    g.cancelAnimationFrame = () => { this.raf = null }
    this.saved = o.save ?? null
    this.game = new Game(p, new Map(), new Canvas(240, 160) as any, {
      from: o.fromTitle ? undefined : (o.at ?? { map: p.start.map, x: p.start.x, y: p.start.y }), random: o.random ?? (() => 0.5), testing: o.testing, door: o.door,
      save: { read: async () => this.file ?? this.saved, write: async (f) => { this.file = f; this.saved = f.slots[f.last] } }, onError: (e) => { this.error = e },
    })
    const say = this.game.ui.say.bind(this.game.ui)
    this.game.ui.say = async (text: string, x?: any) => { this.said.push(this.game.fill(text)); return say(text, x) }
    this.setup = o.state
    this.now = performance.now()
    this.game.start()
  }
  private setup?: (s: GameState) => void

  /** Runs this many ticks of the game. */
  async run(ticks = 1) {
    for (let i = 0; i < ticks; i++) {
      this.now += 1000 / 60 + 0.01
      // Several can play at once.
      ;(globalThis as any).requestAnimationFrame = (f: any) => { this.raf = f; return 1 }
      const f = this.raf
      this.raf = null
      f?.(this.now)
      // Lets every promise waiting on the tick settle.
      await new Promise<void>((r) => setImmediate(r))
      if (this.setup && this.game.world) { this.setup(this.game.s); this.setup = undefined }
      if (this.error) throw this.error
    }
  }
  private key(type: string, code: string, key = code) { for (const f of this.listeners.get(type) ?? []) f({ code, key, preventDefault() {}, repeat: false }) }
  async press(code: string, after = 3) { this.key('keydown', code); await this.run(1); this.key('keyup', code); await this.run(after) }
  async type(word: string) { for (const ch of word) this.key('keydown', ch, ch); this.key('keydown', 'Enter', 'Enter'); await this.run(3) }
  async clear(n = 12) { for (let i = 0; i < n; i++) this.key('keydown', 'Backspace', 'Backspace'); await this.run(1) }
  /** Presses A until something is true. */
  async until(ok: () => boolean, most = 3000, code: string | null = 'KeyZ') {
    for (let i = 0; i < most; i++) { if (ok()) return; if (code && i % 6 === 0) await this.press(code, 0); else await this.run(1) }
    throw new Error(`Still waiting. Said: ${this.said.slice(-5).join(' / ')}`)
  }
  async walk(dir: 'Up' | 'Down' | 'Left' | 'Right', ticks = 24) { this.key('keydown', `Arrow${dir}`); await this.run(ticks); this.key('keyup', `Arrow${dir}`); await this.run(18) }
  /** Starts a script and lets the test drive it. */
  async script(blocks: Block[]) { await this.run(20); const t = { done: false }; this.game.next = () => this.game.run(blocks, null).then(() => { t.done = true }); await this.run(3); return t }
  /** Runs a script to its end, always pressing A. */
  async play(blocks: Block[], most = 6000) { const t = await this.script(blocks); await this.until(() => t.done, most) }
  stop() { this.game.stop() }
}
