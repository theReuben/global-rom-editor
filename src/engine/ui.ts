/** Windows, menus and text boxes. Everything here is drawn at game size. */
import type { Item, Species, Look } from './project'
import { applyItem } from './battle/session'
import { FIELD_MOVES, type FieldMove } from './project'
import { evolutionFor } from './evolution'
import { maxPp, monName, monStats, setLevel, type Mon } from './battle/mon'
import { expForLevel, expProgress, MAX_LEVEL } from './battle/formulas'
import { drawText, LINE, textWidth, wrapText, inkUp } from './font'
import type { Game } from './game'
import { frameOf, spriteFrame } from './images'
import { storage } from './screens'
import { addItem } from './state'

type Ctx = CanvasRenderingContext2D
export let INK = '#403c50', SOFT = '#7c7890'
/** Headings; lighter on dark boxes. */
export let BLUE = '#3868b8'
/** Nine squares: corners, edges and middle. */
let BOX: ImageBitmap | null = null
let PAPER = '#fcfcff', FRAME = '#5c7cb8', STYLE: Look['style']
/** What each time's boxes look like until someone picks their own colours. */
export const DRESS: Record<'gen3' | 'gen4' | 'gen5', Required<Pick<Look, 'paper' | 'frame' | 'ink'>>> = {
  gen3: { paper: '#fcfcff', frame: '#5c7cb8', ink: '#403c50' }, gen4: { paper: '#ffffff', frame: '#4898a8', ink: '#484850' }, gen5: { paper: '#2c3038', frame: '#98a0b0', ink: '#f8f8fc' },
}
const mix = (a: string, b: string, k: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')
/** Colours for boxes and writing, from the game's own look. */
export function dress(look: Look = {}, box: ImageBitmap | null = null) {
  BOX = box && box.width >= 3 && box.height >= 3 ? box : null
  STYLE = look.style
  const base = DRESS[look.style ?? 'gen3'], own = look.ink || look.paper || look.style === 'gen5'
  PAPER = look.paper ?? base.paper; FRAME = look.frame ?? base.frame; INK = look.ink ?? base.ink
  const light = [1, 3, 5].reduce((n, i, k) => n + parseInt(PAPER.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0)
  BLUE = light < 110 ? '#8cc0ff' : '#3868b8'
  SOFT = own ? mix(INK, PAPER, 0.35) : '#7c7890'
  inkUp(INK, own ? mix(PAPER, INK, 0.22) : '#d0ccd8')
}

export const TYPE_COLORS: Record<string, string> = {
  Normal: '#9c9a84', Fire: '#ec7c34', Water: '#5c8cf0', Grass: '#5cb850', Electric: '#e4b820', Ice: '#64c4c4', Fighting: '#c03c30', Poison: '#a048a4',
  Ground: '#d0a850', Flying: '#9484e8', Psychic: '#f05888', Bug: '#98a820', Rock: '#a89038', Ghost: '#6c5890', Dragon: '#6c3cf0', Dark: '#6c5848', Steel: '#9c9cb8', Fairy: '#e088a8',
}
const STATUS: Record<string, [string, string]> = { psn: ['PSN', '#a048a4'], tox: ['PSN', '#a048a4'], par: ['PAR', '#d8a820'], slp: ['SLP', '#808098'], brn: ['BRN', '#e06838'], frz: ['FRZ', '#58b0c8'] }

export function panel(c: Ctx, x: number, y: number, w: number, h: number, tone?: string) {
  if (BOX && !tone && nine(c, BOX, x - 3, y - 3, w + 6, h + 6)) return
  tone ??= FRAME
  if (STYLE === 'gen4') {
    round(c, x, y, w, h, 6, '#384048'); round(c, x + 1, y + 1, w - 2, h - 2, 5, tone); round(c, x + 2, y + 2, w - 4, h - 4, 4, mix(tone, '#ffffff', 0.55)); round(c, x + 3, y + 3, w - 6, h - 6, 3, PAPER)
    return
  }
  if (STYLE === 'gen5') {
    c.save(); c.globalAlpha *= 0.9; round(c, x, y, w, h, 3, PAPER); c.restore()
    c.fillStyle = tone; c.fillRect(x + 3, y, w - 6, 1); c.fillRect(x + 3, y + h - 1, w - 6, 1)
    return
  }
  c.fillStyle = '#383450'; c.fillRect(x + 2, y, w - 4, h); c.fillRect(x, y + 2, w, h - 4); c.fillRect(x + 1, y + 1, w - 2, h - 2)
  c.fillStyle = tone; c.fillRect(x + 2, y + 1, w - 4, h - 2); c.fillRect(x + 1, y + 2, w - 2, h - 4)
  c.fillStyle = PAPER; c.fillRect(x + 4, y + 3, w - 8, h - 6); c.fillRect(x + 3, y + 4, w - 6, h - 8)
}
/** A box with round corners, row by row so its edges stay crisp. */
function round(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  c.fillStyle = fill
  r = Math.max(0, Math.min(r, Math.floor(w / 2), Math.floor(h / 2)))
  c.fillRect(x, y + r, w, h - r * 2)
  for (let i = 0; i < r; i++) { const d = r - Math.round(Math.sqrt(r * r - (r - i - 0.5) ** 2)); c.fillRect(x + d, y + i, w - d * 2, 1); c.fillRect(x + d, y + h - 1 - i, w - d * 2, 1) }
}
/** The soft shadow things cast on the ground in later games. */
export function shade(c: Ctx, x: number, y: number, rx: number, ry: number) {
  c.fillStyle = 'rgba(16,24,40,.26)'
  for (let j = -ry; j <= ry; j++) { const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (j / (ry + 0.5)) ** 2))); if (half) c.fillRect(Math.round(x) - half, Math.round(y) + j, half * 2, 1) }
}
/** Draws a frame round a space, repeating its edges. */
export function nine(c: Ctx, img: ImageBitmap, x: number, y: number, w: number, h: number): boolean {
  const a = Math.floor(img.width / 3), b = Math.floor(img.height / 3)
  if (w < a * 2 + 2 || h < b * 2 + 2) return false
  c.drawImage(img, a, b, a, b, x + a, y + b, w - a * 2, h - b * 2)
  for (let i = a; i < w - a; i += a) { const n = Math.min(a, w - a - i); c.drawImage(img, a, 0, n, b, x + i, y, n, b); c.drawImage(img, a, b * 2, n, b, x + i, y + h - b, n, b) }
  for (let i = b; i < h - b; i += b) { const n = Math.min(b, h - b - i); c.drawImage(img, 0, b, a, n, x, y + i, a, n); c.drawImage(img, a * 2, b, a, n, x + w - a, y + i, a, n) }
  c.drawImage(img, 0, 0, a, b, x, y, a, b); c.drawImage(img, a * 2, 0, a, b, x + w - a, y, a, b)
  c.drawImage(img, 0, b * 2, a, b, x, y + h - b, a, b); c.drawImage(img, a * 2, b * 2, a, b, x + w - a, y + h - b, a, b)
  return true
}
export function badge(c: Ctx, text: string, color: string, x: number, y: number, w = 34) {
  c.fillStyle = color; c.fillRect(x + 1, y, w - 2, 11); c.fillRect(x, y + 1, w, 9)
  drawText(c, text, x + w / 2, y + 2, { color: '#fff', shadow: 'rgba(0,0,0,.35)', align: 'center' })
}
/** A speckled egg, centred on a point. */
function egg(c: Ctx, x: number, y: number) {
  for (let j = -10; j <= 10; j++) {
    const half = Math.round((j < 2 ? 8 : 8.4) * Math.sqrt(Math.max(0, 1 - ((j - 2) / (j < 2 ? 12 : 9)) ** 2)))
    if (!half) continue
    c.fillStyle = '#6c6058'; c.fillRect(x - half - 1, y + j, half * 2 + 2, 1)
    c.fillStyle = j > 5 ? '#e0d4b8' : '#f8f0dc'; c.fillRect(x - half, y + j, half * 2, 1)
  }
  c.fillStyle = '#78b868'
  for (const [dx, dy] of [[-4, -3], [2, -5], [3, 2], [-5, 4], [-1, 6]]) c.fillRect(x + dx, y + dy, 3, 2)
}
export function statusBadge(c: Ctx, status: string, x: number, y: number) {
  const s = STATUS[status]
  if (s) badge(c, s[0], s[1], x, y, 22)
}
export function hpBar(c: Ctx, x: number, y: number, w: number, part: number) {
  c.fillStyle = '#484860'; c.fillRect(x - 1, y - 1, w + 2, 5)
  c.fillStyle = '#d8d8e0'; c.fillRect(x, y, w, 3)
  const px = part > 0 ? Math.max(1, Math.round(w * Math.min(1, part))) : 0
  const [a, b] = part > 0.5 ? ['#58d080', '#38a860'] : part > 0.2 ? ['#f8d048', '#d8a020'] : ['#f86050', '#c83838']
  c.fillStyle = a; c.fillRect(x, y, px, 2); c.fillStyle = b; c.fillRect(x, y + 2, px, 1)
}
function arrow(c: Ctx, x: number, y: number) {
  c.fillStyle = INK
  for (let i = 0; i < 4; i++) c.fillRect(x + i, y + i, 1, 7 - i * 2)
}

