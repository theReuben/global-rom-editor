/** Everything a save file remembers. */
import { emptyMap, type Amount, type Block, type Condition, type ContestKind, type Dir, type Project, type TallyKind } from './project'
import type { MazeState } from './series'
import type { Nursery } from './nursery'
import { sizeOf, type Mon } from './battle/mon'
import { timeOfDay } from './evolution'

export interface GameState {
  version: 1
  name: string
  sprite: string
  map: string
  x: number
  y: number
  dir: Dir
  /** Where you wake up after losing. */
  rest: { map: string; x: number; y: number; dir: Dir }
  party: Mon[]
  box: Mon[]
  bag: Record<string, number>
  money: number
  switches: Record<string, boolean>
  vars: Record<string, number>
  /** `map/object` ids of items picked up and one-time triggers used. */
  done: Record<string, true>
  beaten: Record<string, true>
  seen: Record<string, true>
  owned: Record<string, true>
  seconds: number
  /** Steps left before weak wild Pokémon come back. */
  repel?: number
  riding?: boolean
  /** Up on a bridge. */
  high?: boolean
  /** When each 'every so often' step last happened, in milliseconds. */
  timers?: Record<string, number>
  nursery?: Nursery
  /** Visiting a safari: what's left, and what happens when it's over. */
  /** Steps since someone last called, who that was, and what was last on television. */
  quiet?: number
  /** Seconds played when a race against time began, and bumps on a bike since. */
  clock?: { from: number; bumps: number }
  /** Steps until calls that are on their way, and -1 for those that have been. */
  due?: Record<string, number>
  caller?: string
  watched?: string
  /** Climbing through a maze. */
  maze?: MazeState
  safari?: { balls: number; steps: number; then: Block[] }
  roaming?: { mon: Mon; map: string }[]
  tally?: Partial<Record<TallyKind, number>>
  /** Contest winners, newest first. */
  paintings?: { kind: ContestKind; rank: number; species: string; name: string; shiny: boolean }[]
  /** How far one can see in a dark place that events have lit. */
  light?: { map: string; percent: number }
  /** Every party that made it. */
  fame?: { seconds: number; party: { species: string; name: string; level: number; shiny: boolean }[] }[]
  /** Where an Escape Rope leads: the way into this cave. */
  out?: { map: string; x: number; y: number; dir: Dir } | null
  /** Badges earned. */
  badges: Record<string, true>
  /** Characters an event sent away, as `map/object`. */
  gone: Record<string, true>
  /** Which of its other looks a map has now. */
  forms?: Record<string, string>
  coins?: number
  /** Berries in the ground, by `map/object`: when they went in, and how often they were watered. */
  patches?: Record<string, { item: string; at: number; wet: number }>
  /** Furniture the player put down, by map. */
  decor?: Record<string, { item: string; x: number; y: number }[]>
  /** Tiles an event changed for good, by map and cell. */
  tiles?: Record<string, Record<number, [number, number, number, number]>>
  /** Words the player typed in. */
  texts: Record<string, string>
  /** Outdoor maps the player has set foot on. */
  visited: Record<string, true>
  /** The last of them, for knowing where a building stands. */
  outside: string
  /** The dark map that has been lit. */
  lit?: string
  /** A day passes in 24 minutes of play. */
  fastDays?: boolean
  /** How the last battle ended. */
  last?: 'win' | 'lose' | 'run' | 'caught'
  /** What happened in it. */
  recap?: { turns: number; ball?: boolean; item?: boolean; fallen?: boolean }
  /** The Pokémon chosen in the event that is running. */
  chosen?: string
  options: { textSpeed: 1 | 2 | 3; music: number; sound: number; /** Move animations; on unless turned off. */ effects?: boolean }
}

export function newState(p: Project, over: Partial<GameState> = {}): GameState {
  const { map, x, y, dir, sprite, name, money } = p.start
  const s: GameState = {
    version: 1, name, sprite, map, x, y, dir, rest: { map, x, y, dir }, party: [], box: [],
    bag: Object.fromEntries(p.startItems.filter((i) => p.items[i.item]).map((i) => [i.item, i.qty])),
    money, switches: Object.fromEntries((p.start.switches ?? []).map((k) => [k, true])), vars: {}, done: {}, beaten: {}, seen: {}, owned: {}, badges: {}, gone: {}, texts: {}, visited: {}, outside: '', fastDays: p.rules.daylight === 'fast', seconds: 0,
    options: { textSpeed: 2, music: 0.6, sound: 0.7 }, ...over,
  }
  belongs(s, p)
  return s
}

/**
 * Fits an older save to a game that has since been changed: anything the
 * game no longer has is dropped instead of crashing later.
 */
export function adoptState(p: Project, raw: GameState): GameState {
  const s = { ...newState(p), ...raw }
  s.fastDays = p.rules.daylight === 'fast'
  const ok = (m: Mon) => !!p.species[m.species]
  s.party = s.party.filter(ok)
  s.box = s.box.filter(ok)
  s.roaming = s.roaming?.filter((r) => ok(r.mon))
  s.fame = s.fame?.map((f) => ({ ...f, party: f.party.filter((m) => p.species[m.species]) }))
  if (s.nursery) { const keep = s.nursery.mons.map(ok); s.nursery = { ...s.nursery, mons: s.nursery.mons.filter(ok), steps: s.nursery.steps.filter((_, i) => keep[i]) } }
  s.bag = Object.fromEntries(Object.entries(s.bag).filter(([id]) => p.items[id]))
  if (!p.maps[s.map]) Object.assign(s, { map: p.start.map, x: p.start.x, y: p.start.y })
  if (!p.maps[s.rest.map]) s.rest = { map: p.start.map, x: p.start.x, y: p.start.y, dir: p.start.dir }
  if (s.out && !p.maps[s.out.map]) s.out = null
  if (!p.characters[s.sprite]) s.sprite = p.start.sprite
  const m = p.maps[s.map] ?? emptyMap('', '', 1, 1, '')
  s.x = Math.max(0, Math.min(m.w - 1, s.x))
  s.y = Math.max(0, Math.min(m.h - 1, s.y))
  belongs(s, p)
  return s
}

