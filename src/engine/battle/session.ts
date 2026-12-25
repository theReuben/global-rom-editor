/**
 * One battle, from send-out to result. Wraps the simulator and adds what a
 * single-player game needs: persistent HP and PP, EXP and levels, catching,
 * items, running and an opponent that thinks.
 *
 * It is headless: every action returns a list of events for the battle
 * screen to play back, so the whole thing can be tested without a canvas.
 */
import { Battle } from '@pkmn/sim'
import type { Item, Project, Trainer, Weather } from '../project'
import { effectId, describe, type Names } from './text'
import { GameDex } from './dex'
import { canRun, expForLevel, expGain, expProgress, MAX_LEVEL, throwBall, type Status } from './formulas'
import { evolutionFor, type Around } from '../evolution'
import type { Evolution } from '../project'
import { maxPp, monName, monStats, setLevel, type Mon } from './mon'

export type Who = 'you' | 'foe'
export type BattleEvent =
  | { t: 'msg'; text: string }
  | { t: 'send'; who: Who; index: number; hp: number; max: number; status: Status }
  | { t: 'recall'; who: Who }
  | { t: 'move'; who: Who; move: string; type: string; category: string; missed: boolean }
  | { t: 'hp'; who: Who; hp: number; max: number; hit: boolean; effect: 0 | 1 | -1 }
  | { t: 'status'; who: Who; status: Status }
  | { t: 'stat'; who: Who; up: boolean }
  /** Took on another form; `species` is one of the project's. */
  | { t: 'form'; who: Who; species: string }
  | { t: 'faint'; who: Who }
  | { t: 'exp'; index: number; from: number; to: number }
  | { t: 'level'; index: number; level: number; max: number; hp: number }
  | { t: 'learn'; index: number; move: string; needsRoom: boolean }
  | { t: 'ball'; item: string; shakes: number; caught: boolean }
  | { t: 'end'; result: Result }

export type Result = 'win' | 'lose' | 'run' | 'caught'
export type Action =
  | { kind: 'move'; slot: number; mega?: boolean }
  | { kind: 'switch'; index: number }
  | { kind: 'item'; item: string; index: number }
  | { kind: 'ball'; item: string }
  | { kind: 'run' }

export interface MoveChoice {
  id: string
  name: string
  type: string
  category: string
  pp: number | null
  maxPp: number | null
  disabled: boolean
}

export interface BattleSetup {
  party: Mon[]
  foes: Mon[]
  trainer?: Trainer | null
  /** Already going on outside; lasts all battle. */
  weather?: string
  seed?: [number, number, number, number]
  random?: () => number
}

/** What happens when a bag item is used on a party member, in or out of battle. */
export function applyItem(p: Project, item: Item, m: Mon): string | null {
  const e = item.effect
  const max = monStats(p, m).hp
  const name = monName(p, m)
  if (e.kind === 'heal') {
    const ill = !!(e.cure && m.status)
    if (m.hp <= 0 || (m.hp >= max && !ill)) return null
    const before = m.hp
    m.hp = Math.min(max, m.hp + e.hp)
    if (ill) m.status = ''
    if (m.hp === before) return `${name} is feeling better!`
    return `${name} recovered ${m.hp - before} HP!`
  }
  if (e.kind === 'cure') {
    if (!m.status || m.hp <= 0) return null
    if (e.status !== 'all' && e.status !== m.status && !(e.status === 'psn' && m.status === 'tox')) return null
    m.status = ''
    return `${name} is feeling better!`
  }
  if (e.kind === 'revive') {
    if (m.hp > 0) return null
    m.hp = Math.max(1, Math.floor((max * e.percent) / 100))
    m.status = ''
    return `${name} is back on its feet!`
  }
  return null
}

export class BattleSession {
  readonly wild: boolean
  readonly party: Mon[]
  readonly foes: Mon[]
  result: Result | null = null
  /** Party members that gained a level, for evolving afterwards. */
  readonly leveled = new Set<number>()

  /** Lasting changes of form, by side and place in the party. */
  readonly forms = new Map<string, string>()

