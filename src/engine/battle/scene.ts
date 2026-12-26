/** Draws a battle and plays back what the session reports. */
import { artFile, artOf } from '../art'
import { drawText, textWidth } from '../font'
import type { Game } from '../game'
import { musicFor, type MoveCategory } from '../project'
import { drawWeather, lightAt, multiply } from '../sky'
import { addItem, dayTime, obtain, type GameState } from '../state'
import { badge, frameOf, hpBar, INK, panel, shade, SOFT, statusBadge } from '../ui'
import { expProgress, type Status } from './formulas'
import { monName, monStats, type Mon } from './mon'
import type { Talk } from '../friends'
import { animFor, animPictures, cast, castFiles, Effects, playAnim, type Body, type Stage } from './anims'
import { BattleSession, type Action, type BattleEvent, type BattleSetup, type Power, type Result, type Who } from './session'

interface Fighter { /** Colour of its Tera type, and how big Dynamax made it. */ tera: string; big: number; mon: Mon | null; hp: number; max: number; level: number; status: Status; dx: number; dy: number; scale: number; alpha: number; white: number; exp: number; tint?: { color: string; much: number }; shown: boolean; look: string; key: string }
const fresh = (): Fighter => ({ mon: null, hp: 1, max: 1, level: 1, status: '', dx: 0, dy: 0, scale: 1, alpha: 1, white: 0, exp: 0, shown: false, look: '', key: '', tera: '', big: 1 })
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number; g: number }

const BACKDROPS: Record<string, { sky: string[]; ground: string[]; pad: string[] }> = {
  field: { sky: ['#a8dcf8', '#d4f0fc'], ground: ['#b8e098', '#98cc78'], pad: ['#88c068', '#a8d888'] },
  water: { sky: ['#a8dcf8', '#d4f0fc'], ground: ['#68b0e8', '#58a0dc'], pad: ['#4888cc', '#88c8f4'] },
  cave: { sky: ['#6c6480', '#8c8498'], ground: ['#a09488', '#887c74'], pad: ['#746860', '#b0a498'] },
  indoor: { sky: ['#e8dcc8', '#f8f0e0'], ground: ['#e0c8a0', '#d0b488'], pad: ['#c09c70', '#ecd8b4'] },
}

export class BattleScene {
  private you = [fresh(), fresh()]
  private foe = [fresh(), fresh()]
  private text = ''
  private sparks: Spark[] = []
  private ball: { x: number; y: number; r: number; item: string } | null = null
  private portraits: { path: string; x: number }[] = []
  /** The spot being pointed at while choosing a target. */
  private aimed: [Who, number] | null = null
  private flash = 0
  private fx = new Effects()
  private stage: Stage | null = null
  private power: Power | undefined
  private shake = 0
  private session!: BattleSession
  private scratch = document.createElement('canvas')

  constructor(private g: Game) {}
  private f(w: Who, slot = 0) { return (w === 'you' ? this.you : this.foe)[slot] ?? fresh() }
  /** Opponents walk on, or off. */
  private async appear(paths: string[]) {
    const g = this.g, wide = paths.length > 1 ? 40 : 0
    this.portraits = paths.map((path) => ({ path, x: g.W }))
    await this.tween(26, (k) => this.portraits.forEach((p, i) => { p.x = g.W - (g.W * 0.27 + 32 + (i ? -1 : 1) * wide) * ease(k) }))
  }
  private async leave() {
    const from = this.portraits.map((p) => p.x)
    await this.tween(16, (k) => this.portraits.forEach((p, i) => { p.x = from[i] + (this.g.W - from[i]) * k }))
    this.portraits = []
  }