export interface ChooseOptions { /** Sits just above this line. */ above?: number; x?: number; y?: number; w?: number; rows?: number; cancel?: boolean; initial?: number; onMove?: (i: number) => void; right?: string[]; disabled?: boolean[] }

const FIELD_HINT: Record<FieldMove, string> = {
  surf: 'Stand facing the water to use this.',
  waterfall: 'Surf up to a waterfall to use this.',
  cut: 'Stand facing something you could cut down to use this.',
  rocksmash: 'Stand facing something you could break to use this.',
  dive: 'Surf over deep water and press the button to go under.',
  strength: 'With this you can push heavy things out of the way.',
  fly: '', flash: '', dig: '', teleport: '', sweetscent: '',
}

export class UI {
  constructor(private g: Game) {}
  private get c() { return this.g.c }
  private get W() { return this.g.W }
  private get H() { return this.g.H }

  /** Text box; resolves when the player has read it. */
  async say(raw: string, o: { name?: string; hold?: boolean; auto?: number } = {}) {
    const g = this.g
    const text = g.fill(raw)
    const lines = wrapText(text, this.W - 34)
    const top = this.H - 46
    let page = 0, shown = 0
    const draw = () => {
      panel(this.c, 4, top, this.W - 8, 42)
      if (o.name) { const n = g.fill(o.name), w = textWidth(n) + 14; panel(this.c, 10, top - 13, w, 17); drawText(this.c, n, 17, top - 8, { color: BLUE }) }
      let left = shown
      lines.slice(page, page + 2).forEach((l, i) => {
        const part = [...l].slice(0, Math.max(0, left)).join('')
        left -= l.length
        drawText(this.c, part, 16, top + 10 + i * LINE)
      })
      if (shown >= total() && !o.auto && Math.floor(g.ticks / 16) % 2) { this.c.fillStyle = '#e06058'; for (let i = 0; i < 4; i++) this.c.fillRect(this.W - 21 + i, top + 30 + i, 8 - i * 2, 1) }
    }
    const total = () => lines.slice(page, page + 2).reduce((a, l) => a + l.length, 0)
    const close = g.overlay(draw)
    try {
      for (;;) {
        shown = 0
        while (shown < total()) {
          await g.frame()
          shown += [0.5, 1, 3][g.s.options.textSpeed - 1]
          if (g.input.held('b') || g.input.held('a')) shown += 1.5
          if (Math.floor(g.ticks) % 4 === 0) g.sound.play('text')
        }
        if (o.auto) await g.wait(o.auto)
        else if (!(o.hold && page + 2 >= lines.length)) {
          do await g.frame()
          while (!g.input.hit('a') && !g.input.hit('b'))
          g.input.swallow()
          g.sound.play('move')
        }
        page += 2
        if (page >= lines.length) break
      }
    } finally { if (!o.hold) close() }
    if (o.hold) { page -= 2; shown = 9999; this.held = close }
  }
  private held: (() => void) | null = null
  drop() { this.held?.(); this.held = null }