  private battle: any
  private logPos = 0
  private runs = 0
  private fought = new Set<number>()
  private out: BattleEvent[] = []
  private random: () => number

  constructor(readonly p: Project, readonly gd: GameDex, readonly setup: BattleSetup) {
    this.party = setup.party
    this.foes = setup.foes
    this.wild = !setup.trainer
    this.random = setup.random ?? Math.random
    const seed = setup.seed ?? [0, 0, 0, 0].map(() => Math.floor(this.random() * 65536))
    this.battle = new Battle({ formatid: gd.format.id, format: gd.format, seed: seed.join(',') as any }, gd.dex)
    // Lets Pokémon that Mega Evolve by knowing a move do so in every generation.
    this.battle.ruleTable.set('+tag:past', '')
    const lead = this.party.findIndex((m) => m.hp > 0)
    if (lead < 0) throw new Error('No Pokémon able to battle')
    const order = [lead, ...this.party.map((_, i) => i).filter((i) => i !== lead)]
    this.battle.setPlayer('p1', { name: 'You', team: order.map((i) => this.set(this.party[i], `m${i}`)) })
    for (const i of order) this.prime(this.sim('you', i), this.party[i])
    // Adding the second side starts the battle.
    this.battle.setPlayer('p2', { name: 'Foe', team: this.foes.map((m, i) => this.set(m, `f${i}`)) })
  }

  /* ------------------------------------------------------------ reading */

  private side(who: Who) { return this.battle.sides[who === 'you' ? 0 : 1] }
  private sim(who: Who, i: number) {
    const key = (who === 'you' ? 'm' : 'f') + i
    return this.side(who).pokemon.find((x: any) => x.name === key)
  }
  private activeSim(who: Who) { return this.side(who).active[0] }
  activeIndex(who: Who): number {
    const a = this.activeSim(who) ?? this.side(who).pokemon[0]
    return Number(a.name.slice(1))
  }
  active(who: Who): Mon { return (who === 'you' ? this.party : this.foes)[this.activeIndex(who)] }

  /** What the player has to do next. */
  get waiting(): 'action' | 'switch' | 'over' {
    if (this.result) return 'over'
    return this.battle.requestState === 'switch' ? 'switch' : 'action'
  }

  /** What the sky is doing, for the picture. */
  get weather(): Weather | null {
    return ({ raindance: 'rain', primordialsea: 'storm', sunnyday: 'sun', desolateland: 'sun', sandstorm: 'sandstorm', hail: 'snow', snowscape: 'snow', snow: 'snow' } as Record<string, Weather>)[this.battle.field.weather] ?? null
  }

  moves(): MoveChoice[] {
    const req = this.side('you').activeRequest?.active?.[0]
    return (req?.moves ?? []).map((m: any) => {
      const i = this.gd.move(m.id)
      return { id: m.id, name: i.name, type: i.type, category: i.category, pp: m.pp ?? null, maxPp: m.maxpp ?? null, disabled: !!m.disabled }
    })
  }
  /** Could the Pokémon out now Mega Evolve this turn? */
  get canMega(): boolean { return !!this.side('you').activeRequest?.active?.[0]?.canMegaEvo }
  get trapped(): boolean {
    const a = this.side('you').activeRequest?.active?.[0]
    return !!(a?.trapped || a?.maybeTrapped)
  }
  /** Revival Blessing asks for a fainted Pokémon instead of a healthy one. */
  get reviving(): boolean {
    return this.battle.requestState === 'switch' && !!this.side('you').slotConditions[0]?.revivalblessing
  }
  canSwitchTo(i: number): boolean {
    if (this.reviving) return !!this.party[i] && this.party[i].hp <= 0
    return this.party[i]?.hp > 0 && i !== this.activeIndex('you')
  }

  /* ------------------------------------------------------------- acting */

  /** Opening events; call once before the first action. */
  start(): BattleEvent[] {
    return this.collect(() => {
      this.fought.add(this.activeIndex('you'))
      // An ability that brought its own weather has already won.
      const { weather } = this.setup, id = weather === 'hail' && this.p.rules.mechanics >= 9 ? 'snowscape' : weather
      if (id && !this.battle.field.weather && this.battle.field.setWeather(id, this.activeSim('foe'))) delete this.battle.field.weatherState.duration
    })
  }

