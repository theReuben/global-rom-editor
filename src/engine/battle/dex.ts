/** Turns a project's Pokémon and moves into rules the battle simulator runs. */
import { Dex, Pokemon, toID } from '@pkmn/sim'
import type { CustomAbility, CustomMove, Project } from '../project'
import { simAbility, wordsFor } from './abilities'
import { formHandlers, hugeCondition, powerScripts } from './forms'

export type SimDex = typeof Dex

export interface MoveInfo {
  id: string
  name: string
  type: string
  category: 'Physical' | 'Special' | 'Status'
  power: number
  accuracy: number
  pp: number
  desc: string
  /** Which kind of contest it suits. */
  contest?: string
  /** False for a move the project defined itself. */
  builtin: boolean
}

let counter = 0
const builtinCache = new Map<number, MoveInfo[]>()

export const baseDex = (gen: number): SimDex => (gen >= 9 ? Dex : Dex.forGen(gen))

function info(dex: SimDex, id: string): MoveInfo {
  const m = dex.moves.get(id)
  return {
    id: m.id, name: m.name, type: m.type, category: m.category, power: m.basePower,
    accuracy: m.accuracy === true ? 0 : m.accuracy, pp: m.pp, desc: m.shortDesc || m.desc, contest: m.contestType, builtin: true,
  }
}

/** Every ordinary move the simulator knows, minus Z, Max and joke moves. */
export function builtinMoves(gen: number): MoveInfo[] {
  let list = builtinCache.get(gen)
  if (!list) {
    const dex = baseDex(gen)
    list = Object.keys(dex.data.Moves)
      .map((id) => dex.moves.get(id))
      .filter((m) => m.exists && !m.isZ && !m.isMax && m.isNonstandard !== 'CAP' && m.isNonstandard !== 'Custom' && m.isNonstandard !== 'LGPE' && !(m as any).realMove)
      .map((m) => info(dex, m.id))
      .sort((a, b) => a.name.localeCompare(b.name))
    builtinCache.set(gen, list)
  }
  return list
}