  async ask(text: string): Promise<boolean> {
    await this.say(text, { hold: true })
    const i = await this.choose(['Yes', 'No'], { x: this.W - 58, y: this.H - 88, w: 50, cancel: true })
    this.drop()
    return i === 0
  }

  /** Vertical menu. Resolves to the picked row, or -1 when cancelled. */
  async choose(items: string[], o: ChooseOptions = {}): Promise<number> {
    const g = this.g
    const rows = Math.min(o.rows ?? 8, items.length)
    const w = o.w ?? Math.max(...items.map(textWidth), 30) + 28
    const h = rows * LINE + 14
    const x = o.x ?? this.W - w - 4, y = o.above !== undefined ? Math.max(2, o.above - h) : (o.y ?? 4)
    let i = Math.max(0, Math.min(items.length - 1, o.initial ?? 0))
    let top = Math.max(0, Math.min(i - rows + 1, items.length - rows))
    o.onMove?.(i)
    const close = g.overlay(() => {
      panel(this.c, x, y, w, h)
      for (let r = 0; r < rows; r++) {
        const k = top + r
        const yy = y + 9 + r * LINE
        const color = o.disabled?.[k] ? '#b0acc0' : INK
        drawText(this.c, items[k], x + 17, yy, { color })
        if (o.right) drawText(this.c, o.right[k] ?? '', x + w - 10, yy, { align: 'right', color: SOFT })
        if (k === i) arrow(this.c, x + 9, yy)
      }
      if (top > 0) drawText(this.c, '▲', x + w / 2, y + 1, { align: 'center', color: '#e06058', shadow: null })
      if (top + rows < items.length) drawText(this.c, '▼', x + w / 2, y + h - 8, { align: 'center', color: '#e06058', shadow: null })
    })
    try {
      for (;;) {
        await g.frame()
        const d = g.input.hit('down') ? 1 : g.input.hit('up') ? -1 : g.input.hit('right') ? rows : g.input.hit('left') ? -rows : 0
        if (d) {
          const n = Math.abs(d) === 1 ? (i + d + items.length) % items.length : Math.max(0, Math.min(items.length - 1, i + d))
          if (n !== i) { i = n; g.sound.play('move'); o.onMove?.(i) }
          top = Math.max(Math.min(top, i), i - rows + 1)
        }
        if (g.input.hit('a')) { g.input.swallow(); g.sound.play('select'); return i }
        if (o.cancel !== false && (g.input.hit('b') || g.input.hit('start'))) { g.input.swallow(); g.sound.play('cancel'); return -1 }
      }
    } finally { close() }
  }

  /** A picture held up in the middle of the screen. */
  showcase(path: string) {
    const img = this.g.images.get(path)
    if (!img) return
    const f = frameOf(img), size = Math.max(f.w, f.h) <= 32 ? 2 : 1, w = f.w * size, h = f.h * size
    const x = Math.round((this.W - w) / 2), y = Math.round((this.H - 50 - h) / 2)
    panel(this.c, x - 8, y - 8, w + 16, h + 16)
    this.c.drawImage(img, 0, 0, f.w, f.h, x, y, w, h)
  }

  /** Who will you be? Resolves to an index. */
  async pickLook(ids: string[]): Promise<number> {
    const g = this.g
    let i = 0
    const close = g.overlay(() => {
      this.screen('#6890c8')
      drawText(this.c, 'What do you look like?', this.W / 2, 24, { align: 'center', color: '#fff', shadow: '#3c6498' })
      const step = Math.min(64, (this.W - 20) / ids.length), left = this.W / 2 - (step * ids.length) / 2
      ids.forEach((id, k) => {
        const s = g.p.characters[id], img = g.images.get(s.image), cx = Math.round(left + step * (k + 0.5)), y = Math.round(this.H / 2)
        panel(this.c, cx - 22, y - 30, 44, 60, k === i ? '#f07058' : '#5c9cb8')
        const f = spriteFrame(s, 'down', k === i ? ([0, 1, 0, 2] as const)[Math.floor(g.ticks / 10) % 4] : 0)
        if (img) this.c.drawImage(img, f.sx, f.sy, s.frameW, s.frameH, Math.round(cx - s.frameW / 2), y + 20 - s.frameH, s.frameW, s.frameH)
      })
    })
    try {
      for (;;) {
        await g.frame()
        const d = g.input.hit('right') ? 1 : g.input.hit('left') ? -1 : 0
        if (d) { i = (i + d + ids.length) % ids.length; g.sound.play('move') }
        if (g.input.hit('a')) { g.input.swallow(); g.sound.play('select'); return i }
      }
    } finally { close() }
  }