  act(a: Action): BattleEvent[] {
    if (this.result) return []
    return this.collect(() => {
      switch (a.kind) {
        case 'move': {
          const m = this.moves()[a.slot]
          if (m?.pp === 0) return this.msg("There's no PP left for this move!")
          if (m?.disabled) return this.msg(`${m.name} can't be used right now!`)
          return this.chooseMine(`move ${a.slot + 1}${a.mega && this.canMega ? ' mega' : ''}`)
        }
        case 'switch': {
          const sim = this.sim('you', a.index)
          return this.chooseMine(`switch ${this.side('you').pokemon.indexOf(sim) + 1}`)
        }
        case 'run': return this.run()
        case 'ball': return this.throw(a.item)
        case 'item': return this.useItem(a.item, a.index)
      }
    })
  }

  /** Answer to a 'learn' event that needed room; slot null = don't learn. */
  learn(index: number, move: string, slot: number | null): BattleEvent[] {
    return this.collect(() => {
      const m = this.party[index]
      if (slot === null) return this.msg(`${monName(this.p, m)} did not learn ${this.gd.move(move).name}.`)
      const old = m.moves[slot]?.id
      m.moves[slot] = { id: move, pp: this.gd.ppOf(move) }
      if (old) this.msg(`${monName(this.p, m)} forgot ${this.gd.move(old).name}…`)
      this.msg(`…and learned ${this.gd.move(move).name}!`)
      this.simMove(index, slot, move)
    })
  }

  /** Species a party member should become now that the battle is over. */
  evolutions(around: Around = {}): { index: number; evo: Evolution }[] {
    if (this.result === 'lose') return []
    return [...this.leveled].flatMap((index) => {
      const m = this.party[index]
      const evo = m.hp > 0 ? evolutionFor(this.p, m, { party: this.party, ...around }, (id) => this.gd.move(id).type) : null
      return evo ? [{ index, evo }] : []
    })
  }

  private collect(f: () => void): BattleEvent[] {
    this.out = []
    f()
    if (!this.result) this.advance()
    this.sync()
    return this.out
  }
  private msg(text: string) { this.out.push({ t: 'msg', text }) }

  private chooseMine(choice: string) {
    if (!this.battle.choose('p1', choice)) {
      this.msg(this.trapped ? `${monName(this.p, this.active('you'))} can't be called back!` : "You can't do that right now.")
      return
    }
    if (this.battle.requestState && !this.side('foe').isChoiceDone()) this.chooseFoe()
  }

  /** Lets the foe move while the player's turn went on something else. */
  private skipMyTurn() {
    const s = this.side('you')
    s.clearChoice()
    s.choice.actions = [{ choice: 'pass' }]
    this.chooseFoe()
  }

  private chooseFoe() {
    const s = this.side('foe')
    const c = this.battle.requestState === 'switch' ? this.foeSwitch() : this.foeMove()
    if (!this.battle.choose('p2', c)) { s.clearChoice(); s.autoChoose(); if (this.battle.allChoicesDone()) this.battle.commitChoices() }
  }

  /** Runs any step that needs nothing from the player, like the foe sending out its next Pokémon. */
  private advance() {
    for (let guard = 0; guard < 20; guard++) {
      this.drain()
      if (this.result) return
      if (this.battle.ended) return this.finish(this.battle.winner === 'You' ? 'win' : 'lose')
      const mine = this.side('you'), foe = this.side('foe')
      if (!this.battle.requestState) return
      if (!mine.isChoiceDone() || foe.isChoiceDone()) return
      this.chooseFoe()
    }
  }

  private finish(result: Result) {
    this.result = result
    this.out.push({ t: 'end', result })
  }