/** `parts`: only those that carry their own rules, so another ability can build on them. The rest are known to the simulator by name. */
export function builtinAbilities(parts = false): { id: string; name: string; desc: string }[] {
  return Object.keys(Dex.data.Abilities)
    .map((id) => Dex.abilities.get(id))
    .filter((a) => a.exists && a.id !== 'noability' && a.isNonstandard !== 'CAP' && a.isNonstandard !== 'Custom' && (!parts || Object.keys(a).some((k) => /^on[A-Z]/.test(k))))
    .map((a) => ({ id: a.id, name: a.name, desc: a.shortDesc }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Items that do something when held. */
export function builtinHeldItems(): { id: string; name: string; desc: string }[] {
  return Object.keys(Dex.data.Items)
    .map((id) => Dex.items.get(id))
    .filter((i) => i.exists && !i.isPokeball && !i.zMove && !i.megaStone && i.isNonstandard !== 'CAP' && i.isNonstandard !== 'Custom')
    .map((i) => ({ id: i.id, name: i.name, desc: i.shortDesc }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Everything a battle needs to know about one project's data. */
export class GameDex {
  readonly dex: SimDex
  readonly format: any
  private readonly customMoves: Record<string, CustomMove>
  private readonly ownAbilities: Record<string, CustomAbility>

  /** Each mega stone gets an entry of its own, so any item can be one. */
  readonly stoneId = (item: string) => `stone${toID(item)}`

  constructor(p: Project) {
    const gen = p.rules.mechanics
    const base = baseDex(gen)
    const modId = `studio${++counter}`
    this.customMoves = p.moves
    this.ownAbilities = p.abilities ?? {}
    const Abilities = Object.fromEntries(Object.values(this.ownAbilities).map((a, i) => [a.id, simAbility(a, base.data.Abilities, 9000 + i)]))
    const ability = (id: string) => (Abilities[id] ? id : Dex.abilities.get(id).name)

    const Pokedex: Record<string, any> = {}
    const FormatsData: Record<string, any> = {}
    for (const s of Object.values(p.species)) {
      const abilities: Record<string, string> = { 0: ability(s.abilities[0]) || 'No Ability' }
      if (s.abilities[1]) abilities[1] = ability(s.abilities[1])
      if (s.abilities[2]) abilities.H = ability(s.abilities[2])
      Pokedex[s.id] = {
        // Keeping the built-in entry underneath preserves things like formes
        // that some abilities and moves look up by name.
        ...(base.data.Pokedex[s.id as keyof typeof base.data.Pokedex] ?? {}),
        num: s.num || 1, name: Dex.species.get(s.id).id === s.id ? Dex.species.get(s.id).name : s.id,
        types: s.types.filter(Boolean), baseStats: { ...s.stats }, abilities,
        heightm: s.height, weightkg: s.weight, color: 'Green', eggGroups: ['Monster'],
      }
      FormatsData[s.id] = {}
    }

    const Moves: Record<string, any> = {}
    for (const m of Object.values(p.moves)) {
      const from: any = base.data.Moves[m.basedOn as keyof typeof base.data.Moves] ?? base.data.Moves['tackle' as keyof typeof base.data.Moves]
      Moves[m.id] = {
        ...from, num: 9000 + Object.keys(Moves).length, name: m.id, realMove: undefined, inherit: undefined,
        type: m.type, category: m.category, basePower: m.power, accuracy: m.accuracy || true, pp: m.pp, noPPBoosts: true,
        shortDesc: m.desc, desc: m.desc,
      }
      if (m.category === 'Status') Moves[m.id].basePower = 0
    }

    const nameOf = (id: string) => Pokedex[id]?.name ?? id
    const Items: Record<string, any> = {}
    for (const s of Object.values(p.species)) {
      // The built-in links would offer forms this game may not have.
      if (Dex.species.get(Pokedex[s.id].otherFormes?.[0]).isMega) delete Pokedex[s.id].otherFormes
      for (const m of s.mega ?? []) {
        if (!Pokedex[m.to]) continue
        Object.assign(Pokedex[m.to], { baseSpecies: nameOf(s.id), forme: 'Mega', isMega: true, ...(m.item ? { requiredItem: p.items[m.item]?.name } : { requiredMove: m.move }) })
        if (m.item && p.items[m.item]) {
          const id = this.stoneId(m.item)
          Items[id] ??= { name: id, num: 9000, gen, megaStone: {}, itemUser: [], onTakeItem: false, desc: '' }
          Items[id].megaStone[nameOf(s.id)] = nameOf(m.to)
          Items[id].itemUser.push(nameOf(s.id))
        } else if (m.move) Pokedex[s.id].otherFormes = [nameOf(m.to)]
      }
    }

    const changing = new Set(Object.values(p.species).flatMap((s) => (s.forms?.length ? [s.id, ...s.forms.map((f) => f.to)] : [])))
    const handlers = changing.size ? formHandlers(p) : {}
    for (const id of changing) if (Pokedex[id]) Object.assign(Pokedex[id], handlers)
    for (const s of Object.values(p.species)) for (const f of s.forms ?? []) if (f.when === 'dynamax') Pokedex[s.id].canGigantamax ??= Dex.species.get(f.to).canGigantamax ?? Dex.species.get(s.id).canGigantamax
    const huge = (Dex.data as any).Conditions.dynamax

    // Older rule sets don't know newer types; bring them along so any
    // type can be used with any generation's mechanics.
    const TypeChart: Record<string, any> = {}
    for (const [id, t] of Object.entries(Dex.data.TypeChart) as [string, any][]) {
      const old: any = base.data.TypeChart[id as keyof typeof base.data.TypeChart]
      TypeChart[id] = old && !old.isNonstandard
        ? { ...old, damageTaken: { ...t.damageTaken, ...old.damageTaken } }
        : { ...t, isNonstandard: null }
    }

    const code = (k: number) => (k === 0 ? 3 : k >= 2 ? 1 : k < 1 ? 2 : 0)
    for (const t of p.types ?? []) TypeChart[toID(t.id)] = { damageTaken: { [t.id]: 0 }, HPivs: {}, HPdvs: {} }
    for (const [from, row] of Object.entries(p.matchups ?? {})) for (const [to, k] of Object.entries(row)) {
      const t = TypeChart[toID(to)]
      if (t) t.damageTaken = { ...t.damageTaken, [from]: code(k) }
    }

    this.dex = Dex.mod(modId as any, {
      Scripts: { inherit: gen >= 9 ? 'gen9' : `gen${gen}`, gen, ...powerScripts(p, (Pokemon.prototype as any).getDynamaxRequest) },
      Conditions: { dynamax: hugeCondition(p, huge) },
      Pokedex, FormatsData, Moves, TypeChart, Items, Abilities,
    } as any)
    // The simulator knows nicknames for some ids; this game's own entries come first.
    const dex = this.dex as any, alias = dex.getAlias.bind(dex)
    dex.getAlias = (id: string) => (id in Pokedex || id in Moves || id in Items || id in Abilities ? undefined : alias(id))
    this.format = {
      id: modId, name: modId, effectType: 'Format', mod: modId, ruleset: [], banlist: [], unbanlist: [], restricted: [],
      gameType: 'singles', playerCount: 2, exists: true, debug: true,
    }
  }

  move(id: string): MoveInfo {
    const c = this.customMoves[id]
    if (c) return { id, name: c.name, type: c.type, category: c.category, power: c.power, accuracy: c.accuracy, pp: c.pp, desc: c.desc, builtin: false }
    return info(this.dex, id)
  }
  readonly ppOf = (id: string) => (id === 'struggle' ? 1 : this.move(id).pp || 5)

  abilityName(id: string) {
    if (this.ownAbilities[id]) return this.ownAbilities[id].name
    return this.dex.abilities.get(id).name || '—'
  }

  abilityDesc(id: string): string { const own = this.ownAbilities[id]; if (own) return wordsFor(own); const a = this.dex.abilities.get(id); return a.shortDesc || a.desc || '' }

  /** Damage multiplier of an attacking type against a set of types. */
  effectiveness(type: string, against: string[]): number {
    let k = 1
    for (const t of against) {
      const v = this.dex.types.get(t).damageTaken?.[type]
      k *= v === 1 ? 2 : v === 2 ? 0.5 : v === 3 ? 0 : 1
    }
    return k
  }
}

export { toID }
