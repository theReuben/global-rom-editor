/** Draws a battle and plays back what the session reports. */
import { drawText, textWidth } from '../font'
import type { Game } from '../game'
import { musicFor } from '../project'
import { drawWeather, lightAt, multiply } from '../sky'
import { addItem, dayTime, obtain } from '../state'
import { badge, frameOf, hpBar, INK, panel, SOFT, statusBadge, TYPE_COLORS } from '../ui'
import { expProgress, type Status } from './formulas'
import { monName, monStats, type Mon } from './mon'
import { BattleSession, type Action, type BattleEvent, type BattleSetup, type Result, type Who } from './session'

interface Fighter { mon: Mon | null; hp: number; max: number; level: number; status: Status; dx: number; dy: number; scale: number; alpha: number; white: number; exp: number; shown: boolean; look: string }
const fresh = (): Fighter => ({ mon: null, hp: 1, max: 1, level: 1, status: '', dx: 0, dy: 0, scale: 1, alpha: 1, white: 0, exp: 0, shown: false, look: '' })
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number; g: number }

const BACKDROPS: Record<string, { sky: string[]; ground: string[]; pad: string[] }> = {
  field: { sky: ['#a8dcf8', '#d4f0fc'], ground: ['#b8e098', '#98cc78'], pad: ['#88c068', '#a8d888'] },
  water: { sky: ['#a8dcf8', '#d4f0fc'], ground: ['#68b0e8', '#58a0dc'], pad: ['#4888cc', '#88c8f4'] },
  cave: { sky: ['#6c6480', '#8c8498'], ground: ['#a09488', '#887c74'], pad: ['#746860', '#b0a498'] },
  indoor: { sky: ['#e8dcc8', '#f8f0e0'], ground: ['#e0c8a0', '#d0b488'], pad: ['#c09c70', '#ecd8b4'] },
}

export class BattleScene {
  private you = fresh()
  private foe = fresh()
  private text = ''
  private sparks: Spark[] = []
  private ball: { x: number; y: number; r: number; item: string } | null = null
  private portrait: { path: string; x: number } | null = null
  private flash = 0
  private mega = false
  private shake = 0
  private session!: BattleSession
  private scratch = document.createElement('canvas')

  constructor(private g: Game) {}
  private f(w: Who) { return w === 'you' ? this.you : this.foe }

  async run(setup: BattleSetup): Promise<Result> {
    const g = this.g
    const art = (m: Mon) => { const s = g.p.species[m.species].sprites; return [s.front, s.back, s.shinyFront, s.shinyBack, s.icon] }
    await g.images.all([...setup.party, ...setup.foes].flatMap(art).concat(setup.trainer?.sprite ?? ''))
    this.session = new BattleSession(g.p, g.gd, setup)
    for (const m of setup.foes) g.s.seen[m.species] = true
    const close = g.overlay(() => this.draw())
    try {
      const t = setup.trainer
      if (t) {
        this.portrait = { path: t.sprite, x: g.W }
        await this.tween(26, (k) => (this.portrait!.x = g.W - (g.W * 0.27 + 32) * ease(k)))
        await this.say(`${t.title} ${t.name} would like to battle!`.trim())
        const from = this.portrait.x
        await this.tween(16, (k) => (this.portrait!.x = from + (g.W - from) * k))
        this.portrait = null
      }
      await this.play(this.session.start())
      while (this.session.waiting !== 'over') {
        const act = this.session.waiting === 'switch' ? await this.replace() : await this.menu()
        await this.play(this.session.act(act))
      }
      const result = this.session.result!
      if (result === 'win' && t) {
        g.sound.music(musicFor(g.p, 'victory'))
        await this.say(`You defeated ${t.title} ${t.name}!`)
        if (t.defeat) {
          this.portrait = { path: t.sprite, x: g.W }
          await this.tween(20, (k) => (this.portrait!.x = g.W - (g.W * 0.27 + 32) * ease(k)))
          await this.say(t.defeat)
        }
        if (t.money > 0) { g.s.money += t.money; await this.say(`You got $${t.money} for winning!`) }
      }
      if (result === 'caught') {
        const tune = musicFor(g.p, 'caught')
        if (tune) g.sound.music(tune)
        const m = this.session.active('foe')
        const where = obtain(g.s, m)
        await this.say(where === 'party' ? `${monName(g.p, m)} joined your party!` : `Your party is full, so ${monName(g.p, m)} was sent to storage.`)
        await g.offerNickname(m)
      }
      return result
    } finally { close() }
  }
  evolutions(...a: Parameters<BattleSession['evolutions']>) { return this.session.evolutions(...a) }