  private run() {
    if (!this.wild) return this.msg("You can't run from a trainer battle!")
    if (this.trapped && this.active('you').ability !== 'runaway') return this.msg("You can't get away!")
    const speed = (w: Who) => this.activeSim(w).getActionSpeed()
    if (this.active('you').ability === 'runaway' || canRun(speed('you'), speed('foe'), this.runs++, this.random)) {
      this.msg('Got away safely!')
      return this.finish('run')
    }
    this.msg("Couldn't get away!")
    this.skipMyTurn()
  }

  private throw(id: string) {
    const item = this.p.items[id]
    if (!this.wild) return this.msg("You can't catch someone else's Pokémon!")
    if (item?.effect.kind !== 'ball') return
    const foe = this.active('foe')
    const shakes = throwBall(
      { catchRate: this.p.species[foe.species].catchRate, bonus: item.effect.bonus, hp: foe.hp, maxHp: monStats(this.p, foe).hp, status: foe.status, mechanics: this.p.rules.mechanics },
      this.random,
    )
    this.out.push({ t: 'ball', item: id, shakes: Math.min(3, shakes), caught: shakes === 4 })
    if (shakes === 4) {
      this.msg(`Gotcha! ${this.p.species[foe.species].name} was caught!`)
      return this.finish('caught')
    }
    this.msg(['Oh no! It broke free!', 'Aww! It appeared to be caught!', 'Aargh! Almost had it!', 'Shoot! It was so close, too!'][shakes])
    this.skipMyTurn()
  }

  /** Would using this on the battler out now change anything? */
  boosts(id: string): boolean {
    const e = this.p.items[id]?.effect, s = this.activeSim('you')
    if (e?.kind !== 'boost' || !s || s.fainted) return false
    return e.stat === 'crit' ? !s.volatiles.focusenergy : s.boosts[e.stat] < 6
  }

  private useItem(id: string, index: number) {
    const e = this.p.items[id].effect
    if (e.kind === 'flee') {
      if (!this.wild) return this.msg("You can't run from a trainer battle!")
      this.msg('Got away safely!')
      return this.finish('run')
    }
    if (e.kind === 'boost') {
      if (!this.boosts(id)) return this.msg("It won't have any effect.")
      const s = this.activeSim('you')
      if (e.stat === 'crit') s.addVolatile('focusenergy')
      else this.battle.boost({ [e.stat]: e.stages }, s, s, null)
      return this.skipMyTurn()
    }
    const m = this.party[index]
    const wasDown = m.hp <= 0
    const text = applyItem(this.p, this.p.items[id], m)
    if (!text) return this.msg("It won't have any effect.")
    const s = this.sim('you', index)
    if (wasDown) { s.fainted = false; s.faintQueued = false; this.side('you').pokemonLeft++ }
    s.hp = m.hp
    if (s.status && !m.status) { s.status = ''; s.statusState = this.battle.initEffectState({ id: '', target: s }) }
    if (index === this.activeIndex('you')) {
      this.out.push({ t: 'hp', who: 'you', hp: m.hp, max: s.maxhp, hit: false, effect: 0 }, { t: 'status', who: 'you', status: m.status })
    }
    this.msg(text)
    this.skipMyTurn()
  }

  /* -------------------------------------------------- the opponent's mind */

  private foeMove(): string {
    const mega = this.side('foe').activeRequest?.active?.[0]?.canMegaEvo && !this.wild ? ' mega' : ''
    return this.foePick() + mega
  }
  private foePick(): string {
    const req = this.side('foe').activeRequest?.active?.[0]
    const moves: { m: any; i: number }[] = (req?.moves ?? []).map((m: any, i: number) => ({ m, i })).filter(({ m }: any) => !m.disabled && m.pp !== 0)
    if (!moves.length) return 'move 1'
    const skill = this.setup.trainer?.skill ?? 'easy'
    if (skill === 'easy') return `move ${moves[Math.floor(this.random() * moves.length)].i + 1}`
    const me = this.activeSim('foe'), you = this.activeSim('you')
    const scored = moves.map(({ m, i }) => {
      const info = this.gd.move(m.id)
      let score: number
      if (info.category === 'Status') {
        const setup = me.hp > me.maxhp * 0.6 && this.battle.turn <= 3
        score = you.status && this.gd.dex.moves.get(m.id).status ? 0 : setup ? 55 : 12
      } else {
        const eff = this.gd.effectiveness(info.type, you.getTypes())
        const ratio = info.category === 'Physical' ? me.storedStats.atk / you.storedStats.def : me.storedStats.spa / you.storedStats.spd
        score = (info.power || 50) * eff * (me.hasType(info.type) ? 1.5 : 1) * ((info.accuracy || 100) / 100) * Math.min(2, ratio)
      }
      return { i, score: score * (skill === 'smart' ? 0.95 + this.random() * 0.1 : 0.6 + this.random() * 0.8) }
    })
    return `move ${scored.sort((a, b) => b.score - a.score)[0].i + 1}`
  }