/** The Pokémon of the game a state belongs to, for telling types. */
const kinds = new WeakMap<GameState, Project['species']>()
export const belongs = (s: GameState, p: Project) => { kinds.set(s, p.species) }
export function holds(s: GameState, c: Condition | null | undefined): boolean {
  return !c || (test(s, c) && (c.and ?? []).every((x) => holds(s, x)))
}
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
/** How much there is of something that can be counted. */
export function amountOf(s: GameState, kind: Amount, id = ''): number {
  switch (kind) {
    case 'team': return s.party.length
    case 'badges': return Object.keys(s.badges).length
    case 'money': return s.money
    case 'coins': return s.coins ?? 0
    case 'able': return s.party.filter((m) => m.egg === undefined && m.hp > 0).length
    case 'hour': return hourOf(s)
    case 'friendship': return front(s)?.friendship ?? 0
    case 'trained': return Object.values(front(s)?.evs ?? {}).reduce((a, b) => a + b, 0)
    case 'flair': return front(s)?.flair?.[id as ContestKind] ?? 0
    case 'owned': return Object.keys(s.owned).length
    case 'tally': return id === 'fame' ? Math.max(s.tally?.fame ?? 0, s.fame?.length ?? 0) : (s.tally?.[id as TallyKind] ?? 0)
    case 'size': { const m = front(s); return m ? sizeOf(m, kinds.get(s)?.[m.species]?.height ?? 1) : 0 }
    case 'talent': return Object.values(front(s)?.ivs ?? {}).reduce((a, b) => a + b, 0)
    case 'x': return s.x
    case 'y': return s.y
    case 'var': return s.vars[id] ?? 0
  }
}
function test(s: GameState, c: Condition): boolean {
  const is = (yes: boolean) => yes === (c.value !== false)
  switch (c.kind) {
    case 'switch': return is(!!s.switches[c.id])
    case 'item': return is((s.bag[c.id] ?? 0) > 0)
    case 'party': return is(s.party.length > 0)
    case 'badge': return is(!!s.badges[c.id])
    case 'species': return is(s.party.some((m) => m.species === c.id && m.egg === undefined))
    case 'beaten': return is(!!s.beaten[c.id])
    case 'time': return is(timeOfDay(hourOf(s)) === c.id)
    case 'result': return is(c.id === 'quick' ? !!s.recap && s.recap.turns <= 1 : c.id === 'ball' || c.id === 'item' || c.id === 'fallen' ? !!s.recap?.[c.id] : s.last === c.id)
    case 'look': return is(s.sprite === c.id)
    case 'facing': return is(s.dir === c.id)
    case 'form': return is((s.forms?.[s.map] ?? '') === c.id)
    case 'knows': return is(s.party.some((m) => m.egg === undefined && m.moves.some((x) => x.id === c.id)))
    case 'first': { const m = chosen(s) ?? s.party[0]; return is(!!m && m.egg === undefined && m.species === c.id) }
    case 'last': { const m = s.party[s.party.length - 1]; return is(!!m && m.egg === undefined && m.species === c.id) }
    case 'riding': return is(!!s.riding)
    case 'type': return is(s.party.some((m) => m.egg === undefined && kinds.get(s)?.[m.species]?.types.some((t) => t.toLowerCase() === c.id.toLowerCase())))
    case 'text': return is(plain(s.texts[c.id] ?? '') === plain(c.word ?? ''))
    case 'nature': return is(front(s)?.nature === c.id)
    case 'named': return is(!!front(s)?.nickname)
    case 'painting': return is(!!s.paintings?.some((x) => x.kind === c.id && x.rank === 4))
    case 'ribbon': return is(!!front(s)?.ribbons?.includes(c.id))
  }
  const v = amountOf(s, c.kind, c.id), n = c.than ? (s.vars[c.than] ?? 0) : Number(c.value ?? 0)
  return c.op === '<=' ? v <= n : c.op === '=' ? v === n : v >= n
}
const chosen = (s: GameState): Mon | undefined => (s.chosen ? s.party.find((m) => m.uid === s.chosen) : undefined)
/** The one just chosen, or the first in the party that isn't an egg. */
export const front = (s: GameState): Mon | undefined => chosen(s) ?? s.party.find((m) => m.egg === undefined)
/** The hour in the game's world. */
export const hourOf = (s: GameState): number => Math.floor(dayTime(s))
export function dayTime(s: GameState): number {
  if (s.fastDays) return (8 + s.seconds / 60) % 24
  const d = new Date()
  return d.getHours() + d.getMinutes() / 60
}

export const count = (s: GameState, k: TallyKind) => { (s.tally ??= {})[k] = amountOf(s, 'tally', k) + 1 }
export function addItem(s: GameState, id: string, n: number) {
  const v = Math.max(0, Math.min(999, (s.bag[id] ?? 0) + n))
  if (v) s.bag[id] = v
  else delete s.bag[id]
}

/** Adds to the party, or to storage when the party is full. */
export function obtain(s: GameState, m: Mon): 'party' | 'box' {
  if (m.egg === undefined) s.seen[m.species] = s.owned[m.species] = true
  m.met ??= { map: s.map, level: m.level }
  if (s.party.length < 6) { s.party.push(m); return 'party' }
  s.box.push(m)
  return 'box'
}
