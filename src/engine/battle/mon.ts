/** An individual Pokémon, as it lives in the party, the box and the save file. */
import { STATS, type ContestKind, type Project, type Species, type Stats } from '../project'
import { calcStats, expForLevel, NATURES, type Status } from './formulas'

export interface Mon {
  uid: string
  species: string
  nickname: string
  level: number
  exp: number
  ivs: Stats
  evs: Stats
  nature: string
  ability: string
  gender: 'M' | 'F' | 'N'
  shiny: boolean
  /** `ups`: how often its PP was raised, up to 3. */
  moves: { id: string; pp: number; ups?: number }[]
  hp: number
  status: Status
  item: string
  friendship: number
  /** The type it Terastallizes to; left out, its first. */
  tera?: string
  /** Walked at the front of the party. */
  steps?: number
  /** Steps until this egg hatches; it has no HP until then. */
  egg?: number
  /** How well it does in each kind of contest, up to 255, and what it has won there. */
  flair?: Partial<Record<ContestKind, number>>
  ribbons?: string[]
  /** Where and at what level it joined the player. */
  met?: { map: string; level: number }
}

/** Its own five digits, the same for life. */
export function idOf(m: Mon): string {
  let n = 7
  for (const c of m.uid) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0
  return String(n % 100000).padStart(5, '0')
}

/** How big it is in millimetres. Most are close to what is usual for their kind; a few are far from it. */
export function sizeOf(m: Mon, height: number): number {
  let n = 11
  for (const c of m.uid) n = (Math.imul(n, 33) ^ c.charCodeAt(0)) >>> 0
  const u = ((Math.imul(n, 2654435761) >>> 0) / 2 ** 32) * 2 - 1
  return Math.round(height * 1000 * (1 + u * u * u * 0.5))
}

const stats = (f: () => number) => Object.fromEntries(STATS.map((s) => [s, f()])) as Stats
export const zeroStats = () => stats(() => 0)

/** Looks up a move's base PP; supplied by the battle dex so this file stays light. */
export type PpOf = (move: string) => number

/** Full PP of a known move, a fifth more for each PP Up. */
export const maxPp = (ppOf: PpOf, m: { id: string; ups?: number }) => ppOf(m.id) + Math.floor(ppOf(m.id) / 5) * (m.ups ?? 0)

/** The last four moves learned by this level, oldest first. */
export function movesAt(s: Species, level: number): string[] {
  const out: string[] = []
  for (const l of [...s.learnset].sort((a, b) => a.level - b.level))
    if (l.level <= level && !out.includes(l.move)) out.push(l.move)
  return out.slice(-4)
}

export function createMon(
  p: Project,
  species: string,
  level: number,
  ppOf: PpOf,
  opts: { moves?: string[]; item?: string; perfect?: boolean; random?: () => number; ability?: string; nature?: string; ivs?: Stats; evs?: Stats; shiny?: boolean } = {},
): Mon {
  const s = p.species[species]
  if (!s) throw new Error(`Unknown Pokémon "${species}"`)
  const random = opts.random ?? Math.random
  const pick = (n: number) => Math.floor(random() * n)
  const abilities = s.abilities.slice(0, 2).filter(Boolean)
  const natures = Object.keys(NATURES)
  let moves = opts.moves?.filter(Boolean) ?? []
  if (!moves.length) moves = movesAt(s, level)
  if (!moves.length) moves = ['struggle']
  const mon: Mon = {
    uid: Math.floor(random() * 2 ** 48).toString(36) + pick(1e6).toString(36),
    species, nickname: '', level,
    exp: expForLevel(s.growth, level),
    ivs: stats(() => (opts.perfect ? 31 : pick(32))),
    evs: zeroStats(),
    nature: natures[pick(natures.length)],
    ability: abilities[pick(abilities.length)] ?? '',
    gender: s.female === null ? 'N' : random() * 100 < s.female ? 'F' : 'M',
    shiny: p.rules.shinyOdds > 0 && pick(p.rules.shinyOdds) === 0,
    moves: moves.map((id) => ({ id, pp: ppOf(id) })),
    hp: 0, status: '', item: opts.item ?? '', friendship: 70,
  }
  if (opts.ability) mon.ability = opts.ability
  if (opts.nature && NATURES[opts.nature]) mon.nature = opts.nature
  if (opts.ivs) mon.ivs = { ...opts.ivs }
  if (opts.evs) mon.evs = { ...opts.evs }
  if (opts.shiny) mon.shiny = true
  mon.hp = monStats(p, mon).hp
  return mon
}

export const monStats = (p: Project, m: Mon) => calcStats(p.species[m.species].stats, m.level, m.ivs, m.evs, m.nature)
export const monName = (p: Project, m: Mon) => m.egg !== undefined ? 'Egg' : m.nickname || p.species[m.species]?.name || '???'

export function healMon(p: Project, m: Mon, ppOf: PpOf) {
  if (m.egg !== undefined) return
  m.hp = monStats(p, m).hp
  m.status = ''
  for (const mv of m.moves) mv.pp = maxPp(ppOf, mv)
}

/** Raises EXP to match, keeping damage taken as it was. */
export function setLevel(p: Project, m: Mon, level: number) {
  const before = monStats(p, m).hp
  m.level = level
  if (m.hp > 0) m.hp += monStats(p, m).hp - before
}

export function evolveMon(p: Project, m: Mon, to: string) {
  const from = p.species[m.species]
  const next = p.species[to]
  const before = monStats(p, m).hp
  const slot = Math.max(0, from.abilities.indexOf(m.ability))
  m.species = to
  m.ability = next.abilities[slot] || next.abilities[0] || m.ability
  if (m.hp > 0) m.hp = Math.max(1, m.hp + monStats(p, m).hp - before)
}