  private foeSwitch(): string {
    const team = this.side('foe').pokemon
    const you = this.activeSim('you')
    const options = team.map((x: any, i: number) => ({ x, i })).filter(({ x }: any) => !x.fainted && !x.isActive)
    if (this.setup.trainer?.skill === 'smart' && you)
      options.sort((a: any, b: any) => this.matchup(b.x, you) - this.matchup(a.x, you))
    return options.length ? `switch ${options[0].i + 1}` : 'pass'
  }
  private matchup(x: any, against: any) {
    return Math.max(...x.getTypes().map((t: string) => this.gd.effectiveness(t, against.getTypes()))) -
      Math.max(...against.getTypes().map((t: string) => this.gd.effectiveness(t, x.getTypes())))
  }

  /* ------------------------------------------------- simulator plumbing */

  private set(m: Mon, key: string) {
    const held = this.p.items[m.item]?.effect
    return {
      name: key, species: this.gd.dex.species.get(m.species).name, level: m.level,
      ability: this.gd.dex.abilities.get(m.ability).name || 'No Ability',
      item: held?.kind === 'mega' ? this.gd.stoneId(m.item) : held?.kind === 'held' || held?.kind === 'evolve' ? (held.as ?? '') : '',
      moves: m.moves.map((x) => x.id), nature: m.nature, gender: m.gender,
      evs: { ...m.evs }, ivs: { ...m.ivs }, shiny: m.shiny, happiness: m.friendship,
    }
  }

  private prime(s: any, m: Mon) {
    s.hp = Math.min(m.hp, s.maxhp)
    s.baseMoveSlots.forEach((slot: any, i: number) => {
      slot.maxpp = maxPp(this.gd.ppOf, m.moves[i])
      slot.pp = m.moves[i].pp
    })
    s.moveSlots = s.baseMoveSlots.slice()
    if (m.hp <= 0) { s.fainted = true; s.side.pokemonLeft--; return }
    if (m.status) {
      s.status = m.status
      s.statusState = this.battle.initEffectState({ id: m.status, target: s })
      if (m.status === 'slp') s.statusState.time = s.statusState.startTime = 2 + Math.floor(this.random() * 3)
      if (m.status === 'tox') s.statusState.stage = 0
    }
  }

  private sync() {
    for (const who of ['you', 'foe'] as const)
      (who === 'you' ? this.party : this.foes).forEach((m, i) => {
        const s = this.sim(who, i)
        m.hp = Math.max(0, s.hp)
        m.status = m.hp > 0 ? s.status : ''
        if (who === 'foe') return
        for (const slot of s.baseMoveSlots) {
          const mv = m.moves.find((x) => x.id === slot.id)
          if (mv) mv.pp = Math.min(slot.pp, maxPp(this.gd.ppOf, mv))
        }
        const held = this.p.items[m.item]?.effect
        if ((held?.kind === 'held' || held?.kind === 'evolve') && held.as && !s.item && s.lastItem === effectId(held.as)) m.item = ''
      })
  }

  private simMove(index: number, slot: number, move: string) {
    const s = this.sim('you', index)
    const d = this.gd.dex.moves.get(move)
    const entry = { move: d.name, id: d.id, pp: this.gd.ppOf(move), maxpp: this.gd.ppOf(move), target: d.target, disabled: false, disabledSource: '', used: false }
    const transformed = s.transformed
    s.baseMoveSlots[slot] = entry
    if (!transformed) s.moveSlots = s.baseMoveSlots.slice()
    // The list of choices was drawn up before the move was learned.
    const req = this.side('you').activeRequest
    if (req?.active && index === this.activeIndex('you') && this.battle.requestState === 'move') req.active[0] = s.getMoveRequestData()
  }

