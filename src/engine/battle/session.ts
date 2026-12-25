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
  /** `slot` is always which of the two spots on that side, in double battles. */
  | { t: 'send'; who: Who; slot: number; mon: Mon; key: string; index: number; hp: number; max: number; status: Status }
  | { t: 'recall'; who: Who; slot: number }
  | { t: 'move'; who: Who; slot: number; at: [Who, number] | null; move: string; type: string; category: string; missed: boolean }
  | { t: 'hp'; who: Who; slot: number; hp: number; max: number; hit: boolean; effect: 0 | 1 | -1 }
  | { t: 'status'; who: Who; slot: number; status: Status }
  | { t: 'stat'; who: Who; slot: number; up: boolean }
  /** Took on another form; `species` is one of the project's. */
  | { t: 'tera'; who: Who; slot: number; type: string }
  | { t: 'huge'; who: Who; slot: number; on: boolean }
  | { t: 'form'; who: Who; slot: number; species: string }
  /** The two on that side changed places. */
  | { t: 'swap'; who: Who }
  | { t: 'faint'; who: Who; slot: number }
  | { t: 'exp'; index: number; from: number; to: number }
  | { t: 'level'; index: number; level: number; max: number; hp: number }
  | { t: 'learn'; index: number; move: string; needsRoom: boolean }
  | { t: 'ball'; slot: number; item: string; shakes: number; caught: boolean }
  | { t: 'end'; result: Result }

export type Result = 'win' | 'lose' | 'run' | 'caught'
export type Action =
  /** `target`: 1 or 2 for the foe's spots, -1 or -2 for your own; only for moves that `aim`. */
  | { kind: 'move'; slot: number; power?: Power; target?: number }
  | { kind: 'switch'; index: number }
  | { kind: 'item'; item: string; index: number }
  | { kind: 'ball'; item: string }
  | { kind: 'run' }
  | { kind: 'safari'; what: 'ball' | 'bait' | 'rock' }

export interface MoveChoice {
  id: string
  name: string
  type: string
  category: string
  pp: number | null
  maxPp: number | null
  disabled: boolean
  /** In double battles: who it can be pointed at, or '' when that's not a choice. */
  aim: '' | 'any' | 'foe' | 'ally' | 'mine'
}

export interface BattleSetup {
  /** Judged after three turns, or fought by the Pokémon's own choices. */
  rule?: 'judged' | 'instinct'
  party: Mon[]
  foes: Mon[]
  trainer?: Trainer | null
  /** Two at a time, when both sides can. */
  double?: boolean
  /** A second opponent, and their Pokémon. */
  second?: { trainer: Trainer; mons: Mon[] } | null
  /** Someone fighting at your side, choosing for themselves. */
  partner?: { trainer: Trainer; mons: Mon[] } | null
  /** Already going on outside; lasts all battle. */
  weather?: string
  /** Safari rules: nobody fights, and only these balls count. */
  safari?: { balls: number }
  /** Somebody else is playing, to show how it's done: one move, then a ball that always holds. */
  demo?: { name: string; ball: string }
  /** Slips away after the first turn. */
  shy?: boolean
  /** Another person: both sides work out the same battle and swap choices. `seat` is who set it up (0) or joined (1). */
  friend?: { seat: 0 | 1 }
  /** Key items in the bag that let someone Terastallize or Dynamax. */
  powers?: string[]
  /** Nothing from the bag. */
  noItems?: boolean
  /** Wild Pokémon can't be caught. */
  sealed?: boolean
  /** Winning teaches nothing. */
  noExp?: boolean
  seed?: [number, number, number, number]
  random?: () => number
}