  /* -------------------------------------------------------- player input */

  private async menu(): Promise<Action> {
    const g = this.g, s = this.session
    const name = monName(g.p, s.active('you'))
    this.text = `What will\n${name} do?`
    let last = 0
    for (;;) {
      const i = await this.grid(['Fight', 'Bag', 'Pokémon', 'Run'], last, g.W - 118, 118, false)
      last = i
      if (i === 0) {
        const slot = await this.pickMove()
        if (slot >= 0) return { kind: 'move', slot, mega: this.mega }
      } else if (i === 1) {
        const id = await g.ui.bag((it) => ['heal', 'cure', 'revive', 'ball', 'boost', ...(s.wild ? ['flee'] : [])].includes(it.effect.kind))
        if (!id) continue
        if (g.p.items[id].effect.kind === 'ball') {
          if (s.wild) addItem(g.s, id, -1)
          return { kind: 'ball', item: id }
        }
        if (g.p.items[id].effect.kind === 'boost' || g.p.items[id].effect.kind === 'flee') {
          if (g.p.items[id].effect.kind === 'flee' || s.boosts(id)) addItem(g.s, id, -1)
          return { kind: 'item', item: id, index: s.activeIndex('you') }
        }
        const at = await g.ui.party({ title: `Use ${g.p.items[id].name} on…` })
        if (at < 0) continue
        const m = s.party[at]
        const hp = m.hp, st = m.status
        // The session applies the item; only charge for it when it works.
        if (this.wouldHelp(id, m)) addItem(g.s, id, -1)
        m.hp = hp; m.status = st
        return { kind: 'item', item: id, index: at }
      } else if (i === 2) {
        const at = await g.ui.party({ title: 'Send out who?', ok: (_, k) => s.canSwitchTo(k) })
        if (at >= 0) return { kind: 'switch', index: at }
      } else return { kind: 'run' }
    }
  }
  private wouldHelp(id: string, m: Mon) {
    const e = this.g.p.items[id].effect
    if (e.kind === 'heal') return m.hp > 0 && (m.hp < monStats(this.g.p, m).hp || !!(e.cure && m.status))
    if (e.kind === 'revive') return m.hp <= 0
    if (e.kind === 'cure') return m.hp > 0 && !!m.status && (e.status === 'all' || e.status === m.status || (e.status === 'psn' && m.status === 'tox'))
    return false
  }

  private async replace(): Promise<Action> {
    const s = this.session
    const at = await this.g.ui.party({ title: s.reviving ? 'Revive who?' : 'Send out who?', must: true, ok: (_, k) => s.canSwitchTo(k) })
    return { kind: 'switch', index: at }
  }

  private async pickMove(): Promise<number> {
    const g = this.g
    const moves = this.session.moves(), can = this.session.canMega
    this.mega = false
    const w = g.W - 74
    const i = await this.grid(moves.map((m) => m.name), 0, 0, w, true, (k) => {
      const m = moves[k]
      panel(g.c, w, g.H - 48, 74, 48, '#c87858')
      if (can) { panel(g.c, 0, g.H - 70, 118, 22, this.mega ? '#d868a8' : '#8890a8'); drawText(g.c, this.mega ? 'Mega Evolve ready!' : 'Shift: Mega Evolve', 9, g.H - 62, { color: this.mega ? '#b83888' : INK }) }
      drawText(g.c, m.pp === null ? 'PP -' : `PP ${m.pp}/${m.maxPp}`, w + 10, g.H - 36, { color: m.pp === 0 ? '#d04848' : INK })
      badge(g.c, m.type, TYPE_COLORS[m.type] ?? '#888', w + 9, g.H - 22, 42)
      const foe = this.session.active('foe')
      const eff = m.category === 'Status' ? 1 : g.gd.effectiveness(m.type, g.p.species[foe.species].types)
      if (g.s.owned[foe.species] || g.s.beaten[foe.species]) drawText(g.c, eff > 1 ? '▲' : eff === 0 ? '×' : eff < 1 ? '▼' : '', w + 56, g.H - 20, { color: eff > 1 ? '#38a860' : '#d06048', shadow: null })
    }, moves.map((m) => m.disabled || m.pp === 0), can ? () => { this.mega = !this.mega } : undefined)
    return i
  }

