/** Plays story events: one step of a script after another. */
import { call, television } from './phone'
import { healMon, idOf, monName, type Mon } from './battle/mon'
import { blend, contest, crush, painting, roulette, slots } from './attractions'
import { HATCH } from './nursery'
import { RUN, WALK, type Game } from './game'
import { MAP_MUSIC, type Block, type Dir, type MoveStep } from './project'
import { addItem, amountOf, front, holds, obtain } from './state'
import type { Entity } from './world'

export class Events {
  /** Set to leave every script that is running. */
  ended = false
  /** Which sign, person or trigger this started from. */
  source = ''
  private depth = 0
  /** The map this started on, whose people it means. */
  private home = ''
  constructor(private g: Game) {}

  async run(blocks: Block[], self: Entity | null) {
    const { g } = this
    this.ended = false
    // One that starts while others are walking waits only for its own.
    const { home, walking } = this
    this.home = g.s.map
    this.walking = []
    this.depth++
    try { await this.exec(blocks, self); await this.settle() } finally {
      this.ended = false
      this.home = home
      this.walking = walking
      // However a script ends, the player gets the screen back.
      if (!--this.depth) { g.s.chosen = undefined; await g.clearStage(); if (this.crossed) { this.crossed = false; g.arrive() } }
    }
  }

  /** Everyone who is walking while the event goes on. */
  private walking: Promise<void>[] = []
  private travellers = new Set<Entity>()
  private crossed = false
  private async settle() { const all = this.walking; this.walking = []; await Promise.all(all) }
  private async walk(e: Entity, steps: MoveStep[], through: boolean) {
    const { g } = this, { world } = g
    this.travellers.add(e)
    try {
    for (const step of steps) {
      const [a, b] = step.split(' ') as [string, Dir | undefined], d = b ?? (a as Dir)
      if (step === 'wait') await g.wait(8)
      else if (step === 'hide' || step === 'show') { e.hidden = step === 'hide'; if (!e.hidden && e.obj) e.shown = true }
      else if (step === 'hop') { e.mv = { dx: 0, dy: 0, t: 0, total: WALK, hop: true }; await g.settle(e) }
      else if (a === 'look') { e.dir = d; await g.wait(4) }
      else {
        const frames = a === 'fast' ? RUN : a === 'slow' ? WALK * 2 : WALK
        e.dir = d
        const next = through ? 'ok' : world.tryStep(e, d).kind
        if (next !== 'ok' && next !== 'cross') { await g.wait(8); continue }
        if (a === 'jump') { world.begin(e, d, WALK, true, 1); g.sound.play('hop') } else world.begin(e, d, frames)
        await g.settle(e)
        if (e === world.player && world.crossOver(this.travellers)) { this.crossed = true; g.sync(); await g.prepare() }
      }
    }
    } finally { this.travellers.delete(e) }
    g.sync()
  }
  private who(id: string, self: Entity | null): Entity | null {
    if (id === 'player') return this.g.world.player
    if (id === 'self' || !id) return self
    return this.g.world.someone(id, this.home)
  }

  /** The people who help with moves and names. */
  private async moves(how: 'remember' | 'forget' | 'rename', cost = '') {
    const { g } = this, { ui, s, p } = g
    if (!s.party.some((m) => m.egg === undefined)) return ui.say("You don't have a Pokémon with you.")
    if (cost && p.items[cost] && !s.bag[cost]) return ui.say(`You need a ${p.items[cost].name} for that.`)
    const could = (m: Mon) => { const l = p.species[m.species].learnset.filter((x) => x.level <= m.level).map((x) => x.move); return [...new Set(l)].filter((x) => !m.moves.some((y) => y.id === x)) }
    const i = await ui.party({ title: how === 'rename' ? 'Rename which Pokémon?' : how === 'forget' ? 'Who should forget a move?' : 'Who should remember a move?', ok: (m) => m.egg === undefined && (how === 'rename' || (how === 'forget' ? m.moves.length > 1 : could(m).length > 0)) })
    if (i < 0) return
    const m = s.party[i]
    const paid = () => { if (cost && p.items[cost]) addItem(s, cost, -1) }
    if (how === 'rename') { await g.rename(m); return paid() }
    const list = how === 'forget' ? m.moves.map((x) => x.id) : could(m)
    const k = await ui.choose(list.map((x) => g.gd.move(x).name), { rows: 7, y: 8, x: g.W - 150, w: 142, right: list.map((x) => { const pw = g.gd.move(x).power; return pw ? String(pw) : '' }) })
    if (k < 0) return
    if (how === 'remember') { if (await g.learn(m, list[k])) paid(); return }
    const name = g.gd.move(list[k]).name
    if (!(await ui.ask(`Should ${monName(p, m)} forget ${name}?`))) return
    m.moves.splice(k, 1)
    paid()
    g.sound.play('item')
    await ui.say(`${monName(p, m)} forgot ${name}.`)
  }

