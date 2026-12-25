/** Leaving Pokémon to be looked after, and the eggs that turn up. */
import { Dex } from '@pkmn/sim'
import { createMon, monName, movesAt, type Mon, type PpOf } from './battle/mon'
import { expForLevel, MAX_LEVEL } from './battle/formulas'
import { STATS, type Project } from './project'
import type { GameState } from './state'

export interface Nursery { mons: Mon[]; /** Steps each has been there. */ steps: number[]; egg?: boolean }
export const EGG_GROUPS = ['Monster', 'Water 1', 'Bug', 'Flying', 'Field', 'Fairy', 'Grass', 'Human-Like', 'Water 3', 'Mineral', 'Amorphous', 'Water 2', 'Dragon', 'Ditto', 'Undiscovered'] as const
/** How far an egg has to be carried. */
export const HATCH = 2560
const EVERY = 256

export function eggGroups(p: Project, species: string): string[] {
  const own = p.species[species]?.eggGroups
  if (own?.length) return own
  const s = Dex.species.get(species)
  return s.exists ? [...s.eggGroups] : ['Undiscovered']
}
/** The first in its family. */
export function youngest(p: Project, species: string): string {
  const seen = new Set([species])
  for (;;) {
    const before = Object.values(p.species).find((s) => !seen.has(s.id) && s.evolutions.some((e) => e.to === species))
    if (!before) return species
    seen.add(species = before.id)
  }
}
/** What the two would have, or null when they don't get along. */
export function childOf(p: Project, a: Mon, b: Mon): { species: string; mother: Mon; father: Mon } | null {
  const ga = eggGroups(p, a.species), gb = eggGroups(p, b.species)
  if (ga.includes('Undiscovered') || gb.includes('Undiscovered')) return null
  const da = ga.includes('Ditto'), db = gb.includes('Ditto')
  if (da && db) return null
  if (da || db) { const it = da ? b : a; return { species: youngest(p, it.species), mother: it, father: da ? a : b } }
  if (!ga.some((g) => gb.includes(g)) || a.gender === 'N' || b.gender === 'N' || a.gender === b.gender) return null
  const mother = a.gender === 'F' ? a : b
  return { species: youngest(p, mother.species), mother, father: mother === a ? b : a }
}
/** Percent chance of an egg every 256 steps. */
export function fondness(p: Project, a: Mon, b: Mon): number {
  return !childOf(p, a, b) ? 0 : a.species === b.species ? 70 : 50
}

/** One step taken anywhere. Returns true when an egg in the party is ready. */
export function nurseryStep(p: Project, s: GameState, random: () => number): boolean {
  const n = s.nursery
  if (n?.mons.length) {
    n.steps = n.mons.map((_, i) => (n.steps[i] ?? 0) + 1)
    if (n.mons.length === 2 && !n.egg && Math.min(...n.steps) % EVERY === 0 && random() * 100 < fondness(p, n.mons[0], n.mons[1])) n.egg = true
  }
  let ready = false
  for (const m of s.party) if (m.egg !== undefined && (m.egg = Math.max(0, m.egg - 1)) === 0) ready = true
  return ready
}

/** Moves passed on: ones it learns anyway that both parents know, then ones only parents can teach. */
export function inherited(p: Project, c: { species: string; mother: Mon; father: Mon }): string[] {
  const s = p.species[c.species], knows = (m: Mon, id: string) => m.moves.some((x) => x.id === id), known = new Set([...c.father.moves, ...c.mother.moves].map((x) => x.id))
  const sources = Dex.species.getLearnsetData(c.species as never)?.learnset ?? {}, special = (id: string) => sources[id]?.some((x) => /^\dE/.test(x))
  return [...[...known].filter((id) => knows(c.father, id) && knows(c.mother, id) && s.learnset.some((l) => l.move === id)), ...[...known].filter(special)]
}
export function layEgg(p: Project, n: Nursery, ppOf: PpOf, random: () => number): Mon | null {
  const c = n.mons.length === 2 ? childOf(p, n.mons[0], n.mons[1]) : null
  n.egg = false
  if (!c) return null
  const m = createMon(p, c.species, Math.min(5, MAX_LEVEL), ppOf, { random, moves: movesAt(p.species[c.species], 1) })
  // Three of its strengths come from its parents.
  const from = [...STATS]
  for (let i = 0; i < 3; i++) { const [k] = from.splice(Math.floor(random() * from.length), 1); m.ivs[k] = (random() < 0.5 ? c.mother : c.father).ivs[k] }
  for (const id of inherited(p, c)) {
    if (m.moves.some((x) => x.id === id)) continue
    if (m.moves.length > 3) m.moves.shift()
    m.moves.push({ id, pp: ppOf(id) })
  }
  m.egg = HATCH
  m.hp = 0
  m.friendship = 120
  return m
}

/** Its level after growing one point a step. */
export function grownLevel(p: Project, m: Mon, steps: number): number {
  const g = p.species[m.species].growth
  let l = m.level
  while (l < MAX_LEVEL && expForLevel(g, l + 1) <= m.exp + steps) l++
  return l
}
export const careCost = (p: Project, m: Mon, steps: number) => 100 + 100 * (grownLevel(p, m, steps) - m.level)
/** Grows it as far as it got; new moves push out the oldest. */
export function comeHome(p: Project, m: Mon, steps: number, ppOf: PpOf): string {
  const was = m.level, to = grownLevel(p, m, steps), s = p.species[m.species]
  m.exp = Math.max(m.exp, Math.min(m.exp + steps, expForLevel(s.growth, MAX_LEVEL)))
  m.level = to
  for (const l of [...s.learnset].sort((a, b) => a.level - b.level)) if (l.level > was && l.level <= to && !m.moves.some((x) => x.id === l.move)) {
    if (m.moves.length > 3) m.moves.shift()
    m.moves.push({ id: l.move, pp: ppOf(l.move) })
  }
  return monName(p, m)
}