  async amount(max: number, price: number, show = (n: number) => `$${n}`): Promise<number> {
    const g = this.g
    let n = 1
    const close = g.overlay(() => {
      panel(this.c, this.W - 104, this.H - 82, 98, 34)
      drawText(this.c, `×${n}`, this.W - 92, this.H - 70)
      drawText(this.c, show(n * price), this.W - 16, this.H - 70, { align: 'right' })
    })
    try {
      for (;;) {
        await g.frame()
        const d = g.input.hit('up') ? 1 : g.input.hit('down') ? -1 : g.input.hit('right') ? 10 : g.input.hit('left') ? -10 : 0
        if (d) { n = d === 1 && n === max ? 1 : d === -1 && n === 1 ? max : Math.max(1, Math.min(max, n + d)); g.sound.play('move') }
        if (g.input.hit('a')) { g.input.swallow(); g.sound.play('select'); return n }
        if (g.input.hit('b')) { g.input.swallow(); g.sound.play('cancel'); return 0 }
      }
    } finally { close() }
  }

  /** Typed on a keyboard, or picked letter by letter with a controller. */
  async typeName(prompt: string, initial: string, max = 12): Promise<string> {
    const g = this.g, cols = 13, wide = max > 12 ? 224 : 160
    let text = initial, done = false, letters = false, caps = true, at = 0
    const keys = () => [...(caps ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : 'abcdefghijklmnopqrstuvwxyz'), ...'0123456789.-\'']
    const last = ['abc', 'Space', 'Back', 'Done'], total = 39 + last.length
    const add = (c: string) => { if ([...text].length < max) text += c }
    g.input.onType = (e) => {
      if (e.key === 'Enter') done = true
      else if (e.key === 'Backspace') text = [...text].slice(0, -1).join('')
      else if (e.key.length === 1) add(e.key)
    }
    const close = g.overlay(() => {
      this.screen('#6890c8')
      const mid = letters ? 38 : this.H / 2
      panel(this.c, (this.W - wide) / 2, mid - 34, wide, letters ? 52 : 68)
      drawText(this.c, g.fill(prompt), this.W / 2, mid - 22, { align: 'center', color: BLUE })
      const w = textWidth(text)
      drawText(this.c, text, this.W / 2, mid - 3, { align: 'center' })
      if (Math.floor(g.ticks / 20) % 2) { this.c.fillStyle = '#e06058'; this.c.fillRect(Math.round(this.W / 2 + w / 2) + 2, mid - 4, 1, 9) }
      this.c.fillStyle = '#c8c4d8'; this.c.fillRect((this.W - wide) / 2 + 30, mid + 9, wide - 60, 1)
      if (!letters) return drawText(this.c, 'Type, then press Enter', this.W / 2, mid + 17, { align: 'center', color: SOFT })
      const left = this.W / 2 - 110, top = 64
      panel(this.c, left - 4, top - 4, 228, 90)
      const put = (k: number, t: string, x: number, y: number, wide: number) => { if (k === at) { this.c.fillStyle = '#f8c858'; this.c.fillRect(x - wide / 2, y - 4, wide, 15) } drawText(this.c, t, x, y, { align: 'center', ...(k === at ? { color: '#403c50', shadow: null } : {}) }) }
      keys().forEach((c, k) => put(k, c, left + 11 + (k % cols) * 16.5, top + 8 + Math.floor(k / cols) * 19, 15))
      last.forEach((t, k) => put(39 + k, k === 0 && !caps ? 'ABC' : t, left + 28 + k * 55, top + 69, 50))
    })
    try {
      while (!done) {
        await g.frame()
        const { input } = g, dx = input.hit('right') ? 1 : input.hit('left') ? -1 : 0, dy = input.hit('down') ? 1 : input.hit('up') ? -1 : 0
        // The keyboard is busy typing, so these can only come from a controller.
        if (!letters) { if (dx || dy || input.hit('a')) letters = true; else if (input.hit('start')) done = true; continue }
        if (dx || dy) {
          g.sound.play('move')
          if (at >= 39) at = dy < 0 ? 26 + Math.min(cols - 1, Math.round((at - 39) * 3.4 + 1)) : dy > 0 ? Math.round((at - 39) * 3.4 + 1) : 39 + (at - 39 + dx + last.length) % last.length
          else if (dx) at = at - (at % cols) + ((at % cols) + dx + cols) % cols
          else { const n = at + dy * cols; at = n < 0 || n >= 39 ? 39 + Math.min(3, Math.floor((at % cols) / 3.4)) : n }
          at = Math.max(0, Math.min(total - 1, at))
        }
        if (input.hit('b')) { text = [...text].slice(0, -1).join(''); g.sound.play('cancel') }
        if (input.hit('start')) done = true
        if (!input.hit('a')) continue
        g.sound.play('text')
        if (at < 39) add(keys()[at])
        else if (at === 39) caps = !caps
        else if (at === 40) add(' ')
        else if (at === 41) text = [...text].slice(0, -1).join('')
        else done = true
      }
    } finally { close(); g.input.onType = null; g.input.swallow() }
    g.sound.play('select')
    return text.trim() || initial
  }

  screen(color: string) {
    this.c.fillStyle = color; this.c.fillRect(0, 0, this.W, this.H)
    this.c.fillStyle = 'rgba(255,255,255,.08)'
    for (let y = 0; y < this.H; y += 16) for (let x = (y / 16) % 2 ? 0 : 16; x < this.W; x += 32) this.c.fillRect(x, y, 16, 16)
  }
  title(t: string, right = '') {
    this.c.fillStyle = '#383450'; this.c.fillRect(0, 0, this.W, 17)
    drawText(this.c, t, 8, 5, { color: '#fff', shadow: '#6c6890' })
    if (right) drawText(this.c, right, this.W - 8, 5, { color: '#fff', shadow: '#6c6890', align: 'right' })
  }