/** What happens when a bag item is used on a party member, in or out of battle. */
export function applyItem(p: Project, item: Item, m: Mon): string | null {
  const e = item.effect
  if (m.egg !== undefined) return null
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

/** What a Pokémon can do to itself once in a battle, and what the simulator calls it. */
export type Power = 'mega' | 'tera' | 'dynamax'
const WORD = { mega: 'mega', tera: 'terastallize', dynamax: 'dynamax' } as const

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
  /** Who has faced each foe, by its place in their team. */
  private fought = new Map<number, Set<number>>()
  readonly double: boolean
  readonly allies: Mon[]
  /** Medicine each opponent has left. */
  private bags: string[][]
  caught: Mon | null = null
  private out: BattleEvent[] = []
  private random: () => number

  constructor(readonly p: Project, readonly gd: GameDex, readonly setup: BattleSetup) {
    this.party = setup.party
    this.wild = !setup.trainer
    const healthy = this.party.filter((m) => m.hp > 0).length, foes = setup.foes.length + (setup.second?.mons.length ?? 0)
    if (!healthy) throw new Error('No Pokémon able to battle')
    this.double = !!(setup.double || setup.second || setup.partner) && foes > 1 && healthy + (setup.partner?.mons.length ?? 0) > 1
    this.allies = this.double ? (setup.partner?.mons ?? []) : []
    this.foes = [...setup.foes, ...(setup.second?.mons ?? [])]
    this.bags = [setup.trainer, setup.second?.trainer, setup.partner?.trainer].map((t) => [...(t?.items ?? [])])
    this.random = setup.random ?? Math.random
    const seed = setup.seed ?? [0, 0, 0, 0].map(() => Math.floor(this.random() * 65536))
    this.battle = new Battle({ formatid: gd.format.id, format: this.double ? { ...gd.format, gameType: 'doubles' } : gd.format, seed: seed.join(',') as any }, gd.dex)
    // Lets Pokémon that Mega Evolve by knowing a move do so in every generation.
    this.battle.ruleTable.set('+tag:past', '')
    const lead = this.party.findIndex((m) => m.hp > 0), rest = this.party.map((_, i) => i).filter((i) => i !== lead)
    // Whoever can fight goes first; a partner always takes the second spot.
    if (this.double) rest.sort((a, b) => Number(this.party[a].hp <= 0) - Number(this.party[b].hp <= 0))
    const order = [lead, ...rest].map((i) => `m${i}`)
    order.splice(1, 0, ...this.allies.map((_, i) => `a${i}`))
    const mine = () => this.battle.setPlayer(this.seat ? 'p2' : 'p1', { name: 'You', team: order.map((k) => this.set(this.monAt(k), k)) })
    if (!this.seat) mine()
    if (!setup.friend) for (const i of this.party.keys()) this.prime(this.sim('you', i), this.party[i])
    // Adding the second side starts the battle.
    const theirs = this.foes.map((_, i) => `f${i}`)
    if (setup.second && this.double) theirs.splice(1, 0, ...theirs.splice(setup.foes.length, 1))
    this.battle.setPlayer(this.seat ? 'p1' : 'p2', { name: 'Foe', team: theirs.map((k) => this.set(this.monAt(k), k)) })
    if (this.seat) mine()
  }

  /* ------------------------------------------------------------ reading */

  /** Which side of the simulator is ours. */
  private get seat(): 0 | 1 { return this.setup.friend?.seat ?? 0 }
  private whose(ident: string | undefined): Who { return ident?.startsWith(this.seat ? 'p2' : 'p1') ? 'you' : 'foe' }
  private side(who: Who) { return this.battle.sides[(who === 'you' ? 0 : 1) ^ this.seat] }
  private sim(who: Who, i: number) {
    const key = (who === 'you' ? 'm' : 'f') + i
    return this.side(who).pokemon.find((x: any) => x.name === key)
  }
  /** By the names given to the simulator: m, a or f, then the place in that team. */
  private monAt(key: string): Mon { return (key[0] === 'm' ? this.party : key[0] === 'a' ? this.allies : this.foes)[Number(key.slice(1))] }
  private activeSim(who: Who, slot = 0) { return this.side(who).active[slot] }
  private slots(who: Who): any[] { return this.side(who).active.filter((x: any) => x && !x.fainted) }
  activeIndex(who: Who, slot = 0): number {
    const a = this.activeSim(who, slot) ?? this.side(who).pokemon[slot]
    return Number(a.name.slice(1))
  }
  active(who: Who, slot = 0): Mon { return this.monAt((this.activeSim(who, slot) ?? this.side(who).pokemon[slot]).name) }
  /** Spots someone is standing in. */
  standing(who: Who): number[] { return this.side(who).active.flatMap((x: any, i: number) => (x && !x.fainted ? [i] : [])) }
  private owner(key: string): Trainer | null | undefined { return key[0] === 'a' ? this.setup.partner?.trainer : key[0] === 'f' && Number(key.slice(1)) >= this.setup.foes.length ? this.setup.second?.trainer : this.setup.trainer }

  /** Who decides for each spot on your side right now. */
  private deciders(): ('you' | 'other' | 'pass')[] {
    const s = this.side('you'), swap = this.battle.requestState === 'switch', free = (k: string) => s.pokemon.filter((x: any) => x.name[0] === k && !x.isActive && !x.fainted).length
    let mine = free('m'), theirs = free('a')
    return s.active.map((x: any, i: number) => {
      if (!x) return 'pass'
      if (!swap) return x.fainted || x.volatiles.commanding ? 'pass' : x.name[0] === 'm' ? 'you' : 'other'
      if (!x.switchFlag) return 'pass'
      if (s.slotConditions[i].revivalblessing) return x.name[0] === 'm' ? 'you' : 'other'
      const first = x.name[0] === 'm' ? mine > 0 : theirs <= 0 && mine > 0
      if (first) { mine--; return 'you' }
      if (theirs > 0) { theirs--; return 'other' }
      return 'pass'
    })
  }
  /** Spots the player has to choose for; one, except in double battles. */
  get picks(): number[] { return this.deciders().flatMap((d, i) => (d === 'you' ? [i] : [])) }

  /** What the player has to do next. */
  get waiting(): 'action' | 'switch' | 'over' {
    if (this.result) return 'over'
    return this.battle.requestState === 'switch' ? 'switch' : 'action'
  }

  /** What the sky is doing, for the picture. */
  get weather(): Weather | null {
    return ({ raindance: 'rain', primordialsea: 'storm', sunnyday: 'sun', desolateland: 'sun', sandstorm: 'sandstorm', hail: 'snow', snowscape: 'snow', snow: 'snow' } as Record<string, Weather>)[this.battle.field.weather] ?? null
  }

  moves(slot = 0): MoveChoice[] {
    const req = this.side('you').activeRequest?.active?.[slot], big = this.activeSim('you', slot)?.volatiles.dynamax && req?.maxMoves?.maxMoves
    return (req?.moves ?? []).map((m: any, k: number) => {
      const i = big?.[k] ? { ...this.gd.move(big[k].move), category: this.gd.move(m.id).category } : this.gd.move(m.id)
      return { id: m.id, name: i.name, type: i.type, category: i.category, pp: m.pp ?? null, maxPp: m.maxpp ?? null, disabled: !!m.disabled, aim: this.double ? (AIMS[m.target] ?? '') : '' }
    })
  }
  /** What the Pokémon in this spot could do to itself this turn. */
  powersAt(slot: number, who: Who = 'you'): Power[] {
    const r = this.side(who).activeRequest?.active?.[slot]
    return [...(r?.canMegaEvo ? ['mega' as const] : []), ...(r?.canTerastallize ? ['tera' as const] : []), ...(r?.canDynamax ? ['dynamax' as const] : [])]
  }
  /** What it would Terastallize to. */
  teraAt(slot: number): string { return this.activeSim('you', slot)?.teraType ?? '' }
  private trapped(slot: number): boolean {
    const a = this.side('you').activeRequest?.active?.[slot]
    return !!(a?.trapped || a?.maybeTrapped)
  }
  /** Revival Blessing asks for a fainted Pokémon instead of a healthy one. */
  revivingAt(slot: number): boolean {
    return this.battle.requestState === 'switch' && !!this.side('you').slotConditions[slot]?.revivalblessing
  }
  get reviving(): boolean { return this.revivingAt(0) }
  canSwitchTo(i: number, slot = 0): boolean {
    if (this.revivingAt(slot)) return !!this.party[i] && this.party[i].hp <= 0 && this.party[i].egg === undefined
    return this.party[i]?.hp > 0 && !this.side('you').active.some((x: any) => x?.name === `m${i}`)
  }

  /* ------------------------------------------------------------- acting */

  /** Opening events; call once before the first action. */
  start(): BattleEvent[] {
    const all = this.open()
    if (!this.setup.safari) return all
    const at = all.findIndex((e) => e.t === 'send' && e.who === 'foe')
    return [all[at], { t: 'msg', text: `A wild ${this.p.species[this.active('foe').species].name} appeared!` }]
  }
  private open(): BattleEvent[] {
    return this.collect(() => {
      // An ability that brought its own weather has already won.
      const { weather } = this.setup, id = weather === 'hail' && this.p.rules.mechanics >= 9 ? 'snowscape' : weather
      if (id && !this.battle.field.weather && this.battle.field.setWeather(id, this.activeSim('foe'))) delete this.battle.field.weatherState.duration
    })
  }

  /** What's wrong with a choice, or null when it can go ahead. */
  problem(a: Action, slot = 0): string | null {
    switch (a.kind) {
      case 'move': {
        const m = this.moves(slot)[a.slot]
        return m?.pp === 0 ? "There's no PP left for this move!" : m?.disabled ? `${m.name} can't be used right now!` : null
      }
      case 'switch': return this.battle.requestState === 'move' && this.trapped(slot) ? `${monName(this.p, this.active('you', slot))} can't be called back!` : null
      case 'run': {
        if (this.setup.friend) return null
        if (!this.wild) return "You can't run from a trainer battle!"
        return this.trapped(slot) && !this.flees(slot) ? "You can't get away!" : null
      }
      case 'safari': return this.setup.safari ? null : "That won't work here!"
      case 'ball': return !this.wild ? "You can't catch someone else's Pokémon!" : this.standing('foe').length > 1 ? "You can't aim while there are two of them!" : null
      case 'item': {
        const item = this.p.items[a.item], e = item.effect
        if (e.kind === 'flee') return this.wild ? null : "You can't run from a trainer battle!"
        return (e.kind === 'boost' ? this.boosts(a.item, slot) : applyItem(this.p, item, { ...this.party[a.index] })) ? null : "It won't have any effect."
      }
    }
  }

  /** In a double battle, one choice for each of `picks`, in order. */
  act(what: Action | Action[]): BattleEvent[] {
    if (this.result) return []
    return this.collect(() => {
      const one = Array.isArray(what) ? what[0] : what
      if (this.setup.safari) return this.stalk(one.kind === 'safari' ? one.what : 'run')
      const list = Array.isArray(what) ? what : [what], picks = this.picks
      for (const [i, a] of list.entries()) { const no = this.problem(a, picks[i]); if (no) return this.msg(no) }
      this.commit(list)
      if (this.setup.shy && !this.result) {
        this.advance()
        const it = this.activeSim('foe')
        if (!this.result && it && !it.fainted && this.waiting === 'action' && !it.trapped && !it.volatiles.partiallytrapped) { this.msg(`Wild ${this.p.species[this.active('foe').species].name} fled!`); this.finish('run') }
      }
    })
  }

  /** How easy it is to catch and to scare off; bait and rocks shift both for a few turns. */
  private nerve = { grip: 0, calm: 0, angry: 0 }
  private stalk(what: 'ball' | 'bait' | 'rock' | 'run') {
    const foe = this.active('foe'), name = this.p.species[foe.species].name, n = this.nerve, usual = Math.floor((this.p.species[foe.species].catchRate * 100) / 1275), turns = () => 2 + Math.floor(this.random() * 5)
    if (what === 'run') { this.msg('Got away safely!'); return this.finish('run') }
    n.grip ||= usual
    if (what === 'ball') {
      this.setup.safari!.balls--
      const max = monStats(this.p, foe).hp, shakes = throwBall({ catchRate: Math.floor((n.grip * 1275) / 100), bonus: 1.5, hp: max, maxHp: max, status: '', mechanics: this.p.rules.mechanics }, this.random)
      if (this.landed(foe, 0, '', shakes)) return
      if (this.setup.safari!.balls <= 0) { this.msg("That was your last ball! The safari is over."); return this.finish('run') }
    } else if (what === 'bait') {
      this.msg('You threw some bait.')
      n.calm = Math.min(6, n.calm + turns()); n.angry = 0; n.grip = Math.max(3, n.grip >> 1)
    } else {
      this.msg('You threw a rock.')
      n.angry = Math.min(6, n.angry + turns()); n.calm = 0; n.grip = Math.min(20, n.grip * 2)
    }
    // What's hard to catch is quick to leave: 1 in 5 turns, or 1 in 10.
    const flee = usual < 6 ? 20 : 10
    if (this.random() * 100 < (n.angry ? flee * 2 : n.calm ? flee / 4 : flee)) { this.msg(`Wild ${name} fled!`); return this.finish('run') }
    if (n.angry) { if (--n.angry) this.msg(`Wild ${name} is angry!`); else { n.grip = usual; this.msg(`Wild ${name} is watching carefully!`) } }
    else if (n.calm) { n.calm--; this.msg(n.calm ? `Wild ${name} is eating!` : `Wild ${name} is watching carefully!`) }
    else this.msg(`Wild ${name} is watching carefully!`)
  }

  private commit(list: Action[]) {
    const s = this.side('you'), todo = [...list], used: string[] = []
    // Bag items and running happen before anyone moves.
    const plans = this.deciders().map((d, slot) => {
      if (d !== 'you') return d === 'other' && !this.result ? this.plan('you', slot, used) : 'skip'
      const a = todo.shift()
      if (!a || this.result) return 'skip'
      if (a.kind === 'move') return `move ${a.slot + 1}${a.target && this.moves(slot)[a.slot]?.aim ? ` ${a.target}` : ''}${a.power && this.powersAt(slot).includes(a.power) ? ` ${WORD[a.power]}` : ''}`
      if (a.kind === 'switch') return `switch ${s.pokemon.indexOf(this.sim('you', a.index)) + 1}`
      if (a.kind === 'run') { if (this.run(slot)) return 'skip'; todo.length = 0; return 'skip' }
      if (a.kind === 'ball') this.throw(a.item)
      else if (a.kind === 'item') this.useItem(a.item, a.index, slot)
      return 'skip'
    })
    if (this.result) return
    if (this.setup.friend) { this.mine = plans; return }
    if (!this.tell('you', plans)) { s.clearChoice(); return this.msg("You can't do that right now.") }
    this.answer()
  }
  /* ------------------------------------------------- against a friend */

  /** What we chose, waiting to be sent; empty when nothing was asked of us. */
  mine: string[] = []
  /** Does the other person have something to choose now? */
  get theirTurn(): boolean {
    const s = this.side('foe')
    return !this.result && !!this.battle.requestState && !s.isChoiceDone() && (this.battle.requestState !== 'switch' || s.active.some((x: any) => x?.switchFlag))
  }
  /** Plays on once both have chosen. False when the other side's choice isn't a possible one. */
  both(theirs: string[]): { ok: boolean; events: BattleEvent[] } {
    let ok = true
    const events = this.collect(() => {
      const pass = (who: Who): string[] => this.side(who).active.map(() => 'skip'), usual = (x: unknown) => typeof x === 'string' && /^(skip|move [1-4]( -?[12])?( (mega|terastallize|dynamax))?|switch [1-6])$/.test(x)
      if (!this.tell('you', this.mine.length ? this.mine : pass('you'))) this.side('you').autoChoose()
      const list = this.theirTurn ? theirs : pass('foe')
      ok = list.length === this.side('foe').active.length && list.every(usual) && (!this.theirTurn || list.some((x) => x !== 'skip')) && this.tell('foe', list)
      this.mine = []
      if (!ok) { this.side('foe').clearChoice(); return }
      for (const x of this.battle.sides) x.choice.forcedSwitchesLeft = 0
      if (this.battle.allChoicesDone()) this.battle.commitChoices()
    })
    return { ok, events }
  }
  /** The same on both sides as long as they agree about the battle. */
  get sum(): string { return this.battle.sides.map((s: any): string => s.pokemon.map((x: any): string => `${x.hp}${x.status}`).join()).join('/') + this.battle.prng.getSeed() }
  /** Nobody won. */
  get tied(): boolean { return !!this.battle.ended && !this.battle.winner }
  /** One of the two stopped, or got cut off. */
  stop(result: Result, why: string): BattleEvent[] { this.out = []; this.msg(why); this.finish(result); return this.out }

  /** Passes one side's choices to the simulator, spot by spot. */
  private tell(who: Who, plans: string[]): boolean {
    const s = this.side(who)
    s.clearChoice()
    for (const [slot, plan] of plans.entries()) {
      if (s.choice.actions.length > slot) continue
      const [what, n, ...more] = plan.split(' ')
      if (what === 'skip') s.choice.actions.push({ choice: 'pass' })
      else if (what === 'switch' ? !s.chooseSwitch(n) : !this.choose(s, Number(n), more)) return false
    }
    return true
  }
  private choose(s: any, n: number, more: string[]): boolean {
    const power = more.find((x) => x in s.choice && !s.choice[x]) ?? '', b = this.battle as any, { gen } = b
    // The simulator only lets the ninth generation Terastallize; here the game's own rules have already decided.
    if (power === 'terastallize') b.gen = 9
    try { return s.chooseMove(n, Number(more.find((x) => /^-?\d+$/.test(x)) ?? 0), power) } finally { b.gen = gen }
  }
  /** Lets the foe choose, if it has to, and plays the turn. */
  private answer() {
    const s = this.side('foe')
    if (!s.isChoiceDone()) {
      const used: string[] = [], swap = this.battle.requestState === 'switch'
      let bench = s.pokemon.filter((x: any) => !x.isActive && !x.fainted).length
      const plans = s.active.map((x: any, i: number) => (!x || (swap ? !x.switchFlag || (!s.slotConditions[i].revivalblessing && bench-- <= 0) : x.fainted || x.volatiles.commanding) ? 'skip' : this.plan('foe', i, used)))
      if (!this.tell('foe', plans)) { s.clearChoice(); s.autoChoose() }
    }
    // Places left empty on purpose don't count as unfinished.
    for (const x of this.battle.sides) x.choice.forcedSwitchesLeft = 0
    if (this.battle.allChoicesDone()) this.battle.commitChoices()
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

  /** Runs any step that needs nothing from the player, like the foe sending out its next Pokémon. */
  private advance() {
    for (let guard = 0; guard < 20; guard++) {
      this.drain()
      if (this.result) return
      if (this.battle.ended) return this.finish(this.battle.winner === 'You' ? 'win' : 'lose')
      const mine = this.side('you'), foe = this.side('foe')
      if (!this.battle.requestState) return
      if (this.setup.friend) return
      if (!mine.isChoiceDone()) { if (this.picks.length) return; this.commit([]) }
      else if (foe.isChoiceDone()) return
      else this.answer()
    }
  }

  private finish(result: Result) {
    this.result = result
    this.out.push({ t: 'end', result })
  }

  /** Whether you got away; if not, the turn is spent. */
  private run(slot: number): boolean {
    const fastest = (w: Who) => Math.max(...this.slots(w).map((x) => x.getActionSpeed()))
    if (this.flees(slot) || canRun(fastest('you'), fastest('foe'), this.runs++, this.random)) {
      this.msg('Got away safely!')
      this.finish('run')
      return true
    }
    this.msg("Couldn't get away!")
    return false
  }

  private throw(id: string) {
    const item = this.p.items[id]
    if (item?.effect.kind !== 'ball') return
    const slot = this.standing('foe')[0] ?? 0, foe = this.active('foe', slot)
    const shakes = throwBall(
      { catchRate: this.p.species[foe.species].catchRate, bonus: item.effect.bonus, hp: foe.hp, maxHp: monStats(this.p, foe).hp, status: foe.status, mechanics: this.p.rules.mechanics },
      this.random,
    )
    this.landed(foe, slot, id, this.setup.demo ? 4 : shakes)
  }
  /** Whether a thrown ball holds. */
  private landed(foe: Mon, slot: number, item: string, shakes: number): boolean {
    this.out.push({ t: 'ball', slot, item, shakes: Math.min(3, shakes), caught: shakes === 4 })
    if (shakes === 4) {
      this.caught = foe
      this.msg(`Gotcha! ${this.p.species[foe.species].name} was caught!`)
      this.finish('caught')
      return true
    }
    this.msg(['Oh no! It broke free!', 'Aww! It appeared to be caught!', 'Aargh! Almost had it!', 'Shoot! It was so close, too!'][shakes])
    return false
  }

  /** Would using this on the battler out now change anything? */
  boosts(id: string, slot = 0): boolean {
    const e = this.p.items[id]?.effect, s = this.activeSim('you', slot)
    if (e?.kind !== 'boost' || !s || s.fainted) return false
    return e.stat === 'crit' ? !s.volatiles.focusenergy : s.boosts[e.stat] < 6
  }

  private useItem(id: string, index: number, slot: number) {
    const e = this.p.items[id].effect
    if (e.kind === 'flee') {
      this.msg('Got away safely!')
      return this.finish('run')
    }
    if (e.kind === 'boost') {
      const s = this.activeSim('you', slot)
      if (e.stat === 'crit') s.addVolatile('focusenergy')
      else this.battle.boost({ [e.stat]: e.stages }, s, s, null)
      return
    }
    const text = this.treat(id, this.sim('you', index))
    this.msg(text ?? "It won't have any effect.")
  }
  /** Uses medicine on someone in the battle. */
  private treat(id: string, s: any): string | null {
    const m = this.monAt(s.name), wasDown = s.hp <= 0
    m.hp = s.hp; m.status = s.hp > 0 ? s.status : ''
    const text = applyItem(this.p, this.p.items[id], m)
    if (!text) return null
    if (wasDown) { s.fainted = false; s.faintQueued = false; s.side.pokemonLeft++ }
    s.hp = m.hp
    if (s.status && !m.status) { s.status = ''; s.statusState = this.battle.initEffectState({ id: '', target: s }) }
    const who: Who = s.side === this.side('you') ? 'you' : 'foe', slot = this.side(who).active.indexOf(s)
    if (slot >= 0) this.out.push({ t: 'hp', who, slot, hp: m.hp, max: s.maxhp, hit: false, effect: 0 }, { t: 'status', who, slot, status: m.status })
    return text
  }

  /* -------------------------------------------------- the opponent's mind */

  /** What someone who isn't the player does with one spot. `used` keeps two from sending out the same Pokémon. */
  private plan(who: Who, slot: number, used: string[]): string {
    const side = this.side(who), me = side.active[slot], owner = this.owner(me.name), skill = owner?.skill ?? 'easy', other: Who = who === 'you' ? 'foe' : 'you'
    const foes: { x: any; at: number }[] = this.standing(other).map((i) => ({ x: this.activeSim(other, i), at: i + 1 }))
    if (this.battle.requestState === 'switch') {
      const down = !!side.slotConditions[slot].revivalblessing
      const options = side.pokemon.map((x: any, i: number) => ({ x, i })).filter(({ x }: any) => (down ? x.fainted : !x.fainted && !x.isActive) && !used.includes(x.name) && (who === 'foe' || x.name[0] === 'a'))
      if (skill === 'smart' && foes[0]) options.sort((a: any, b: any) => this.matchup(b.x, foes[0].x) - this.matchup(a.x, foes[0].x))
      // Their own Pokémon before a teammate's.
      options.sort((a: any, b: any) => Number(this.owner(a.x.name) !== owner) - Number(this.owner(b.x.name) !== owner))
      if (!options.length) return 'skip'
      used.push(options[0].x.name)
      return `switch ${options[0].i + 1}`
    }
    if (owner && this.medicate(me, who === 'you' ? 2 : owner === this.setup.second?.trainer ? 1 : 0, owner)) return 'skip'
    const req = side.activeRequest?.active?.[slot], strongest = me.hp > me.maxhp * 0.5, power = owner ? this.powersAt(slot, who).find((x) => x !== 'dynamax' || strongest) : undefined, mega = power ? ` ${WORD[power]}` : ''
    const moves: { m: any; i: number }[] = (req?.moves ?? []).map((m: any, i: number) => ({ m, i })).filter(({ m }: any) => !m.disabled && m.pp !== 0)
    if (!moves.length) return 'move 1'
    const pal = side.active.find((x: any, i: number) => i !== slot && x && !x.fainted)
    const options = moves.flatMap(({ m, i }) => {
      const aim = this.double ? AIMS[m.target] : undefined, where = (at: number) => `move ${i + 1}${at ? ` ${at}` : ''}${mega}`
      if (aim === 'ally' || aim === 'mine') return [{ cmd: where(aim === 'ally' ? -((slot ^ 1) + 1) : -(slot + 1)), m, on: pal ? [me] : [] }]
      if (aim) return foes.map((f) => ({ cmd: where(f.at), m, on: [f.x] }))
      return [{ cmd: where(0), m, on: foes.map((f) => f.x) }]
    })
    if (!options.length) return 'move 1'
    if (skill === 'easy') return options[Math.floor(this.random() * options.length)].cmd
    const scored = options.map(({ cmd, m, on }) => {
      const info = this.gd.move(m.id)
      let score = 0
      if (info.category === 'Status') {
        const setup = me.hp > me.maxhp * 0.6 && this.battle.turn <= 3
        score = !on.length || (on[0].status && this.gd.dex.moves.get(m.id).status) ? 0 : setup ? 55 : 12
      } else {
        const worth = (x: any) => {
          const ratio = info.category === 'Physical' ? me.storedStats.atk / x.storedStats.def : me.storedStats.spa / x.storedStats.spd
          return (info.power || 50) * this.gd.effectiveness(info.type, x.getTypes()) * (me.hasType(info.type) ? 1.5 : 1) * ((info.accuracy || 100) / 100) * Math.min(2, ratio)
        }
        score = on.reduce((n, x) => n + worth(x), 0) * (on.length > 1 ? 0.75 : 1)
        if (m.target === 'allAdjacent' && pal) score -= worth(pal) * 0.75
      }
      return { cmd, score: score * (skill === 'smart' ? 0.95 + this.random() * 0.1 : 0.6 + this.random() * 0.8) }
    })
    return scored.sort((a, b) => b.score - a.score)[0].cmd
  }
  /** Trainers reach for their medicine when a Pokémon is nearly beaten. */
  private medicate(x: any, bag: number, t: Trainer): boolean {
    if (x.hp > x.maxhp / 4) return false
    const i = this.bags[bag].findIndex((id) => this.p.items[id]?.effect.kind === 'heal')
    if (i < 0) return false
    const [id] = this.bags[bag].splice(i, 1)
    this.msg(`${t.title} ${t.name} used ${this.p.items[id].name}!`.trim())
    this.msg(cap(this.treat(id, x) ?? ''))
    return true
  }
  private matchup(x: any, against: any) {
    return Math.max(...x.getTypes().map((t: string) => this.gd.effectiveness(t, against.getTypes()))) -
      Math.max(...against.getTypes().map((t: string) => this.gd.effectiveness(t, x.getTypes())))
  }

  /* ------------------------------------------------- simulator plumbing */

  private set(m: Mon, key: string) {
    const held = this.p.items[m.item]?.effect, trainer = this.owner(key), own = key[0] === 'm' || !!this.setup.friend
    const like = trainer?.party?.find((x) => x.species === m.species && x.level === m.level), may = (r?: { item?: string }) => !!r && (!r.item || !!this.setup.friend || !!this.setup.powers?.includes(r.item))
    return {
      name: key, species: this.gd.dex.species.get(m.species).name, level: m.level,
      ability: this.gd.dex.abilities.get(m.ability).name || 'No Ability',
      item: held?.kind === 'mega' ? this.gd.stoneId(m.item) : held?.kind === 'held' || held?.kind === 'evolve' ? (held.as ?? '') : '',
      moves: m.moves.map((x) => x.id), nature: m.nature, gender: m.gender,
      evs: { ...m.evs }, ivs: { ...m.ivs }, shiny: m.shiny, happiness: m.friendship,
      holding: m.item, teraType: (own ? m.tera : like?.tera) || this.p.species[m.species].types[0],
      shines: own ? may(this.p.rules.tera) : !!like?.tera, grows: own ? may(this.p.rules.dynamax) : !!like?.huge,
      gigantamax: !!this.p.species[m.species].forms?.some((f) => f.when === 'dynamax'),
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
        // Forms with more HP, and Dynamax, give back their share when it's over.
        const full = monStats(this.p, m).hp
        m.hp = Math.max(0, s.maxhp === full || !s.hp ? s.hp : Math.max(1, Math.min(full, Math.round((s.hp / s.maxhp) * full))))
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
    const spot = this.side('you').active.indexOf(s)
    if (req?.active && spot >= 0 && this.battle.requestState === 'move') req.active[spot] = s.getMoveRequestData()
  }

  private flees = (slot: number) => { const a = this.active('you', slot).ability; return (this.p.abilities?.[a]?.basedOn || a) === 'runaway' }

  private names: Names = {
    mon: (ident) => {
      const m = /^p[12]\w?: ([mfa]\d+)/.exec(ident)
      if (!m) return ident
      return (m[1][0] === 'f' ? (this.wild ? 'the wild ' : 'the foe’s ') : '') + monName(this.p, this.monAt(m[1]))
    },
    move: (name) => (name ? this.gd.move(effectId(name)).name : ''),
    ability: (name) => (name ? this.gd.abilityName(effectId(name)) : ''),
  }

  private drain() {
    const log: string[] = this.battle.log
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
      const who = this.whose(ident), slot = spotOf(ident), key = /[mfa]\d+/.exec(ident ?? '')?.[0] ?? ''
      const hpOf = (s: string) => {
        const [frac, status = ''] = s.split(' ')
        const [hp, max] = frac.split('/').map(Number)
        return { hp, max: max || this.activeSim(who, slot)?.maxhp || 1, status: (status === 'fnt' ? '' : status) as Status }
      }
      switch (cmd) {
        case 'switch':
        case 'drag': {
          const index = Number(key.slice(1)), mon = this.monAt(key), name = monName(this.p, mon), t = this.owner(key), facing = () => new Set(this.slots('you').flatMap((x) => (x.name[0] === 'm' ? [Number(x.name.slice(1))] : [])))
          if (who === 'you') for (const x of this.slots('foe')) { const n = Number(x.name.slice(1)); if (key[0] === 'm') this.fought.set(n, new Set([...(this.fought.get(n) ?? []), index])) }
          if (who === 'foe') this.fought.set(index, facing())
          this.msg(cmd === 'drag' && who === 'you' ? `${name} was dragged out!` : key[0] === 'm' ? `Go! ${name}!` : who === 'foe' && this.wild ? `A wild ${name} appeared!` : `${t!.title} ${t!.name} sent out ${name}!`.trim())
          this.out.push({ t: 'send', who, slot, mon, key, index, ...hpOf(line[3]) })
          break
        }
        case 'move': {
          const mv = this.gd.move(effectId(line[2]))
          this.msg(`${cap(this.names.mon(ident))} used ${mv.name}!`)
          this.out.push({ t: 'move', who, slot, at: /^p[12][ab]/.test(line[3] ?? '') ? [this.whose(line[3]), spotOf(line[3])] : null, move: mv.id, type: mv.type, category: mv.category, missed: 'miss' in kw || 'notarget' in kw })
          break
        }
        case '-supereffective': this.effects.set(key, 'supereffective'); break
        case '-resisted': this.effects.set(key, 'resisted'); break
        case '-damage':
        case '-heal':
        case '-sethp': {
          const h = hpOf(line[2])
          const text = describe(line, kw, this.names)
          if (cmd === '-damage' && kw.from && text) this.msg(text)
          const effect = this.effects.get(key)
          if (slot >= 0) this.out.push({ t: 'hp', who, slot, hp: h.hp, max: h.max, hit: cmd === '-damage', effect: effect === 'supereffective' ? 1 : effect ? -1 : 0 })
          if (cmd !== '-damage' && text) this.msg(text)
          if (effect) this.msg(describe(['-' + effect, ident], {}, this.names)!)
          this.effects.delete(key)
          break
        }
        // A lasting change, and one that ends on leaving battle.
        case 'detailschange':
        case '-formechange': {
          const id = effectId(line[2].split(',')[0])
          if (!this.p.species[id]) break
          if (cmd === 'detailschange') this.forms.set(key, id)
          this.out.push({ t: 'form', who, slot, species: id })
          break
        }
        case '-transform':
          { const into = /[mfa]\d+/.exec(line[2] ?? '')?.[0]; if (into) this.out.push({ t: 'form', who, slot, species: this.forms.get(into) ?? this.monAt(into).species }) }
          this.say(line, kw)
          break
        case '-terastallize':
          this.msg(`${cap(this.names.mon(ident))} Terastallized into the ${line[2]} type!`)
          if (slot >= 0) this.out.push({ t: 'tera', who, slot, type: line[2] })
          break
        case '-start':
        case '-end':
          if (line[2] === 'Dynamax') {
            this.msg(`${cap(this.names.mon(ident))} ${cmd === '-end' ? 'returned to its usual size!' : line[3] ? 'Gigantamaxed!' : 'Dynamaxed!'}`)
            if (slot >= 0) this.out.push({ t: 'huge', who, slot, on: cmd === '-start' })
          } else this.say(line, kw)
          break
        case '-mega': this.msg(`${cap(this.names.mon(ident))} Mega Evolved!`); break
        case '-status':
        case '-curestatus':
          if (slot >= 0) this.out.push({ t: 'status', who, slot, status: cmd === '-status' ? (line[2] as Status) : '' })
          this.say(line, kw)
          break
        case '-boost':
        case '-unboost':
          if (Number(line[3]) > 0) this.out.push({ t: 'stat', who, slot, up: cmd === '-boost' })
          this.say(line, kw)
          break
        case 'swap': this.out.push({ t: 'swap', who }); this.say(line, kw); break
        case 'faint':
          this.out.push({ t: 'faint', who, slot })
          this.msg(`${cap(this.names.mon(ident))} fainted!`)
          if (who === 'foe') this.award(Number(key.slice(1)))
          break
        default:
          this.say(line, kw)
      }
    }
  }
  private effects = new Map<string, 'supereffective' | 'resisted'>()

  private say(line: string[], kw: Record<string, string>) {
    const text = describe(line, kw, this.names)
    if (text) for (const part of text.split('\n')) if (part.trim()) this.msg(cap(part.trim()))
  }

  private award(foeIndex: number) {
    const foe = this.foes[foeIndex]
    const base = this.p.species[foe.species].expYield
    const alive = (i: number) => this.sim('you', i).hp > 0
    const fighters = [...(this.fought.get(foeIndex) ?? [])].filter(alive)
    const shared = this.p.rules.sharedExp
    this.party.forEach((m, i) => {
      if (!alive(i) || m.level >= MAX_LEVEL) return
      const took = fighters.includes(i)
      if (!took && !shared) return
      const full = expGain(base, foe.level, !this.wild, shared ? 1 : fighters.length)
      this.giveExp(i, took ? full : Math.max(1, Math.floor(full / 2)))
    })
  }

  private giveExp(i: number, amount: number) {
    if (this.setup.noExp) return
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
      const now = this.forms.has(`m${i}`) ? monStats(this.p, { ...m, species: this.forms.get(`m${i}`)! }) : stats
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
/** Which spot a name in the simulator's log stands in, or -1 off the field. */
const spotOf = (ident: string | undefined) => { const m = /^p[12]([ab]):/.exec(ident ?? ''); return m ? (m[1] === 'a' ? 0 : 1) : -1 }
/** Moves that ask who they're for, by the simulator's name for what they reach. */
const AIMS: Record<string, MoveChoice['aim'] | undefined> = { normal: 'any', any: 'any', adjacentFoe: 'foe', adjacentAlly: 'ally', adjacentAllyOrSelf: 'mine' }