  async run(setup: BattleSetup, talk?: Talk): Promise<Result> {
    const g = this.g
    const art = (m: Mon) => { const s = g.p.species[m.species].sprites; return [s.front, s.back, s.shinyFront, s.shinyBack, s.icon] }
    await g.images.all([...setup.party, ...setup.foes, ...(setup.second?.mons ?? []), ...(setup.partner?.mons ?? [])].flatMap(art).concat(this.scenery(this.place), setup.trainer?.sprite ?? '', setup.second?.trainer.sprite ?? '', ...animPictures(g.p)))
    this.session = new BattleSession(g.p, g.gd, setup)
    for (const m of this.session.foes) g.s.seen[m.species] = true
    const close = g.overlay(() => this.draw())
    try {
      const against = [setup.trainer, setup.second?.trainer].flatMap((t) => (t ? [t] : [])), called = against.map((t) => `${t.title} ${t.name}`.trim()).join(' and ')
      if (against.length) {
        if (!talk) await this.appear(against.map((t) => t.sprite))
        await this.say(`${called} would like to battle!`)
        if (!talk) await this.leave()
      }
      await this.play(this.session.start())
      const recap = (g.s.recap = { turns: 0 } as NonNullable<GameState['recap']>)
      let turns = 0, verdict: Result | null = null
      if (talk) await this.friendly(talk)
      while (this.session.waiting !== 'over') {
        if (setup.rule === 'judged' && this.session.waiting !== 'switch' && turns++ >= 3) { verdict = await this.judge(); break }
        const fresh = this.session.waiting !== 'switch', act = fresh ? await this.decide() : await this.replace()
        if (fresh) recap.turns++
        for (const a of act) { if (a.kind === 'ball') recap.ball = true; if (a.kind === 'item') recap.item = true }
        await this.play(this.session.act(act))
      }
      const result = verdict ?? this.session.result!
      if (result === 'win' && against.length) {
        g.sound.music(musicFor(g.p, 'victory'))
        if (!talk || this.session.waiting === 'over') await this.say(`You defeated ${called}!`)
        for (const t of against) if (t.defeat) {
          await this.appear([t.sprite])
          await this.say(t.defeat)
        }
        const money = against.reduce((n, t) => n + t.money, 0)
        if (money > 0) { g.s.money += money; await this.say(`You got $${money} for winning!`) }
      }
      if (setup.demo) { if (result === 'caught') { const tune = musicFor(g.p, 'caught'); if (tune) g.sound.music(tune); await g.wait(60) } return result }
      if (result === 'caught') {
        const tune = musicFor(g.p, 'caught')
        if (tune) g.sound.music(tune)
        const m = this.session.caught!
        const where = obtain(g.s, m)
        await this.say(where === 'party' ? `${monName(g.p, m)} joined your party!` : `Your party is full, so ${monName(g.p, m)} was sent to storage.`)
        await g.offerNickname(m)
      }
      return result
    } finally { close() }
  }
  evolutions(...a: Parameters<BattleSession['evolutions']>) { return this.session.evolutions(...a) }

  /* -------------------------------------------------------- player input */