  private names: Names = {
    mon: (ident) => {
      const m = /^p([12])\w?: [mf](\d+)/.exec(ident)
      if (!m) return ident
      if (m[1] === '1') return monName(this.p, this.party[+m[2]])
      return (this.wild ? 'the wild ' : 'the foe’s ') + monName(this.p, this.foes[+m[2]])
    },
    move: (name) => (name ? this.gd.move(effectId(name)).name : ''),
  }

  private drain() {
    const log: string[] = this.battle.log
    let effect: 0 | 1 | -1 = 0
    while (this.logPos < log.length) {
      let raw = log[this.logPos++]
      // Split lines come as an exact version followed by a public one.
      if (raw.startsWith('|split|')) { raw = log[this.logPos]; this.logPos += 2 }
      const parts = raw.split('|').slice(1)
      const kw: Record<string, string> = {}
      const line: string[] = []
      for (const part of parts) {
        const k = /^\[(\w+)\] ?(.*)$/.exec(part)
        if (k) kw[k[1].toLowerCase()] = k[2]
        else line.push(part)
      }
      const [cmd, ident] = line
      const who: Who = ident?.startsWith('p1') ? 'you' : 'foe'
      const hpOf = (s: string) => {
        const [frac, status = ''] = s.split(' ')
        const [hp, max] = frac.split('/').map(Number)
        return { hp, max: max || this.activeSim(who)?.maxhp || 1, status: (status === 'fnt' ? '' : status) as Status }
      }
      switch (cmd) {
        case 'switch':
        case 'drag': {
          const index = Number(/[mf](\d+)/.exec(ident)![1])
          const name = who === 'you' ? monName(this.p, this.party[index]) : monName(this.p, this.foes[index])
          if (who === 'you') { this.fought.add(index); this.msg(cmd === 'drag' ? `${name} was dragged out!` : `Go! ${name}!`) }
          else {
            this.fought = new Set([this.activeIndex('you')])
            this.msg(this.wild ? `A wild ${name} appeared!` : `${this.setup.trainer!.title} ${this.setup.trainer!.name} sent out ${name}!`.trim())
          }
          this.out.push({ t: 'send', who, index, ...hpOf(line[3]) })
          break
        }
        case 'move': {
          const mv = this.gd.move(effectId(line[2]))
          this.msg(`${cap(this.names.mon(ident))} used ${mv.name}!`)
          this.out.push({ t: 'move', who, move: mv.id, type: mv.type, category: mv.category, missed: 'miss' in kw || 'notarget' in kw })
          break
        }
        case '-supereffective': effect = 1; this.pendingEffect = 'supereffective'; break
        case '-resisted': effect = -1; this.pendingEffect = 'resisted'; break
        case '-damage':
        case '-heal':
        case '-sethp': {
          const h = hpOf(line[2])
          const text = describe(line, kw, this.names)
          if (cmd === '-damage' && kw.from && text) this.msg(text)
          this.out.push({ t: 'hp', who, hp: h.hp, max: h.max, hit: cmd === '-damage', effect })
          if (cmd !== '-damage' && text) this.msg(text)
          if (this.pendingEffect) this.msg(describe(['-' + this.pendingEffect, ident], {}, this.names)!)
          this.pendingEffect = null
          effect = 0
          break
        }
        // A lasting change, and one that ends on leaving battle.
        case 'detailschange':
        case '-formechange': {
          const id = effectId(line[2].split(',')[0])
          if (!this.p.species[id]) break
          if (cmd === 'detailschange') this.forms.set(who + /[mf](\d+)/.exec(ident)![1], id)
          this.out.push({ t: 'form', who, species: id })
          break
        }
        case '-transform':
          this.out.push({ t: 'form', who, species: this.forms.get(`${who === 'you' ? 'foe' : 'you'}${this.activeIndex(who === 'you' ? 'foe' : 'you')}`) ?? this.active(who === 'you' ? 'foe' : 'you').species })
          this.say(line, kw)
          break
        case '-mega': this.msg(`${cap(this.names.mon(ident))} Mega Evolved!`); break
        case '-status':
        case '-curestatus':
          if (/^p[12]a: /.test(ident)) this.out.push({ t: 'status', who, status: cmd === '-status' ? (line[2] as Status) : '' })
          this.say(line, kw)
          break
        case '-boost':
        case '-unboost':
          if (Number(line[3]) > 0) this.out.push({ t: 'stat', who, up: cmd === '-boost' })
          this.say(line, kw)
          break
        case 'faint':
          this.out.push({ t: 'faint', who })
          this.msg(`${cap(this.names.mon(ident))} fainted!`)
          if (who === 'foe') this.award(Number(/f(\d+)/.exec(ident)![1]))
          break
        default:
          this.say(line, kw)
      }
    }
  }
  private pendingEffect: 'supereffective' | 'resisted' | null = null