  /* -------------------------------------------------------------- party */

  /** Party list. `pick` returns the chosen index instead of opening a menu. */
  async party(pick?: { title: string; ok?: (m: Mon, i: number) => boolean; must?: boolean }): Promise<number> {
    const g = this.g, list = g.s.party
    let i = 0, moving = -1
    const half = Math.floor((this.W - 12) / 2)
    const close = g.overlay(() => {
      this.screen('#58a098')
      this.title(moving >= 0 ? 'Swap with which?' : (pick?.title ?? 'Pokémon'), pick?.must ? '' : 'X: Back')
      list.forEach((m, k) => {
        const x = 4 + (k % 2) * (half + 4), y = 21 + Math.floor(k / 2) * 44
        panel(this.c, x, y, half, 41, k === moving ? '#e8a848' : k === i ? '#f07058' : m.hp > 0 ? '#5c9cb8' : '#a0687c')
        if (k === i) { this.c.strokeStyle = '#f07058'; this.c.strokeRect(x + 3.5, y + 3.5, half - 7, 34) }
        this.icon(m, x + 4, y + 3 + (k === i && Math.floor(g.ticks / 12) % 2 ? -1 : 0))
        drawText(this.c, clip(monName(g.p, m), half - 44), x + 37, y + 7)
        const max = monStats(g.p, m).hp
        hpBar(this.c, x + 38, y + 20, half - 48, m.hp / max)
        drawText(this.c, `Lv${m.level}`, x + 37, y + 27, { color: SOFT })
        if (m.egg !== undefined) { this.c.fillStyle = PAPER; this.c.fillRect(x + 36, y + 17, half - 42, 20); drawText(this.c, m.egg > 1500 ? 'Not close yet' : m.egg > 600 ? 'It moves' : 'Nearly there!', x + 37, y + 24, { color: SOFT }) }
        else if (m.hp <= 0) badge(this.c, 'FNT', '#c84848', x + half - 30, y + 26, 22)
        else if (m.status) statusBadge(this.c, m.status, x + half - 30, y + 26)
        else drawText(this.c, `${m.hp}/${max}`, x + half - 8, y + 27, { align: 'right', color: SOFT })
      })
    })
    try {
      for (;;) {
        await g.frame()
        const d = g.input.hit('down') ? 2 : g.input.hit('up') ? -2 : g.input.hit('right') ? 1 : g.input.hit('left') ? -1 : 0
        if (d && list[i + d]) { i += d; g.sound.play('move') }
        if (g.input.hit('b')) {
          g.input.swallow()
          if (moving >= 0) { moving = -1; continue }
          if (!pick?.must) { g.sound.play('cancel'); return -1 }
        }
        if (!g.input.hit('a') || !list[i]) continue
        g.input.swallow(); g.sound.play('select')
        if (moving >= 0) { [list[moving], list[i]] = [list[i], list[moving]]; moving = -1; continue }
        if (pick) {
          if (!pick.ok || pick.ok(list[i], i)) return i
          await this.say(list[i].hp <= 0 && list[i].egg === undefined ? `${monName(g.p, list[i])} has no energy left to battle!` : `${monName(g.p, list[i])} can't be chosen.`)
          continue
        }
        const m = list[i]
        if (m.egg !== undefined) { const k = await this.choose(['Switch', 'Cancel'], { above: this.H - 2 }); if (k === 0) moving = i; continue }
        const out = FIELD_MOVES.filter((f) => !FIELD_HINT[f.id] && m.moves.some((x) => x.id === f.id || g.p.moves[x.id]?.basedOn === f.id))
        const acts = [...out.map((f) => f.name), 'Summary', 'Switch', m.item ? 'Take item' : 'Give item', 'Rename', 'Cancel']
        const act = await this.choose(acts, { above: this.H - 2, rows: 9 })
        if (act >= 0 && act < out.length) {
          const no = m.hp > 0 ? g.fieldMove(out[act].id, m) : `${monName(g.p, m)} is too tired.`
          if (!no) return -1
          await this.say(no)
        }
        if (acts[act] === 'Summary') await this.summary(list, i)
        if (acts[act] === 'Switch') moving = i
        if (acts[act] === 'Rename') await g.rename(m)
        if (acts[act] === 'Take item' || acts[act] === 'Give item') {
          if (m.item) { await this.say(`Took the ${g.p.items[m.item]?.name ?? 'item'} from ${monName(g.p, m)}.`); addItem(g.s, m.item, 1); m.item = '' }
          else {
            const id = await this.bag((it) => it.effect.kind === 'held' || it.effect.kind === 'mega' || it.effect.kind === 'heal' || it.effect.kind === 'evolve')
            if (id) { addItem(g.s, id, -1); m.item = id; await this.say(`${monName(g.p, m)} is now holding the ${g.p.items[id].name}.`) }
          }
        }
      }
    } finally { close() }
  }

  icon(m: Mon, x: number, y: number) {
    if (m.egg !== undefined) return egg(this.c, x + 16, y + 18)
    const s = this.g.p.species[m.species]
    const img = this.g.images.get(s.sprites.icon) ?? this.g.images.get(s.sprites.front)
    if (img) this.c.drawImage(img, 0, 0, img.width, Math.min(img.width, img.height), x, y, 32, 32)
  }