  private async grid(items: string[], start: number, x: number, w: number, cancel: boolean, extra?: (i: number) => void, dim?: boolean[], onExtra?: () => void): Promise<number> {
    const g = this.g
    let i = Math.min(start, items.length - 1)
    const y = g.H - 48, col = Math.floor((w - 18) / 2)
    const close = g.overlay(() => {
      panel(g.c, x, y, w, 48, '#c87858')
      items.forEach((t, k) => {
        const px = x + 9 + (k % 2) * col, py = y + 12 + Math.floor(k / 2) * 17
        while (textWidth(t) > col - 12) t = t.replace(/…?$/, '').slice(0, -1).trimEnd() + '…'
        drawText(g.c, t, px + 9, py, { color: dim?.[k] ? '#b0acc0' : INK })
        if (k === i) { g.c.fillStyle = INK; for (let n = 0; n < 4; n++) g.c.fillRect(px + 1 + n, py + n, 1, 7 - n * 2) }
      })
      extra?.(i)
    })
    try {
      for (;;) {
        await g.frame()
        const d = g.input.hit('right') && i % 2 === 0 ? 1 : g.input.hit('left') && i % 2 === 1 ? -1 : g.input.hit('down') && i < 2 ? 2 : g.input.hit('up') && i > 1 ? -2 : 0
        if (d && items[i + d]) { i += d; g.sound.play('move') }
        if (onExtra && g.input.hit('run')) { onExtra(); g.sound.play('select') }
        if (g.input.hit('a')) { g.input.swallow(); g.sound.play('select'); return i }
        if (cancel && g.input.hit('b')) { g.input.swallow(); g.sound.play('cancel'); return -1 }
      }
    } finally { close() }
  }

  /* ----------------------------------------------------------- playback */

  private async tween(frames: number, f: (k: number) => void) {
    const n = Math.max(1, Math.round(frames / this.g.battleSpeed))
    for (let i = 1; i <= n; i++) { f(i / n); await this.g.frame() }
  }
  private async say(text: string) {
    const g = this.g
    this.text = ''
    const lines = g.fill(text)
    for (let n = 0; n < lines.length;) {
      n += [1, 2, 4][g.s.options.textSpeed - 1] * (g.input.held('a') || g.input.held('b') ? 3 : 1)
      this.text = lines.slice(0, n)
      await g.frame()
    }
    for (let i = 0; i < 46 / g.battleSpeed; i++) { await g.frame(); if (g.input.hit('a') || g.input.hit('b')) break }
    g.input.swallow()
  }

  private async play(events: BattleEvent[]) {
    for (const e of events) await this.show(e)
  }

  private spot(w: Who): [number, number] {
    const { W, H } = this.g
    return w === 'you' ? [Math.round(W * 0.27), H - 48] : [Math.round(W * 0.73), Math.round((H - 48) * 0.57)]
  }