  private say(line: string[], kw: Record<string, string>) {
    const text = describe(line, kw, this.names)
    if (text) for (const part of text.split('\n')) if (part.trim()) this.msg(cap(part.trim()))
  }

  private award(foeIndex: number) {
    const foe = this.foes[foeIndex]
    const base = this.p.species[foe.species].expYield
    const alive = (i: number) => this.sim('you', i).hp > 0
    const fighters = [...this.fought].filter(alive)
    const shared = this.p.rules.sharedExp
    this.party.forEach((m, i) => {
      if (!alive(i) || m.level >= MAX_LEVEL) return
      const took = fighters.includes(i)
      if (!took && !shared) return
      const full = expGain(base, foe.level, !this.wild, shared ? 1 : fighters.length)
      this.giveExp(i, took ? full : Math.max(1, Math.floor(full / 2)))
    })
    this.fought = new Set([this.activeIndex('you')])
  }

  private giveExp(i: number, amount: number) {
    const m = this.party[i]
    const s = this.p.species[m.species]
    this.msg(`${monName(this.p, m)} gained ${amount} EXP. Points!`)
    let left = Math.min(amount, expForLevel(s.growth, MAX_LEVEL) - m.exp)
    const sim = this.sim('you', i)
    m.hp = sim.hp
    while (left > 0) {
      const need = expForLevel(s.growth, m.level + 1) - m.exp
      const from = expProgress(s.growth, m.exp)
      const add = Math.min(need, left)
      m.exp += add
      left -= add
      const up = add === need
      this.out.push({ t: 'exp', index: i, from, to: up ? 1 : expProgress(s.growth, m.exp) })
      if (!up) break
      setLevel(this.p, m, m.level + 1)
      this.leveled.add(i)
      const stats = monStats(this.p, m)
      sim.level = sim.set.level = m.level
      sim.baseMaxhp = sim.maxhp = stats.hp
      sim.hp = m.hp
      const now = this.forms.has(`you${i}`) ? monStats(this.p, { ...m, species: this.forms.get(`you${i}`)! }) : stats
      if (!sim.transformed)
        for (const k of ['atk', 'def', 'spa', 'spd', 'spe'] as const) sim.baseStoredStats[k] = sim.storedStats[k] = now[k]
      sim.speed = sim.storedStats.spe
      this.out.push({ t: 'level', index: i, level: m.level, max: stats.hp, hp: m.hp })
      this.msg(`${monName(this.p, m)} grew to Lv. ${m.level}!`)
      for (const l of s.learnset) {
        if (l.level !== m.level || m.moves.some((x) => x.id === l.move)) continue
        const room = m.moves.length < 4
        if (room) {
          m.moves.push({ id: l.move, pp: this.gd.ppOf(l.move) })
          this.simMove(i, m.moves.length - 1, l.move)
          this.msg(`${monName(this.p, m)} learned ${this.gd.move(l.move).name}!`)
        }
        this.out.push({ t: 'learn', index: i, move: l.move, needsRoom: !room })
      }
      if (m.level >= MAX_LEVEL) break
    }
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