  async summary(list: Mon[], at: number) {
    const g = this.g
    let i = at, page = 0, row2 = -1, held = -1
    const close = g.overlay(() => {
      const m = list[i], s: Species = g.p.species[m.species]
      this.screen('#7888c8')
      this.title(['Pokémon info', 'Stats', 'Moves'][page], '◄ ► Page'.replace(/[◄►]/g, '').trim() + ` ${page + 1}/3`)
      panel(this.c, 4, 21, 84, this.H - 25)
      const art = g.images.get(m.shiny ? s.sprites.shinyFront || s.sprites.front : s.sprites.front)
      if (art) { const f = frameOf(art); this.c.drawImage(art, 0, 0, f.w, f.h, 46 - f.w / 2, 88 - g.images.baseline(m.shiny ? s.sprites.shinyFront || s.sprites.front : s.sprites.front), f.w, f.h) }
      drawText(this.c, clip(monName(g.p, m), 72), 46, 94, { align: 'center' })
      drawText(this.c, `Lv${m.level} ${m.gender === 'M' ? '♂' : m.gender === 'F' ? '♀' : ''}${m.shiny ? ' ★' : ''}`, 46, 108, { align: 'center', color: SOFT })
      if (g.p.rules.tera) drawText(this.c, `Tera: ${g.kind(m.tera || s.types[0])[0]}`, 46, 136, { align: 'center', color: SOFT })
      s.types.forEach((t, k) => badge(this.c, ...g.kind(t), 46 - (s.types.length > 1 ? 39 : 19) + k * 40, 121, 38))
      const x = 92, w = this.W - 96
      panel(this.c, x, 21, w, this.H - 25)
      const row = (k: number, a: string, b: string, color = INK) => { drawText(this.c, a, x + 10, 31 + k * 13, { color: SOFT }); drawText(this.c, b, x + w - 10, 31 + k * 13, { align: 'right', color }) }
      if (page === 0) {
        const nat = m.nature.charAt(0).toUpperCase() + m.nature.slice(1)
        row(0, 'Species', s.name); row(1, 'Nature', nat); row(2, 'Ability', g.gd.abilityName(m.ability)); row(3, 'Item', g.p.items[m.item]?.name ?? 'None')
        row(4, 'EXP.', String(m.exp)); row(5, 'Next level', m.level >= MAX_LEVEL ? '-' : String(expForLevel(s.growth, m.level + 1) - m.exp))
        this.c.fillStyle = '#d8d8e0'; this.c.fillRect(x + 10, 111, w - 20, 3); this.c.fillStyle = '#48a0e8'; this.c.fillRect(x + 10, 111, Math.round((w - 20) * expProgress(s.growth, m.exp)), 3)
        const met = m.met && g.p.maps[m.met.map]
        if (met) wrapText(`Met in ${met.name} at Lv${m.met!.level}`, w - 20).slice(0, 2).forEach((l, k) => drawText(this.c, l, x + 10, 122 + k * 12, { color: BLUE }))
      } else if (page === 1) {
        const st = monStats(g.p, m)
        row(0, 'HP', `${m.hp}/${st.hp}`)
        ;([['Attack', 'atk'], ['Defense', 'def'], ['Sp. Atk', 'spa'], ['Sp. Def', 'spd'], ['Speed', 'spe']] as const).forEach(([n, k], r) => row(r + 1, n, String(st[k])))
        if (m.ribbons?.length) drawText(this.c, clip(`★ ${m.ribbons.join(', ')}`, w - 20), x + 10, 107, { color: '#c08020' })
        const about = wrapText(`${g.gd.abilityName(m.ability)}: ${g.gd.abilityDesc(m.ability)}`, w - 20)
        about.slice(0, 3).forEach((l, k) => drawText(this.c, k === 2 && about.length > 3 ? clip(`${l} ${about[3]}`, w - 20) : l, x + 10, 114 + k * 12, { color: SOFT }))
      } else m.moves.forEach((mv, r) => {
        const d = g.gd.move(mv.id), y = 30 + r * 29
        badge(this.c, ...g.kind(d.type), x + 9, y, 38)
        drawText(this.c, d.name, x + 51, y + 2)
        drawText(this.c, `PP ${mv.pp}/${maxPp(g.gd.ppOf, mv)}`, x + w - 10, y + 15, { align: 'right', color: SOFT })
        drawText(this.c, d.category === 'Status' ? 'Status' : `Pow ${d.power || '-'}`, x + 51, y + 15, { color: SOFT })
        if (row2 === r) { this.c.strokeStyle = held === r ? '#e8a848' : '#f07058'; this.c.strokeRect(x + 6.5, y - 3.5, w - 13, 27) }
        if (held === r && row2 !== r) { this.c.strokeStyle = '#e8a848'; this.c.strokeRect(x + 6.5, y - 3.5, w - 13, 27) }
      })
      if (page === 2 && row2 >= 0) {
        const d = g.gd.move(m.moves[row2].id)
        panel(this.c, 4, 21, 84, this.H - 25)
        drawText(this.c, d.category, 46, 30, { align: 'center', color: BLUE })
        drawText(this.c, `Power ${d.power || '-'}`, 14, 44); drawText(this.c, `Acc. ${d.accuracy || '-'}`, 14, 56)
        wrapText(d.desc, 68).slice(0, 7).forEach((l, k) => drawText(this.c, l, 12, 71 + k * 11, { color: SOFT }))
      }
    })
    try {
      for (;;) {
        await g.frame()
        if (row2 >= 0) {
          const v = g.input.hit('down') ? 1 : g.input.hit('up') ? -1 : 0, moves = list[i].moves
          if (v) { row2 = (row2 + v + moves.length) % moves.length; g.sound.play('move') }
          if (g.input.hit('a')) { g.sound.play('select'); if (held < 0) held = row2; else { [moves[held], moves[row2]] = [moves[row2], moves[held]]; held = -1 } }
          if (g.input.hit('b')) { if (held >= 0) held = -1; else row2 = -1; g.sound.play('cancel') }
          g.input.swallow()
          continue
        }
        if (page === 2 && g.input.hit('a') && list[i].moves.length) { row2 = 0; g.input.swallow(); g.sound.play('select'); continue }
        const n = g.input.hit('right') || g.input.hit('a') ? 1 : g.input.hit('left') ? -1 : 0
        if (n) { page = (page + n + 3) % 3; g.sound.play('move') }
        const v = g.input.hit('down') ? 1 : g.input.hit('up') ? -1 : 0
        if (v && list[i + v]) { i += v; g.cry(list[i].species) }
        if (g.input.hit('b')) { g.input.swallow(); g.sound.play('cancel'); return }
      }
    } finally { close() }
  }