  /** One choice for each Pokémon you have out. Backing out of the second goes back to the first. */
  private async judge(): Promise<Result> {
    const s = this.session, left = (l: Mon[]) => l.reduce((n, m) => n + m.hp / monStats(this.g.p, m).hp, 0) / l.length
    const you = left(this.g.s.party), foe = left(s.foes)
    await this.say('Time is up! The judge looks at how both sides are holding up…')
    await this.say(you >= foe ? 'You held up better. You win!' : 'Your opponent held up better.')
    return you >= foe ? 'win' : 'lose'
  }
  /** Both choose, then both watch the same turn. */
  private async friendly(t: Talk) {
    const s = this.session
    for (let n = 0; s.waiting !== 'over'; n++) {
      const ours = s.picks.length > 0
      if (ours) {
        const act = s.waiting === 'switch' ? await this.replace() : await this.decide()
        if (act.some((a) => a.kind === 'run')) { t.say({ k: 'pick', quit: true }); return this.play(s.stop('lose', 'You gave up.')) }
        await this.play(s.act(act))
      }
      t.say({ k: 'pick', n, plans: s.mine, sum: s.sum })
      const m = await t.hear('pick')
      if (!m || m.quit) return this.play(s.stop('win', m ? `${t.name} gave up!` : `${t.name} is no longer there.`))
      const r = m.n === n && m.sum === s.sum && Array.isArray(m.plans) ? s.both(m.plans) : null
      if (!r?.ok) { t.wire.close(); return this.play(s.stop('run', 'The two games no longer agree, so the battle was called off.')) }
      await this.play(r.events)
      if (s.tied) await this.say("It's a draw!")
    }
    if (s.result === 'lose' && !s.tied) await this.say(`${t.name} won!`)
  }
  /** Picks for itself, leaning towards what works. */
  private async instinct(): Promise<Action[]> {
    const s = this.session, g = this.g
    this.text = 'It thinks for itself…'
    await g.wait(24)
    return s.picks.map((spot) => {
      const foe = g.p.species[s.active('foe', s.standing('foe')[0] ?? 0).species], moves = s.moves(spot)
      const worth = moves.map((m) => (m.disabled || m.pp === 0 ? 0 : m.category === 'Status' ? 40 : 15 + (g.gd.move(m.id).power || 50) * g.gd.effectiveness(m.type, foe.types)))
      let roll = g.random() * worth.reduce((a, b) => a + b, 0), slot = Math.max(0, worth.findIndex((w) => w > 0))
      for (let i = 0; i < worth.length; i++) { roll -= worth[i]; if (worth[i] && roll <= 0) { slot = i; break } }
      return { kind: 'move', slot, ...(moves[slot]?.aim ? { target: (s.standing('foe')[0] ?? 0) + 1 } : {}) } as Action
    })
  }
  private async decide(): Promise<Action[]> {
    if (this.session.setup.rule === 'instinct') return this.instinct()
    if (this.session.setup.safari) return [await this.stalk()]
    if (this.session.setup.demo) return [await this.demonstrate()]
    const s = this.session, picks = s.picks, out: Action[] = []
    while (out.length < picks.length) {
      const a = await this.menu(picks[out.length], out)
      if (a) { out.push(a); if (a.kind === 'run') break }
      else {
        const undone = out.pop()!
        // Things from the bag go back in it.
        if (undone.kind === 'item' || undone.kind === 'ball') addItem(this.g.s, undone.item, 1)
      }
    }
    return out
  }
  private shown = 0
  private async demonstrate(): Promise<Action> {
    const { session: s, g } = this, { name, ball } = s.setup.demo!, me = s.active('you'), foe = s.active('foe')
    this.text = `What will\n${name} do?`
    await g.wait(50)
    // Weaken it first, unless that could knock it out.
    const slot = s.moves(0).findIndex((m) => !m.disabled && m.pp !== 0 && m.category !== 'Status')
    if (!this.shown++ && slot >= 0 && me.level <= foe.level + 3) return { kind: 'move', slot }
    return { kind: 'ball', item: ball }
  }
  private async stalk(): Promise<Action> {
    const { balls } = this.session.setup.safari!
    this.text = 'What will\n{player} do?'.replace('{player}', this.g.s.name)
    const i = await this.grid([`Ball ×${balls}`, 'Bait', 'Rock', 'Run'], 0, this.g.W - 128, 128, false)
    return i === 3 ? { kind: 'run' } : { kind: 'safari', what: (['ball', 'bait', 'rock'] as const)[i] }
  }
  private async menu(slot: number, before: Action[]): Promise<Action | null> {
    const g = this.g, s = this.session
    const name = monName(g.p, s.active('you', slot))
    const ask = () => { this.text = `What will\n${name} do?` }
    const fine = async (a: Action) => { const no = s.problem(a, slot); if (no) { await this.say(no); ask() } return !no }
    const taken = before.flatMap((a) => (a.kind === 'switch' ? [a.index] : []))
    ask()
    let last = 0
    for (;;) {
      const i = await this.grid(['Fight', 'Bag', 'Pokémon', 'Run'], last, g.W - 128, 128, before.length > 0)
      if (i < 0) return null
      last = i
      if (i === 0) {
        const a = await this.pickMove(slot, before.flatMap((x) => (x.kind === 'move' && x.power ? [x.power] : [])))
        if (a && (await fine(a))) return a
        ask()
      } else if (i === 1 && s.setup.friend) { await this.say("You can't use items when battling a friend."); ask()
      } else if (i === 1 && s.setup.noItems) { await this.say("You can't use items here."); ask()
      } else if (i === 1) {
        const id = await g.ui.bag((it) => ['heal', 'cure', 'revive', ...(s.setup.sealed ? [] : ['ball']), 'boost', ...(s.wild ? ['flee'] : [])].includes(it.effect.kind))
        if (!id) continue
        const kind = g.p.items[id].effect.kind
        const at = kind === 'ball' || kind === 'boost' || kind === 'flee' ? s.activeIndex('you', slot) : await g.ui.party({ title: `Use ${g.p.items[id].name} on…` })
        if (at < 0) continue
        const a: Action = kind === 'ball' ? { kind, item: id } : { kind: 'item', item: id, index: at }
        // Only charge for it when it works.
        if (!(await fine(a))) continue
        addItem(g.s, id, -1)
        return a
      } else if (i === 2) {
        const at = await g.ui.party({ title: 'Send out who?', ok: (_, k) => s.canSwitchTo(k, slot) && !taken.includes(k) })
        if (at >= 0 && (await fine({ kind: 'switch', index: at }))) return { kind: 'switch', index: at }
      } else if (s.setup.friend ? await this.sure() : await fine({ kind: 'run' })) return { kind: 'run' }
      else ask()
    }
  }
  private async sure() { this.text = 'Give up this battle?'; return (await this.grid(['No', 'Yes'], 0, this.g.W - 128, 128, true)) === 1 }
  private async replace(): Promise<Action[]> {
    const s = this.session, out: Action[] = [], sent: number[] = []
    for (const slot of s.picks) {
      const index = await this.g.ui.party({ title: s.revivingAt(slot) ? 'Revive who?' : 'Send out who?', must: true, ok: (_, k) => s.canSwitchTo(k, slot) && !sent.includes(k) })
      sent.push(index)
      out.push({ kind: 'switch', index })
    }
    return out
  }