  private async show(e: BattleEvent): Promise<void> {
    const g = this.g
    if (e.t === 'msg') return this.say(e.text)
    if (e.t === 'end') return
    if (e.t === 'exp') {
      const m = this.session.party[e.index]
      if (m !== this.you.mon) return
      g.sound.play('exp')
      await this.tween(34, (k) => (this.you.exp = e.from + (e.to - e.from) * k))
      if (e.to >= 1) this.you.exp = 0
      return
    }
    if (e.t === 'level') {
      if (this.session.party[e.index] === this.you.mon) Object.assign(this.you, { level: e.level, max: e.max, hp: e.hp })
      g.sound.play('levelup')
      return
    }
    if (e.t === 'learn') {
      if (!e.needsRoom) { g.sound.play('item'); return }
      return this.learn(e.index, e.move)
    }
    if (e.t === 'ball') return this.throwBall(e.item, e.shakes, e.caught)
    const f = this.f(e.who), [x, y] = this.spot(e.who), side = e.who === 'you' ? 1 : -1
    switch (e.t) {
      case 'send': {
        const m = (e.who === 'you' ? this.session.party : this.session.foes)[e.index]
        if (f.shown) await this.tween(10, (k) => { f.scale = 1 - k; f.white = k })
        Object.assign(f, fresh(), { mon: m, hp: e.hp, max: e.max, level: m.level, status: e.status, shown: true, look: this.session.forms.get(`${e.who}${e.index}`) ?? '', exp: expProgress(g.p.species[m.species].growth, m.exp) })
        if (e.who === 'foe' && this.session.wild) {
          await this.tween(28, (k) => (f.dx = (g.W * 0.6) * (1 - ease(k))))
        } else {
          g.sound.play('throw')
          this.burst(x, y - 24, '#ffffff', 16)
          await this.tween(14, (k) => { f.scale = k; f.white = 1 - k })
        }
        f.white = 0
        g.cry(f.look || m.species)
        await this.tween(16, () => {})
        if (m.shiny) { g.sound.play('item'); this.burst(x, y - 30, '#f8e060', 20); await this.tween(24, () => {}) }
        return
      }
      case 'move': {
        if (e.missed) return this.tween(12, () => {})
        const color = TYPE_COLORS[e.type] ?? '#ffffff', [tx, ty] = this.spot(e.who === 'you' ? 'foe' : 'you')
        if (e.category === 'Physical') {
          await this.tween(8, (k) => { f.dx = side * 22 * k; f.dy = -side * 9 * k })
          this.burst(tx, ty - 26, color, 12)
          await this.tween(9, (k) => { f.dx = side * 22 * (1 - k); f.dy = -side * 9 * (1 - k) })
        } else if (e.category === 'Special') {
          await this.tween(24, (k) => {
            const px = x + (tx - x) * k, py = y - 28 + (ty - y) * k - Math.sin(k * Math.PI) * 16
            for (let i = 0; i < 3; i++) this.sparks.push({ x: px + rnd(6), y: py + rnd(6), vx: rnd(0.4), vy: rnd(0.4), life: 14, color: i ? color : '#ffffff', size: 3, g: 0 })
          })
          this.burst(tx, ty - 26, color, 18)
        } else {
          await this.tween(22, (k) => { if (Math.round(k * 22) % 3 === 0) this.sparks.push({ x: x + rnd(24), y: y - 8, vx: 0, vy: -1.4, life: 22, color, size: 2, g: 0 }) })
        }
        return
      }
      case 'hp': {
        const from = f.hp
        f.max = e.max
        if (e.hit) {
          g.sound.play(e.effect > 0 ? 'superhit' : e.effect < 0 ? 'weakhit' : 'hit')
          this.shake = e.effect > 0 ? 8 : 4
          await this.tween(16, (k) => (f.alpha = Math.floor(k * 8) % 2 ? 0.15 : 1))
          f.alpha = 1
        }
        await this.tween(Math.min(40, 8 + (Math.abs(e.hp - from) / e.max) * 50), (k) => (f.hp = Math.round(from + (e.hp - from) * k)))
        f.hp = e.hp
        return
      }
      case 'form': {
        const s = g.p.species[e.species].sprites
        await g.images.all([s.front, s.back, s.shinyFront, s.shinyBack])
        await this.tween(18, (k) => { f.white = k })
        f.look = e.species
        g.sound.play('levelup')
        g.cry(e.species)
        this.burst(x, y - 26, '#f890d0', 20)
        await this.tween(18, (k) => { f.white = 1 - k })
        f.white = 0
        return
      }
      case 'status': f.status = e.status; return
      case 'stat':
        g.sound.play(e.up ? 'up' : 'down')
        await this.tween(24, (k) => { if (Math.round(k * 24) % 2) this.sparks.push({ x: x + rnd(26), y: e.up ? y - 6 : y - 54, vx: 0, vy: e.up ? -1.8 : 1.8, life: 20, color: e.up ? '#f87860' : '#6098f0', size: 2, g: 0 }) })
        return
      case 'faint':
        // As low as the games play it.
        g.cry(f.look || f.mon?.species || '', 0.81)
        await this.tween(22, () => {})
        g.sound.play('faint')
        await this.tween(24, (k) => { f.dy = 60 * k * k; f.alpha = 1 - k })
        f.shown = false
        return
      case 'recall': f.shown = false
    }
  }

  private async learn(index: number, move: string) {
    const g = this.g, m = this.session.party[index], name = monName(g.p, m), mv = g.gd.move(move).name
    for (;;) {
      await this.say(`${name} wants to learn ${mv}, but it already knows four moves.`)
      this.text = `Which move should be forgotten for ${mv}?`
      const names = m.moves.map((x) => g.gd.move(x.id).name)
      const i = await g.ui.choose([...names, `Don't learn ${mv}`], { y: 8, x: g.W - 150, w: 142 })
      if (i >= 0 || (await this.yes(`Give up on learning ${mv}?`))) return this.play(this.session.learn(index, move, i >= 0 && i < names.length ? i : null))
    }
  }
  private async yes(text: string) { this.text = text; return (await this.g.ui.choose(['Yes', 'No'], { x: this.g.W - 58, y: this.g.H - 96, w: 50 })) === 0 }