  /* ---------------------------------------------------------------- bag */

  /** Shows the bag; resolves to an item id, or '' when closed. */
  async bag(ok?: (i: Item) => boolean): Promise<string> {
    const g = this.g
    const pockets = [['items', 'Items'], ['balls', 'Catching'], ['key', 'Key items']] as const
    let pocket = 0
    let list: Item[] = [], cur = 0
    const refresh = () => { list = Object.keys(g.s.bag).map((id) => g.p.items[id]).filter((i) => i && (ok ? ok(i) : i.pocket === pockets[pocket][0])) }
    refresh()
    const rows = Math.floor((this.H - 72) / LINE)
    let top = 0
    const close = g.overlay(() => {
      this.screen('#c89060')
      this.title(ok ? 'Choose an item' : pockets[pocket][1], ok ? 'X: Back' : `${pocket + 1}/3`)
      panel(this.c, 4, 21, this.W - 8, this.H - 67)
      if (!list.length) drawText(this.c, 'Nothing here yet.', this.W / 2, 50, { align: 'center', color: SOFT })
      for (let r = 0; r < rows && list[top + r]; r++) {
        const it = list[top + r]
        drawText(this.c, it.name, 22, 30 + r * LINE)
        if (it.pocket !== 'key') drawText(this.c, `×${g.s.bag[it.id]}`, this.W - 16, 30 + r * LINE, { align: 'right', color: SOFT })
        if (top + r === cur) arrow(this.c, 13, 30 + r * LINE)
      }
      panel(this.c, 4, this.H - 44, this.W - 8, 40)
      const it = list[cur]
      if (it) {
        const img = g.images.get(it.icon)
        if (img) this.c.drawImage(img, 10, this.H - 36, 24, 24)
        wrapText(it.desc, this.W - 58).slice(0, 2).forEach((l, k) => drawText(this.c, l, 40, this.H - 34 + k * LINE))
      }
    })
    try {
      for (;;) {
        await g.frame()
        const v = g.input.hit('down') ? 1 : g.input.hit('up') ? -1 : 0
        if (v && list[cur + v]) { cur += v; g.sound.play('move') }
        const h = !ok && (g.input.hit('right') ? 1 : g.input.hit('left') ? -1 : 0)
        if (h) { pocket = (pocket + h + 3) % 3; cur = top = 0; refresh(); g.sound.play('move') }
        top = Math.max(Math.min(top, cur), cur - rows + 1)
        if (g.input.hit('b')) { g.input.swallow(); g.sound.play('cancel'); return '' }
        if (g.input.hit('a') && list[cur]) {
          g.input.swallow(); g.sound.play('select')
          const it = list[cur]
          if (ok) return it.id
          await this.useFromBag(it)
          if (g.next) return ''
          refresh()
          cur = Math.max(0, Math.min(cur, list.length - 1))
        }
      }
    } finally { close() }
  }

