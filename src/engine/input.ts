/** Keyboard and gamepad, reduced to the eight buttons a game needs. */
import type { Dir } from './project'
export type Button = Dir | 'a' | 'b' | 'start' | 'run'

export const KEYS: Record<string, Button> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  KeyZ: 'a', Space: 'a', KeyJ: 'a', Enter: 'a', NumpadEnter: 'a',
  KeyX: 'b', Backspace: 'b', KeyK: 'b',
  Escape: 'start', KeyM: 'start', KeyC: 'start', ShiftLeft: 'run', ShiftRight: 'run',
}
const PAD: Record<number, Button> = { 0: 'a', 1: 'b', 2: 'run', 3: 'start', 9: 'start', 12: 'up', 13: 'down', 14: 'left', 15: 'right' }

export class Input {
  private keys = new Set<Button>()
  private pad = new Set<Button>()
  private queued = new Set<Button>()
  /** Buttons that went down since the last tick. */
  pressed = new Set<Button>()
  private order: Dir[] = []
  private repeat = 0
  /** While set, key presses go here as typed text instead. */
  onType: ((e: KeyboardEvent) => void) | null = null

  /** Keys the player chose; they win over the usual ones. */
  private own = new Map<string, Button>()
  setKeys(keys: Partial<Record<Button, string>> = {}) { this.own = new Map(Object.entries(keys).map(([b, code]) => [code as string, b as Button])); this.clear() }
  /** Next key pressed, whatever it is for. */
  grab: ((code: string) => void) | null = null
  constructor(private target: HTMLElement | Window) {
    target.addEventListener('keydown', this.down as EventListener)
    target.addEventListener('keyup', this.up as EventListener)
    window.addEventListener('blur', this.clear)
  }
  dispose() {
    this.target.removeEventListener('keydown', this.down as EventListener)
    this.target.removeEventListener('keyup', this.up as EventListener)
    window.removeEventListener('blur', this.clear)
  }
  private clear = () => { this.keys.clear(); this.order = [] }
  private down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (this.grab) { e.preventDefault(); const f = this.grab; this.grab = null; f(e.code); return }
    if (this.onType) { this.onType(e); e.preventDefault(); return }
    const b = this.own.get(e.code) ?? KEYS[e.code]
    if (!b) return
    e.preventDefault()
    if (!e.repeat) this.press(b, this.keys)
  }
  private up = (e: KeyboardEvent) => { const b = this.own.get(e.code) ?? KEYS[e.code]; if (b) this.release(b, this.keys) }

  private press(b: Button, set: Set<Button>) {
    if (set.has(b)) return
    set.add(b)
    this.queued.add(b)
    if (isDir(b)) this.order = [b, ...this.order.filter((d) => d !== b)]
  }
  private release(b: Button, set: Set<Button>) {
    set.delete(b)
    if (isDir(b) && !this.held(b)) this.order = this.order.filter((d) => d !== b)
  }
  held(b: Button) { return this.keys.has(b) || this.pad.has(b) }
  /** The most recently pressed direction still held. */
  get dir(): Dir | null { return this.order[0] ?? null }
  hit(b: Button) { return this.pressed.has(b) }

  tick() {
    const pad = typeof navigator !== 'undefined' && document.hasFocus() ? navigator.getGamepads?.().find(Boolean) : null
    if (pad) {
      const on = new Set<Button>()
      pad.buttons.forEach((b, i) => b.pressed && PAD[i] && on.add(PAD[i]))
      const [x, y] = pad.axes
      if (x < -0.5) on.add('left'); if (x > 0.5) on.add('right'); if (y < -0.5) on.add('up'); if (y > 0.5) on.add('down')
      for (const b of on) this.press(b, this.pad)
      for (const b of [...this.pad]) if (!on.has(b)) this.release(b, this.pad)
    }
    this.pressed = this.queued
    this.queued = new Set()
    // Menus scroll when a direction is held.
    if (this.dir) { if (++this.repeat > 22 && this.repeat % 6 === 0) this.pressed.add(this.dir) } else this.repeat = 0
  }
  /** Forgets presses so one tap can't answer two prompts. */
  swallow() { this.pressed.clear() }
}
const isDir = (b: Button): b is Dir => b === 'up' || b === 'down' || b === 'left' || b === 'right'