  private async exec(blocks: Block[], self: Entity | null): Promise<void> {
    for (const b of blocks) {
      if (this.ended) return
      await this.step(b, self)
    }
  }

  private async step(b: Block, self: Entity | null): Promise<unknown> {
    const { g } = this, { s, p, ui, world, sound } = g
    switch (b.t) {
      case 'say': return ui.say(b.text, { name: b.name })
      case 'ask': return this.exec((await ui.ask(b.text)) ? b.yes : b.no, self)
      case 'choose': {
        if (!b.options.length) return ui.say(b.text)
        if (b.text) await ui.say(b.text, { hold: true })
        const labels = b.options.map((o) => g.fill(o.label) || '…')
        const i = await ui.choose(labels, { above: g.H - 50, cancel: false, rows: 6 })
        ui.drop()
        return this.exec(b.options[i].then, self)
      }
      case 'if': return this.exec(holds(s, b.cond) ? b.then : b.else, self)
      case 'random': return this.exec(g.random() * 100 < b.percent ? b.then : b.else, self)
      case 'shared': {
        const e = p.events?.[b.id]
        // Lets the screen refresh, so an event that calls itself can't hang the game.
        await g.frame()
        return e && this.exec(e.script, self)
      }
      case 'switch': s.switches[b.id] = b.on; return
      case 'var': { const n = b.of ? amountOf(s, b.of) : b.from ? (s.vars[b.from] ?? 0) : b.value; s.vars[b.id] = b.op === 'random' ? Math.floor(g.random() * Math.max(1, n)) : b.op === 'set' ? n : (s.vars[b.id] ?? 0) + n; return }
      case 'typeText': {
        const word = await ui.typeName(b.text || 'What will you write?', g.fill(b.id ? s.texts[b.id] || b.suggest : s.name), b.long ? 32 : undefined)
        if (b.id) s.texts[b.id] = word
        else s.name = word
        return
      }
      case 'word': s.texts[b.id] = g.fill(b.text); return
      case 'giveItem': return g.gain(b.any?.length ? b.any[Math.floor(g.random() * b.any.length)] : b.item, b.qty)
      case 'befriend': { const m = front(s); if (m) m.friendship = Math.max(0, Math.min(255, m.friendship + b.amount)); return }
      case 'pick': {
        const i = s.party.some((m) => m.egg === undefined) ? await ui.party({ title: g.fill(b.text) || 'Which Pokémon?', ok: (m) => m.egg === undefined }) : -1
        s.chosen = s.party[i]?.uid
        return this.exec(i < 0 ? b.else : b.then, self)
      }
      case 'offer': {
        if (b.text) await ui.say(b.text)
        const id = await ui.bag((x) => x.pocket !== 'key')
        if (!id) return this.exec(b.else, self)
        if (!b.keep) addItem(s, id, -1)
        return this.exec(b.likes.includes(id) ? b.then : b.other, self)
      }
      case 'ribbon': {
        const m = front(s), name = g.fill(b.name)
        if (!m || !name || m.ribbons?.includes(name)) return
        ;(m.ribbons ??= []).push(name)
        sound.play('caught')
        return ui.say(`${monName(p, m)} received the ${name}!`)
      }
      case 'ride': s.riding = b.on || undefined; return
      case 'seen': if (p.species[b.species]) s.seen[b.species] = true; return
      case 'clock':
        if (b.go) { s.clock = { from: s.seconds, bumps: 0 }; return }
        if (b.id) s.vars[b.id] = s.clock ? Math.floor(s.seconds - s.clock.from) : 0
        if (b.bumps) s.vars[b.bumps] = s.clock?.bumps ?? 0
        s.clock = undefined
        return
      case 'lottery': {
        const drawn = String(Math.floor(g.random() * 100000)).padStart(5, '0')
        let best = 0
        for (const m of [...s.party, ...s.box]) if (m.egg === undefined) { const n = idOf(m); let k = 0; while (k < 5 && n[4 - k] === drawn[4 - k]) k++; best = Math.max(best, k) }
        if (b.ticket) s.texts[b.ticket] = drawn
        if (b.id) s.vars[b.id] = best
        return
      }
      case 'takeItem': return addItem(s, b.item, -b.qty)
      case 'money': s.money = Math.max(0, s.money + b.amount); return
      case 'badge': {
        const badge = p.badges?.find((x) => x.id === b.id)
        if (!badge) return
        if (!b.on) { delete s.badges[b.id]; return }
        const had = s.badges[b.id]
        s.badges[b.id] = true
        if (had || b.quiet) return
        await g.images.load(badge.icon)
        const close = g.overlay(() => ui.showcase(badge.icon))
        try { sound.play('caught'); await ui.say(`{player} received the ${badge.name}!`) } finally { close() }
        return
      }
      case 'givePokemon': {
        if (!p.species[b.species]) return
        const m = g.make(b.species, b.level, { item: b.item, shiny: b.shiny })
        if (b.egg) { Object.assign(m, { egg: HATCH, item: '', hp: 0, friendship: 120 }); obtain(s, m); sound.play('item'); return ui.say('{player} received an egg! Carry it with you until it hatches.') }
        m.nickname = b.nickname ? g.fill(b.nickname) : ''
        const where = obtain(s, m)
        sound.play('caught')
        await ui.say(`{player} received ${monName(p, m)}!${where === 'box' ? ' It was sent to storage.' : ''}`)
        if (!m.nickname) await g.offerNickname(m)
        return
      }
      case 'takePokemon': {
        const i = s.party.findIndex((m) => m.species === b.species && m.egg === undefined)
        if (i >= 0) s.party.splice(i, 1)
        else { const k = s.box.findIndex((m) => m.species === b.species); if (k >= 0) s.box.splice(k, 1) }
        return
      }
      case 'friends': return g.friends()
      case 'trade': {
        const want = p.species[b.want]
        if (!want || !p.species[b.species] || !s.party.length) return this.exec(b.else, self)
        const i = await ui.party({ title: `Trade which ${want.name}?`, ok: (m) => m.species === b.want && m.egg === undefined })
        if (i < 0) return this.exec(b.else, self)
        const mine = s.party[i]
        const theirs = g.make(b.species, mine.level, {})
        theirs.nickname = g.fill(b.nickname)
        if (mine.item) addItem(s, mine.item, 1)
        s.party[i] = theirs
        s.seen[theirs.species] = s.owned[theirs.species] = true
        await ui.say(`{player} sent ${monName(p, mine)}…`, { auto: 40 })
        sound.play('caught')
        await ui.say(`…and received ${monName(p, theirs)}!`)
        return this.exec(b.then, self)
      }
      case 'teach': {
        if (!s.party.length) return
        const i = await ui.party({ title: `Teach ${g.gd.move(b.move).name} to…`, ok: (m) => m.egg === undefined && !m.moves.some((x) => x.id === b.move) && (p.species[m.species].teach?.includes(b.move) ?? true) })
        const done = i >= 0 && (await g.learn(s.party[i], b.move)) ? b.then : b.else
        return done && this.exec(done, self)
      }
      case 'moves': return this.moves(b.how, b.cost)
      case 'coins': s.coins = Math.max(0, Math.min(99999, (s.coins ?? 0) + b.amount)); return
      case 'arcade': return b.game === 'slots' ? slots(g, b.luck) : roulette(g, b.luck)
      case 'contest': return this.exec((await contest(g, b.kind, b.rank)) ? b.then : b.else, self)
      case 'blend': return blend(g)
      case 'crush': return crush(g, b.id)
      case 'painting': return painting(g, b.of)
      case 'light': return g.lighten(b.percent, b.now)
      case 'decorate': return g.decorate()
      case 'trainerBattle': return g.trainerBattle(b.trainer, b)
      case 'wildBattle': return p.species[b.species] && g.wild(b.species, b.level, { shiny: b.shiny, canLose: b.canLose, second: b.second ? { species: b.second, level: b.level } : undefined, demo: b.demo && p.species[b.demo.species] ? b.demo : undefined })
      case 'safari': s.safari = b.balls > 0 ? { balls: b.balls, steps: b.steps, then: b.then } : undefined; return
      case 'roam':
        s.roaming = (s.roaming ?? []).filter((r) => r.mon.species !== b.species)
        if (b.on && p.species[b.species]) { s.roaming.push({ mon: g.make(b.species, b.level), map: '' }); g.wander(true) }
        return
      // A maze takes over from here; what comes of it is up to its own lists.
      case 'series': if (b.shape === 'maze') { if (await g.series(b)) this.ended = true; else await this.exec(b.else, self); return } return this.exec((await g.series(b)) ? b.then : b.else, self)
      case 'fame': return g.honour()
      case 'heal':
        for (const m of s.party) healMon(p, m, g.gd.ppOf)
        if (!b.stay) s.rest = { map: s.map, x: world.player.x, y: world.player.y, dir: world.player.dir }
        sound.play('heal')
        return g.wait(56)
      case 'shop': return ui.shop(b.items, b.points)
      case 'call': return call(g, b.name, b.text)
      case 'tv': { const show = await television(g); return show ? this.exec(show, self) : undefined }
      case 'storage': return ui.storage()
      case 'nursery': return g.nursery()
      case 'every': {
        const key = b.key.startsWith('~') ? b.key : `${self?.obj ? world.key(self.obj) : this.source}#${b.key}`, last = s.timers?.[key] ?? 0, now = Date.now()
        // A clock that was set back shouldn't make anyone wait for years.
        if (last && now >= last && now - last < b.hours * 3600_000) return this.exec(b.else, self)
        ;(s.timers ??= {})[key] = now
        return this.exec(b.then, self)
      }
      case 'rest': if (p.maps[b.map]) s.rest = { map: b.map, x: b.x, y: b.y, dir: b.dir }; return
      case 'warp': return p.maps[b.map] && g.warp(b)
      case 'move': {
        const e = this.who(b.who, self)
        if (!e) return
        const going = this.walk(e, b.steps, !!b.through)
        if (!b.meanwhile) return going
        // Leaving the game stops everyone; that isn't an error.
        this.walking.push(going.catch(() => {}))
        return
      }
      case 'settle': return this.settle()
      case 'beat': if (b.on) s.beaten[b.trainer] = true; else delete s.beaten[b.trainer]; return
      case 'cry': return g.cry(b.species)
      case 'form': return world.changeForm(b.id)
      case 'tile': return world.changeTile(b.x, b.y, b.cells, b.keep)
      case 'swap':
        for (const q of b.cells) world.changeTile(q.x, q.y, (b.to ?? (world.looksLike(q.x, q.y, q.a) ? 'b' : 'a')) === 'a' ? q.a : q.b, b.keep)
        return
      case 'shift': {
        const round: Dir[] = ['up', 'right', 'down', 'left'], arrow = (x: number, y: number) => b.tiles.find((q) => q.x === x && q.y === y)?.dir
        const riders = world.entities.flatMap((e) => { const d = !e.hidden && arrow(e.x, e.y); return d ? [{ e, d, look: e.dir }] : [] })
        if (!riders.length) return
        await Promise.all(riders.map(({ e, d }) => { world.begin(e, d, WALK * 2); return g.settle(e) }))
        for (const { e, d, look } of riders) {
          const now = arrow(e.x, e.y)
          e.dir = b.turn && now ? round[(round.indexOf(look) + round.indexOf(now) - round.indexOf(d) + 8) % 4] : look
        }
        return g.sync()
      }
      case 'place': {
        const e = this.who(b.who, self)
        if (!e) return
        Object.assign(e, { x: b.x, y: b.y, dir: b.dir, mv: null })
        return g.sync()
      }
      case 'face': {
        const e = this.who(b.who, self), me = world.player
        if (!e) return
        if (b.dir !== 'player') { e.dir = b.dir; return }
        const dx = me.x - e.x, dy = me.y - e.y
        e.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
        return
      }
      case 'emote': {
        const e = this.who(b.who, self)
        if (!e) return
        e.emote = b.emote
        if (b.emote === '!') sound.play('alert')
        try { await g.wait(46) } finally { e.emote = '' }
        return
      }
      case 'vanish': {
        const e = this.who(b.who, self)
        if (!e) return
        e.shown = !b.gone
        if (e.obj && !b.brief) { const k = world.key(e.obj); if (b.gone) s.gone[k] = true; else delete s.gone[k] }
        e.hidden = b.gone
        return
      }
      case 'look': if (p.characters[b.sprite]) { await g.images.load(p.characters[b.sprite].image); s.sprite = b.sprite } return
      case 'weather': g.sky = b.kind; return
      case 'fade': return g.veil(b.to, b.ms)
      case 'shake': {
        sound.play('bump')
        const n = Math.max(1, frames(b.ms))
        try { for (let i = 0; i < n; i++) { g.stage.shake = (Math.floor(i / 2) % 2 ? 1 : -1) * Math.ceil(3 * (1 - i / n)); await g.frame() } } finally { g.stage.shake = 0 }
        return
      }
      case 'flash': for (let i = 8; i >= 0; i--) { g.stage.flash = i / 8; await g.frame() } return
      case 'camera': return g.pan(b.dx, b.dy, frames(b.ms))
      case 'picture': {
        const front = p.species[b.species]?.sprites.front ?? ''
        if (front) { await g.images.load(front); g.cry(b.species) }
        g.stage.picture = front
        return g.wait(10)
      }
      case 'wait': return g.wait(frames(b.ms))
      case 'sound': sound.play(b.id); return
      case 'music': sound.music(b.id === MAP_MUSIC ? world.map.music : b.id); return
      case 'credits': return g.finale()
      case 'end': this.ended = true
    }
  }
}
const frames = (ms: number) => Math.round((ms / 1000) * 60)