  private async useFromBag(it: Item) {
    const g = this.g
    const e = it.effect
    if (e.kind === 'tool') { const no = FIELD_HINT[e.move] || g.fieldMove(e.move, null, it.name); return no ? this.say(no) : undefined }
    if (['repel', 'escape', 'rod', 'bike', 'finder'].includes(e.kind)) {
      const no = g.fieldItem(it)
      return no ? this.say(no) : undefined
    }
    const usable = ['heal', 'cure', 'revive', 'evolve', 'teach', 'level', 'pp', 'ppUp', 'train', 'tera'].includes(e.kind)
    if (!usable) return e.kind === 'boost' || e.kind === 'flee' ? this.say('Use this in a battle.') : this.say(it.effect.kind === 'ball' ? 'Use this when you meet a wild Pokémon.' : it.effect.kind === 'held' ? 'Give this to a Pokémon to hold.' : "It can't be used right now.")
    if (!g.s.party.length) return this.say("You don't have any Pokémon yet.")
    const i = await this.party({ title: `Use ${it.name} on…` })
    if (i < 0) return
    const m = g.s.party[i], name = monName(g.p, m)
    if (m.egg !== undefined) return this.say("It won't have any effect.")
    const used = async (text: string) => { addItem(g.s, it.id, -1); g.sound.play('up'); await this.say(text) }
    if (e.kind === 'teach') {
      const mv = g.gd.move(e.move).name, able = g.p.species[m.species].teach
      if (m.moves.some((x) => x.id === e.move)) return this.say(`${name} already knows ${mv}.`)
      if (able && !able.includes(e.move)) return this.say(`${name} can't learn ${mv}.`)
      await g.learn(m, e.move)
      return
    }
    if (e.kind === 'level') {
      if (m.level >= MAX_LEVEL) return this.say("It won't have any effect.")
      const down = m.hp <= 0
      m.exp = expForLevel(g.p.species[m.species].growth, m.level + 1)
      setLevel(g.p, m, m.level + 1)
      if (down) m.hp = 1
      await used(`${name} grew to Lv. ${m.level}!`)
      for (const l of g.p.species[m.species].learnset) if (l.level === m.level && !m.moves.some((x) => x.id === l.move)) await g.learn(m, l.move)
      const evo = evolutionFor(g.p, m, g.around(), (id) => g.gd.move(id).type)
      if (evo) await g.evolve(m, evo, true)
      return
    }
    if (e.kind === 'train') {
      const add = Math.min(10, 252 - m.evs[e.stat], 510 - Object.values(m.evs).reduce((a, b) => a + b, 0))
      if (add <= 0) return this.say("It won't have any effect.")
      const before = monStats(g.p, m).hp
      m.evs[e.stat] += add
      if (m.hp > 0) m.hp += monStats(g.p, m).hp - before
      return used(`${name} got a little stronger!`)
    }
    if (e.kind === 'tera') {
      if ((m.tera || g.p.species[m.species].types[0]) === e.type) return this.say("It won't have any effect.")
      m.tera = e.type
      return used(`${name} can now Terastallize into the ${g.kind(e.type)[0]} type!`)
    }
    if (e.kind === 'pp' || e.kind === 'ppUp') {
      const good = (x: Mon['moves'][0]) => (e.kind === 'pp' ? x.pp < maxPp(g.gd.ppOf, x) : (x.ups ?? 0) < 3 && g.gd.ppOf(x.id) >= 5)
      let picked = m.moves
      if (e.kind === 'ppUp' || !e.all) {
        const k = await this.choose(m.moves.map((x) => g.gd.move(x.id).name), { y: 21, w: 120 })
        if (k < 0) return
        picked = [m.moves[k]]
      }
      if (!picked.some(good)) return this.say("It won't have any effect.")
      for (const x of picked) {
        if (e.kind === 'pp') { x.pp = Math.min(maxPp(g.gd.ppOf, x), x.pp + e.amount); continue }
        const was = maxPp(g.gd.ppOf, x)
        x.ups = Math.min(3, (x.ups ?? 0) + e.times)
        x.pp += maxPp(g.gd.ppOf, x) - was
      }
      return used(e.kind === 'pp' ? 'PP was restored!' : `${g.gd.move(picked[0].id).name}'s PP went up!`)
    }
    if (it.effect.kind === 'evolve') {
      const evo = evolutionFor(g.p, m, g.around(), (id) => g.gd.move(id).type, it.id)
      if (!evo) return this.say("It won't have any effect.")
      addItem(g.s, it.id, -1)
      await g.evolve(m, evo, false)
      return
    }
    const text = applyItem(g.p, it, m)
    if (text) { addItem(g.s, it.id, -1); g.sound.play('up') }
    await this.say(text ?? "It won't have any effect.")
  }

  /* --------------------------------------------------- shop and storage */

  async shop(ids: string[], points?: { id: string; cost: Record<string, number> }) {
    const g = this.g, { s } = g, price = (n: number) => (points ? `${n} pt${n === 1 ? '' : 's'}` : `$${n}`), has = () => (points ? (s.vars[points.id] ?? 0) : s.money)
    const wallet = g.overlay(() => { const t = price(has()); panel(this.c, 4, 4, Math.max(64, textWidth(t) + 20), 24); drawText(this.c, t, 14, 13) })
    try {
      for (;;) {
        const act = await this.choose(points ? ['Swap points', 'Leave'] : ['Buy', 'Sell', 'Leave'], { y: 4 })
        if (act < 0 || act === (points ? 1 : 2)) return
        const buying = act === 0
        for (;;) {
          const list = buying ? ids.map((i) => g.p.items[i]).filter(Boolean) : Object.keys(g.s.bag).map((i) => g.p.items[i]).filter((i) => i && i.pocket !== 'key' && i.price > 0)
          if (!list.length) { await this.say(buying ? 'Sorry, everything is sold out.' : "You don't have anything to sell."); break }
          const cost = (it: Item) => (points ? points.cost[it.id] ?? it.price : buying ? it.price : Math.floor(it.price / 2))
          let desc = ''
          const info = g.overlay(() => { panel(this.c, 4, this.H - 44, this.W - 8, 40); wrapText(desc, this.W - 34).slice(0, 2).forEach((l, k) => drawText(this.c, l, 16, this.H - 34 + k * LINE)) })
          const i = await this.choose(list.map((x) => x.name), { rows: 5, w: 146, y: 28, right: list.map((x) => price(cost(x))), onMove: (k) => (desc = list[k].desc) })
          info()
          if (i < 0) break
          const it = list[i]
          const max = buying ? Math.min(99, Math.floor(has() / Math.max(1, cost(it)))) : g.s.bag[it.id]
          if (!max) { await this.say(`You don't have enough ${points ? 'points' : 'money'}.`); continue }
          await this.say(buying ? `${it.name}? How many would you like?` : `How many ${it.name} would you like to sell?`, { hold: true })
          const n = await this.amount(max, cost(it), price)
          this.drop()
          if (!n) continue
          if (points) s.vars[points.id] = has() - n * cost(it)
          else s.money += (buying ? -1 : 1) * n * cost(it)
          addItem(g.s, it.id, buying ? n : -n)
          g.sound.play('buy')
          await this.say(buying ? 'Here you are! Thank you!' : `Sold for $${n * cost(it)}.`)
        }
      }
    } finally { wallet() }
  }

  storage() { return storage(this.g) }
}

/** Sprite sheets with a second animation frame below only show the first. */
export { frameOf } from './images'
function clip(s: string, w: number) { while (textWidth(s) > w) s = s.slice(0, -1); return s }