  private async pickMove(slot: number, used: Power[]): Promise<Action | null> {
    const g = this.g
    const moves = this.session.moves(slot), can = this.session.powersAt(slot).filter((x) => !used.includes(x)), names = { mega: 'Mega Evolve', tera: `Tera ${this.session.teraAt(slot)}`, dynamax: 'Dynamax' }
    this.power = undefined
    const w = g.W - 74
    const i = await this.grid(moves.map((m) => m.name), 0, 0, w, true, (k) => {
      const m = moves[k]
      panel(g.c, w, g.H - 48, 74, 48, '#c87858')
      if (can.length) { panel(g.c, 0, g.H - 70, 122, 22, this.power ? '#d868a8' : '#8890a8'); drawText(g.c, this.power ? `${names[this.power]} ready!` : `Shift: ${names[can[0]]}`, 9, g.H - 62, { color: this.power ? '#b83888' : INK }) }
      drawText(g.c, m.pp === null ? 'PP -' : `PP ${m.pp}/${m.maxPp}`, w + 10, g.H - 36, { color: m.pp === 0 ? '#d04848' : INK })
      badge(g.c, ...g.kind(m.type), w + 9, g.H - 22, 42)
      const foe = this.session.active('foe', this.session.standing('foe')[0] ?? 0)
      const eff = m.category === 'Status' ? 1 : g.gd.effectiveness(m.type, g.p.species[foe.species].types)
      if (g.s.owned[foe.species] || g.s.beaten[foe.species]) drawText(g.c, eff > 1 ? '▲' : eff === 0 ? '×' : eff < 1 ? '▼' : '', w + 56, g.H - 20, { color: eff > 1 ? '#38a860' : '#d06048', shadow: null })
    }, moves.map((m) => m.disabled || m.pp === 0), can.length ? () => { this.power = can[this.power ? can.indexOf(this.power) + 1 : 0] } : undefined)
    if (i < 0) return null
    const { aim } = moves[i], a: Action & { kind: 'move' } = { kind: 'move', slot: i, power: this.power }
    if (!aim || moves[i].disabled || moves[i].pp === 0) return a
    const spots: [Who, number][] = [...(aim === 'any' || aim === 'foe' ? this.session.standing('foe').map((n): [Who, number] => ['foe', n]) : []), ...this.session.standing('you').filter((n) => (aim === 'mine' || (aim !== 'foe' && n !== slot))).map((n): [Who, number] => ['you', n])]
    if (spots.length < 2) return spots[0] ? { ...a, target: spots[0][0] === 'foe' ? spots[0][1] + 1 : -(spots[0][1] + 1) } : a
    const at = await this.point(spots, moves[i].name)
    return at ? { ...a, target: at[0] === 'foe' ? at[1] + 1 : -(at[1] + 1) } : null
  }
  /** Picks someone on the field, one after another with the arrow keys. */
  private async point(spots: [Who, number][], move: string): Promise<[Who, number] | null> {
    const g = this.g
    let i = 0
    try {
      for (;;) {
        this.aimed = spots[i]
        this.text = `${move} on\n${monName(g.p, this.session.active(...spots[i]))}?`
        await g.frame()
        const d = g.input.hit('right') || g.input.hit('down') ? 1 : g.input.hit('left') || g.input.hit('up') ? -1 : 0
        if (d) { i = (i + d + spots.length) % spots.length; g.sound.play('move') }
        if (g.input.hit('a')) { g.input.swallow(); g.sound.play('select'); return spots[i] }
        if (g.input.hit('b')) { g.input.swallow(); g.sound.play('cancel'); return null }
      }
    } finally { this.aimed = null }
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

  private spot(w: Who, slot = 0): [number, number] {
    const { W, H } = this.g, low = artOf(this.g.p, this.sceneOf(this.place))?.pads ? H - 96 : Math.round((H - 48) * 0.57), two = this.session?.double ? (slot ? 1 : -1) : 0
    return w === 'you' ? [Math.round(W * (two ? 0.29 : 0.27) + two * 34), H - 48 + (two < 0 ? 4 : 0)] : [Math.round(W * 0.73 + two * 34), low + (two > 0 ? 6 : two * 2)]
  }

  private async show(e: BattleEvent): Promise<void> {
    const g = this.g
    if (e.t === 'msg') return this.say(e.text)
    if (e.t === 'end') return
    if (e.t === 'exp') {
      const f = this.you.find((x) => x.mon === this.session.party[e.index])
      if (!f) return
      g.sound.play('exp')
      await this.tween(34, (k) => (f.exp = e.from + (e.to - e.from) * k))
      if (e.to >= 1) f.exp = 0
      return
    }
    if (e.t === 'level') {
      const f = this.you.find((x) => x.mon === this.session.party[e.index])
      if (f) Object.assign(f, { level: e.level, max: e.max, hp: e.hp })
      g.sound.play('levelup')
      return
    }
    if (e.t === 'learn') {
      if (!e.needsRoom) { g.sound.play('item'); return }
      return this.learn(e.index, e.move)
    }
    if (e.t === 'ball') return this.throwBall(e.slot, e.item, e.shakes, e.caught)
    if (e.t === 'swap') { const s = e.who === 'you' ? this.you : this.foe; s.reverse(); return this.tween(16, () => {}) }
    const f = this.f(e.who, e.slot), [x, y] = this.spot(e.who, e.slot)
    switch (e.t) {
      case 'send': {
        const m = e.mon
        if (f.shown) await this.tween(10, (k) => { f.scale = 1 - k; f.white = k })
        Object.assign(f, fresh(), { mon: m, hp: e.hp, max: e.max, level: m.level, status: e.status, shown: true, look: this.session.forms.get(e.key) ?? '', key: e.key, exp: expProgress(g.p.species[m.species].growth, m.exp) })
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
        if (g.s.options.effects === false) return this.tween(8, () => {})
        const [who, n] = e.at ?? [e.who === 'you' ? 'foe' : 'you', 0], own = who === e.who && n === e.slot, there = this.f(who, n)
        // Something that only involves the user still needs an opponent to aim at.
        const over: Who = e.who === 'you' ? 'foe' : 'you', aim = own ? this.spot(over) : this.spot(who, n)
        const st: Stage = (this.stage = { W: g.W, H: g.H - 48, user: [x, y], target: aim, bodies: { user: f, target: own ? this.f(over) : there }, play: (id) => g.sound.play(id), picture: (id) => g.images.get(artFile(g.p, id)), tape: (file) => g.assets.get(file) ?? null, sheet: (file) => g.images.get(file), twin: (c, w) => this.twin(c, ...(w === 'user' ? [e.who, e.slot] as const : own ? [over, 0] as const : [who, n] as const)), cry: (w) => { const m = w === 'user' ? f : there; g.cry(m.look || m.mon?.species || '') } })
        const show = cast(g.p, animFor(g.p, { id: e.move, type: e.type, category: e.category as MoveCategory, aimed: !!e.at && !own }), e.move)
        await g.images.all(castFiles(show))
        await playAnim(show, st, this.fx, (frames, go) => this.tween(frames, go))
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
      case 'tera':
        g.sound.play('levelup')
        f.tera = g.kind(e.type)[1]
        this.burst(x, y - 26, f.tera, 28)
        return this.tween(24, (k) => { f.white = Math.sin(k * Math.PI) })
      case 'huge': {
        const from = f.big
        g.sound.play(e.on ? 'up' : 'down')
        return this.tween(30, (k) => { f.big = from + ((e.on ? 1.5 : 1) - from) * k })
      }
      case 'status': f.status = e.status; return
      case 'stat':
        g.sound.play(e.up ? 'up' : 'down')
        await this.tween(24, (k) => { if (Math.round(k * 24) % 2) this.sparks.push({ x: x + rnd(26), y: e.up ? y - 6 : y - 54, vx: 0, vy: e.up ? -1.8 : 1.8, life: 20, color: e.up ? '#f87860' : '#6098f0', size: 2, g: 0 }) })
        return
      case 'faint':
        if (e.who === 'you' && this.g.s.recap) this.g.s.recap.fallen = true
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

  private async throwBall(slot: number, item: string, shakes: number, caught: boolean) {
    const g = this.g, f = this.foe[slot]
    const [x0, y0] = this.spot('you'), [x1, foot] = this.spot('foe', slot), y1 = foot - 30
    this.text = `${this.session.setup.demo?.name ?? 'You'} threw a ${g.p.items[item]?.name ?? 'Safari Ball'}!`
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

  private scenery(kind: string): string { return artFile(this.g.p, this.sceneOf(kind)) }
  private sceneOf(kind: string) { return this.g.world.map.scene || this.g.p.look?.scenes?.[kind as 'field'] }
  private get place() { return this.g.world.wet(this.g.world.player) ? 'water' : this.g.world.map.backdrop }
  private draw() {
    const { c, W, H } = this.g
    const kind = this.place, look = BACKDROPS[kind] ?? BACKDROPS.field, scene = this.g.images.get(this.scenery(kind))
    const field = H - 48
    c.save()
    if (this.shake > 0) { c.translate(this.shake % 2 ? 2 : -2, 0); this.shake-- }
    else if (this.fx.shake) c.translate(Math.floor(this.g.ticks / 2) % 2 ? this.fx.shake : -this.fx.shake, 0)
    const horizon = Math.round(field * 0.42)
    for (let y = 0; y < field; y++) {
      const sky = y < horizon
      const [a, b] = sky ? look.sky : look.ground
      c.fillStyle = sky ? (y < horizon / 2 ? a : b) : (Math.floor(Math.sqrt(y - horizon) * 1.4) % 2 ? a : b)
      c.fillRect(-4, y, W + 8, 1)
    }
    if (scene && artOf(this.g.p, this.sceneOf(kind))?.pads) {
      // The opponent's half and yours slide apart on wider screens; the last column of each fills in between.
      const cut = Math.min(105, scene.width - 1), top = field - 112, dy = Math.round(W * 0.27) - 64, dx = Math.round(W * 0.73) - 176, h = Math.min(112, scene.height), w = Math.min(240, scene.width) - cut
      if (top > 0) c.drawImage(scene, cut, 0, 1, 1, -4, 0, W + 8, top)
      c.drawImage(scene, cut, 0, 1, h, -4, top, W + 8, h)
      c.drawImage(scene, 0, 0, cut, h, dy, top, cut, h)
      c.drawImage(scene, cut, 0, w, h, cut + dx, top, w, h)
    } else if (scene) {
      // Fills the space whatever its shape, keeping the middle.
      const k = Math.max(W / scene.width, field / scene.height), w = W / k, h = field / k
      c.drawImage(scene, (scene.width - w) / 2, (scene.height - h) / 2, w, h, -4, 0, W + 8, field)
    }
    if (this.g.sunlit) multiply(c, W + 8, field, lightAt(dayTime(this.g.s)))
    const spots = (this.session?.double ? [0, 1] : [0]) as number[]
    if (!scene) for (const w of ['foe', 'you'] as const) {
      const [x, y] = this.session?.double ? [Math.round(W * (w === 'foe' ? 0.73 : 0.27)), this.spot(w, 1)[1]] : this.spot(w), rx = (w === 'foe' ? 46 : 58) + (this.session?.double ? 22 : 0), ry = w === 'foe' ? 11 : 13
      const cy = w === 'foe' ? y - 5 : y - 1
      for (const [k, col] of [[1, look.pad[0]], [0.88, look.pad[1]]] as const) {
        c.fillStyle = col
        for (let j = -ry; j <= ry; j++) { const half = Math.round(rx * k * Math.sqrt(Math.max(0, 1 - (j / (ry * k)) ** 2))); if (half) c.fillRect(x - half, cy + j, half * 2, 1) }
      }
    }
    for (const p of this.portraits) { const i = this.g.images.get(p.path); if (i) c.drawImage(i, Math.round(p.x), Math.round(field * 0.57) - i.height) }
    if (this.stage) this.fx.under(c, 2)
    for (const n of spots) this.sprite('foe', n)
    if (this.ball) this.drawBall()
    if (this.stage) this.fx.under(c, 1)
    for (const n of [...spots].reverse()) this.sprite('you', n)
    this.sparks = this.sparks.filter((s) => s.life-- > 0)
    for (const s of this.sparks) { c.fillStyle = s.color; c.fillRect(Math.round(s.x), Math.round(s.y), s.size, s.size); s.x += s.vx; s.y += s.vy; s.vy += s.g }
    if (this.stage) this.fx.draw(c, this.stage)
    const sky = this.session?.weather
    if (sky) drawWeather(c, W, field, sky, this.g.ticks)
    c.restore()
    if (this.session?.double) for (const n of spots) {
      if (this.foe[n].shown) this.box(this.foe[n], 3, 2 + n * 29, 100, false)
      if (this.you[n].shown) this.box(this.you[n], W - 103, field - 60 + n * 29, 100, false)
    } else {
      if (this.foe[0].shown) this.box(this.foe[0], 6, 8, 104, false)
      if (this.you[0].shown) this.box(this.you[0], W - 114, H - 48 - 43, 110, true)
    }
    if (this.g.p.look?.style) { c.fillStyle = '#181c24'; c.fillRect(0, H - 48, W, 48) }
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

  /** One of the Pokémon again, about its middle, for moves that copy it. */
  private twin(c: CanvasRenderingContext2D, w: Who, slot: number) {
    const f = this.f(w, slot)
    if (!f.shown || !f.mon) return
    const s = this.g.p.species[f.look || f.mon.species].sprites, path = w === 'you' ? (f.mon.shiny && s.shinyBack) || s.back : (f.mon.shiny && s.shinyFront) || s.front, img = this.g.images.get(path) ?? this.g.images.get(s.front)
    if (!img) return
    const { w: iw, h: ih } = frameOf(img)
    c.drawImage(img, 0, 0, iw, ih, -Math.round(iw / 2), 32 - Math.min(ih, this.g.images.baseline(this.g.images.get(path) ? path : s.front)), iw, ih)
  }
  private sprite(w: Who, slot: number) {
    const f = this.f(w, slot), pose = (f as Body).pose
    if (!f.shown || !f.mon || (pose && (!pose.m || !pose.alpha))) return
    const s = this.g.p.species[f.look || f.mon.species].sprites
    const path = w === 'you' ? (f.mon.shiny && s.shinyBack) || s.back : (f.mon.shiny && s.shinyFront) || s.front
    const img = this.g.images.get(path) ?? this.g.images.get(s.front)
    if (!img) return
    const c = this.g.c, [x, y] = this.spot(w, slot), aimed = this.aimed?.[0] === w && this.aimed[1] === slot
    if (aimed && this.g.ticks % 20 < 8) return
    const { w: iw, h: ih, n, across } = frameOf(img), later = this.g.p.look?.style, now = n > 2 && !fainted(f) ? Math.floor(this.g.ticks / 6) % n : 0, sx = across ? now * iw : 0, sy = across ? 0 : now * ih
    const foot = Math.min(ih, this.g.images.baseline(this.g.images.get(path) ? path : s.front))
    const size = f.scale * f.big, dw = Math.round(iw * size), dh = Math.round(ih * size)
    if (dw < 1) return
    // Without frames of their own, later games' Pokémon still breathe.
    const breath = later === 'gen5' && n < 3 && size === 1 && !fainted(f) ? Math.round(1 + Math.sin(this.g.ticks / 16 + (w === 'you' ? 2 : 0))) : 0
    const px = Math.round(x + f.dx - dw / 2), py = Math.round(y + f.dy - foot * size)
    if (later && f.dy <= 0 && f.alpha > 0.5) shade(c, x + f.dx, y - 1, Math.max(4, Math.round(dw * 0.32)), 4)
    c.save()
    // Keep a falling sprite behind the text box / its platform.
    c.beginPath(); c.rect(0, 0, this.g.W, w === 'you' ? this.g.H - 48 : y + 6); c.clip()
    if (pose) { const mx = Math.round(x + f.dx), my = Math.round(y + f.dy) - 32; c.translate(mx, my); c.transform(...pose.m!, 0, 0); c.translate(-mx, -my) }
    const alpha = f.alpha * (pose?.alpha ?? 1)
    c.globalAlpha = alpha
    c.drawImage(img, sx, sy, iw, ih, px, py + breath, dw, dh - breath)
    const tint = f.white > 0 ? { color: '#fff', much: f.white } : f.tint ?? (f.tera ? { color: f.tera, much: 0.22 + 0.1 * Math.sin(this.g.ticks / 14) } : undefined)
    if (tint) {
      const t = this.scratch
      t.width = iw; t.height = ih
      const tc = t.getContext('2d')!
      tc.drawImage(img, sx, sy, iw, ih, 0, 0, iw, ih)
      tc.globalCompositeOperation = 'source-in'; tc.fillStyle = tint.color; tc.fillRect(0, 0, iw, ih)
      c.globalAlpha = tint.much * alpha
      c.drawImage(t, px, py + breath, dw, dh - breath)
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
/** Those with nothing left hold still. */
const fainted = (f: Fighter) => f.hp <= 0
const ease = (k: number) => 1 - (1 - k) ** 3
const rnd = (n: number) => (Math.random() - 0.5) * n * 2
