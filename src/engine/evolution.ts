/** Decides when a Pokémon evolves, including the unusual ways. */
import type { Project } from './project'
import { monStats, type Mon } from './battle/mon'
import type { Evolution, EvolutionNeed } from './project'

/** What the world looks like at that moment. */
export interface Around { party?: Mon[]; map?: string; bag?: Record<string, number>; hour?: number }

export const FRIENDLY = 160
export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night'
export const timeOfDay = (h: number): TimeOfDay => (h >= 6 && h < 10 ? 'morning' : h >= 10 && h < 19 ? 'day' : h === 19 ? 'evening' : 'night')

const LOW_KEY = new Set(['lonely', 'bold', 'relaxed', 'timid', 'serious', 'modest', 'mild', 'quiet', 'bashful', 'calm', 'gentle', 'careful'])
/** 0–99, fixed for each individual, so its path is settled the day it's caught. */
export function luck(m: Mon): number { let n = 7; for (const c of m.uid) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0; return n % 100 }

function met(p: Project, m: Mon, n: EvolutionNeed, a: Around, moveType: (id: string) => string): boolean {
  switch (n.k) {
    case 'time': return (timeOfDay(a.hour ?? new Date().getHours()) === n.is) !== !!n.not
    case 'friendship': return m.friendship >= FRIENDLY
    case 'hold': return !!n.item && m.item === n.item
    case 'move': return m.moves.some((x) => x.id === n.move)
    case 'moveType': return m.moves.some((x) => moveType(x.id) === n.type)
    case 'gender': return m.gender === n.is
    case 'stats': { const s = monStats(p, m), d = Math.sign(s.atk - s.def); return d === { attack: 1, equal: 0, defence: -1 }[n.is] }
    case 'member': return !!a.party?.some((x) => x !== m && x.species === n.species)
    case 'memberType': return !!a.party?.some((x) => x !== m && p.species[x.species]?.types.includes(n.type))
    case 'map': return !!n.map && a.map === n.map
    case 'nature': return LOW_KEY.has(m.nature.toLowerCase()) === (n.is === 'calm')
    case 'chance': { const l = luck(m); return l >= n.from && l < n.to }
    case 'bag': return (a.bag?.[n.item] ?? 0) >= n.qty
    case 'steps': return (m.steps ?? 0) >= n.steps
  }
}

/** The evolution that happens now: after a level-up, or on using `item`. */
export function evolutionFor(p: Project, m: Mon, around: Around, moveType: (id: string) => string, item?: string): Evolution | null {
  let best: Evolution | null = null
  for (const e of p.species[m.species].evolutions) {
    if (!p.species[e.to]) continue
    if (item ? e.method !== 'item' || e.item !== item : e.method === 'level' ? m.level < (e.level ?? 1) : e.method !== 'friendship' || m.friendship < FRIENDLY) continue
    // The pickiest match wins, so a special form isn't hidden by the ordinary one.
    if ((e.needs ?? []).every((n) => met(p, m, n, around, moveType)) && (!best || (e.needs?.length ?? 0) > (best.needs?.length ?? 0))) best = e
  }
  return best
}
/** Pokémon that turn up alongside an evolution, like an empty shell left behind. */
export const companions = (p: Project, from: string, m: Mon, around: Around, moveType: (id: string) => string): Evolution[] =>
  [...new Map(p.species[from].evolutions.filter((e) => e.method === 'extra' && p.species[e.to] && (e.needs ?? []).every((n) => met(p, m, n, around, moveType))).map((e) => [e.to, e])).values()]