  private async throwBall(item: string, shakes: number, caught: boolean) {
    const g = this.g, f = this.foe
    const [x0, y0] = this.spot('you'), [x1, foot] = this.spot('foe'), y1 = foot - 30
    this.text = `You threw a ${g.p.items[item].name}!`
    g.sound.play('throw')
    this.ball = { x: x0, y: y0, r: 0, item }
    await this.tween(30, (k) => Object.assign(this.ball!, { x: x0 + (x1 - x0) * k, y: y0 - 20 + (y1 - y0 + 20) * k - Math.sin(k * Math.PI) * 46, r: k * 9 }))
    this.burst(x1, y1, '#ffffff', 14)
    await this.tween(14, (k) => { f.scale = 1 - k; f.white = k; f.dy = -24 * k })
    f.shown = false
    await this.tween(16, (k) => (this.ball!.y = y1 + (foot - 8 - y1) * k * k))
    for (let i = 0; i < shakes; i++) {
      await this.tween(26, () => {})
      g.sound.play('shake')
      await this.tween(16, (k) => (this.ball!.r = Math.sin(k * Math.PI * 2) * 0.5))
    }
    await this.tween(24, () => {})
    if (caught) {
      g.sound.play('click')
      this.burst(x1, foot - 10, '#f8e060', 12)
      await this.tween(20, () => {})
      g.sound.music('')
      g.sound.play('caught')
    } else {
      g.sound.play('throw')
      this.ball = null
      f.shown = true
      this.burst(x1, y1, '#ffffff', 16)
      await this.tween(12, (k) => { f.scale = k; f.white = 1 - k; f.dy = -24 * (1 - k) })
      f.white = 0
    }
  }

  private burst(x: number, y: number, color: string, n: number) {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, v = 1 + Math.random() * 1.6; this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 16 + Math.random() * 8, color: i % 3 ? color : '#ffffff', size: i % 2 ? 3 : 2, g: 0.04 }) }
  }

  /* ------------------------------------------------------------ drawing */

  private draw() {
    const { c, W, H } = this.g
    const look = BACKDROPS[this.g.world.wet(this.g.world.player) ? 'water' : this.g.world.map.backdrop] ?? BACKDROPS.field
    const field = H - 48
    c.save()
    if (this.shake > 0) { c.translate(this.shake % 2 ? 2 : -2, 0); this.shake-- }
    const horizon = Math.round(field * 0.42)
    for (let y = 0; y < field; y++) {
      const sky = y < horizon
      const [a, b] = sky ? look.sky : look.ground
      c.fillStyle = sky ? (y < horizon / 2 ? a : b) : (Math.floor(Math.sqrt(y - horizon) * 1.4) % 2 ? a : b)
      c.fillRect(-4, y, W + 8, 1)
    }
    if (this.g.sunlit) multiply(c, W + 8, field, lightAt(dayTime(this.g.s)))
    for (const w of ['foe', 'you'] as const) {
      const [x, y] = this.spot(w), rx = w === 'foe' ? 46 : 58, ry = w === 'foe' ? 11 : 13
      const cy = w === 'foe' ? y - 5 : y - 1
      for (const [k, col] of [[1, look.pad[0]], [0.88, look.pad[1]]] as const) {
        c.fillStyle = col
        for (let j = -ry; j <= ry; j++) { const half = Math.round(rx * k * Math.sqrt(Math.max(0, 1 - (j / (ry * k)) ** 2))); if (half) c.fillRect(x - half, cy + j, half * 2, 1) }
      }
    }
    if (this.portrait) { const i = this.g.images.get(this.portrait.path); if (i) c.drawImage(i, Math.round(this.portrait.x), this.spot('foe')[1] - i.height) }
    this.sprite('foe')
    if (this.ball) this.drawBall()
    this.sprite('you')
    this.sparks = this.sparks.filter((s) => s.life-- > 0)
    for (const s of this.sparks) { c.fillStyle = s.color; c.fillRect(Math.round(s.x), Math.round(s.y), s.size, s.size); s.x += s.vx; s.y += s.vy; s.vy += s.g }
    const sky = this.session?.weather
    if (sky) drawWeather(c, W, field, sky, this.g.ticks)
    c.restore()
    if (this.foe.shown) this.box(this.foe, 6, 8, 104, false)
    if (this.you.shown) this.box(this.you, W - 114, H - 48 - 43, 110, true)
    panel(c, 0, H - 48, W, 48, '#5c7cb8')
    this.lines(W - 28).forEach((l, i) => drawText(c, l, 14, H - 36 + i * 16))
    if (this.flash > 0) { c.fillStyle = `rgba(255,255,255,${this.flash})`; c.fillRect(0, 0, W, H) }
  }
  private lines(width: number): string[] {
    const out: string[] = []
    for (const para of this.text.split('\n')) {
      let line = ''
      for (const w of para.split(' ')) { const n = line ? line + ' ' + w : w; if (textWidth(n) > width && line) { out.push(line); line = w } else line = n }
      out.push(line)
    }
    return out.slice(-2)
  }

  private sprite(w: Who) {
    const f = this.f(w)
    if (!f.shown || !f.mon) return
    const s = this.g.p.species[f.look || f.mon.species].sprites
    const path = w === 'you' ? (f.mon.shiny && s.shinyBack) || s.back : (f.mon.shiny && s.shinyFront) || s.front
    const img = this.g.images.get(path) ?? this.g.images.get(s.front)
    if (!img) return
    const c = this.g.c, [x, y] = this.spot(w)
    const { w: iw, h: ih } = frameOf(img)
    const foot = Math.min(ih, this.g.images.baseline(this.g.images.get(path) ? path : s.front))
    const dw = Math.round(iw * f.scale), dh = Math.round(ih * f.scale)
    if (dw < 1) return
    const px = Math.round(x + f.dx - dw / 2), py = Math.round(y + f.dy - foot * f.scale)
    c.save()
    // Keep a falling sprite behind the text box / its platform.
    c.beginPath(); c.rect(0, 0, this.g.W, w === 'you' ? this.g.H - 48 : y + 6); c.clip()
    c.globalAlpha = f.alpha
    c.drawImage(img, 0, 0, iw, ih, px, py, dw, dh)
    if (f.white > 0) {
      const t = this.scratch
      t.width = iw; t.height = ih
      const tc = t.getContext('2d')!
      tc.drawImage(img, 0, 0, iw, ih, 0, 0, iw, ih)
      tc.globalCompositeOperation = 'source-in'; tc.fillStyle = '#fff'; tc.fillRect(0, 0, iw, ih)
      c.globalAlpha = f.white * f.alpha
      c.drawImage(t, px, py, dw, dh)
    }
    c.restore()
  }

  private drawBall() {
    const b = this.ball!, img = this.g.images.get(this.g.p.items[b.item]?.icon), c = this.g.c
    c.save(); c.translate(Math.round(b.x), Math.round(b.y)); c.rotate(b.r)
    if (img) c.drawImage(img, -9, -9, 18, 18)
    else { c.fillStyle = '#f08848'; c.beginPath(); c.arc(0, 0, 6, 0, 7); c.fill() }
    c.restore()
  }

  private box(f: Fighter, x: number, y: number, w: number, mine: boolean) {
    const c = this.g.c, m = f.mon!
    panel(c, x, y, w, mine ? 41 : 30, '#687890')
    let name = monName(this.g.p, m)
    while (textWidth(name) > w - 50) name = name.slice(0, -1)
    drawText(c, name, x + 9, y + 7)
    if (m.gender !== 'N') drawText(c, m.gender === 'M' ? '♂' : '♀', x + 11 + textWidth(name), y + 7, { color: m.gender === 'M' ? '#4888d8' : '#e06888', shadow: null })
    drawText(c, `Lv${f.level}`, x + w - 9, y + 7, { align: 'right' })
    if (f.status) statusBadge(c, f.status, x + 7, y + 17)
    drawText(c, 'HP', x + 32, y + 18, { color: '#e08830', shadow: null })
    hpBar(c, x + 46, y + 20, w - 56, f.hp / f.max)
    if (mine) {
      drawText(c, `${f.hp}/${f.max}`, x + w - 9, y + 26, { align: 'right', color: SOFT })
      c.fillStyle = '#d8d8e0'; c.fillRect(x + 8, y + 36, w - 16, 2)
      c.fillStyle = '#48a0e8'; c.fillRect(x + 8, y + 36, Math.round((w - 16) * f.exp), 2)
    }
  }
}
const ease = (k: number) => 1 - (1 - k) ** 3
const rnd = (n: number) => (Math.random() - 0.5) * n * 2
