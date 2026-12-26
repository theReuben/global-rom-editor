/** Puts the simulator's battle log into words, using its own message templates. */
import { DefaultText } from 'sim-text/default.mjs'
import { MovesText } from 'sim-text/moves.mjs'
import { AbilitiesText } from 'sim-text/abilities.mjs'
import { ItemsText } from 'sim-text/items.mjs'
import { toID } from '@pkmn/sim'

type Table = Record<string, Record<string, unknown> | undefined>
const T: Table[] = [DefaultText as unknown as Table, MovesText as unknown as Table, AbilitiesText as unknown as Table, ItemsText as unknown as Table]

export interface Names {
  /** "p1a: m0" → name to show. */
  mon(ident: string): string
  move(name: string): string
  ability(name: string): string
}

/** "move: Leech Seed" → "leechseed". */
export const effectId = (s: string | undefined) => toID((s ?? '').replace(/^(move|ability|item): ?/, ''))
const effectName = (s: string | undefined) => (s ?? '').replace(/^(move|ability|item): ?/, '')

function find(ids: (string | undefined)[], keys: string[]): string | null {
  for (const key of keys)
    for (const id of ids) {
      if (!id) continue
      for (const table of T) {
        const seen = new Set<string>()
        let cur = id
        for (;;) {
          const v = table[cur]?.[key]
          if (typeof v !== 'string') break
          if (!v.startsWith('#')) return v
          cur = v.slice(1)
          if (seen.has(cur)) break
          seen.add(cur)
        }
      }
    }
  return null
}

const STAT_WORDS: Record<string, string> = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed', accuracy: 'accuracy', evasion: 'evasiveness' }
const statName = (s: string) => STAT_WORDS[s] ?? s

function fill(t: string, vars: Record<string, string>): string {
  const s = t
    .replace(/\{INFLECT:(\w+):s=([^:}]*):p=([^}]*)\}/g, (_, k, one, many) => (vars[k] === '1' || k === 'STAT' ? one : many))
    .replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')
    .replace(/\*\*/g, '')
    .replace(/^\s*\((.*)\)\s*$/s, '$1')
    .trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Words for one log line, or null when it isn't worth a message. */
export function describe(line: string[], kw: Record<string, string>, n: Names): string | null {
  const [cmd, a, b, c] = line
  const vars: Record<string, string> = {
    POKEMON: a?.includes(': ') ? n.mon(a) : '', NICKNAME: a?.includes(': ') ? n.mon(a) : '',
    SOURCE: kw.of ? n.mon(kw.of) : '', TARGET: kw.of ? n.mon(kw.of) : '',
    TEAM: a?.startsWith('p1') ? 'your team' : 'the opposing team',
    PARTY: a?.startsWith('p1') ? 'your team' : 'the opposing team',
    EFFECT: effectName(kw.from), ITEM: effectName(kw.from), ABILITY: /^ability/.test(kw.from ?? '') ? n.ability(kw.from) : effectName(kw.from), MOVE: n.move(effectName(kw.from)),
  }
  const from = effectId(kw.from)
  const say = (ids: (string | undefined)[], ...keys: string[]) => {
    const t = find(ids, keys)
    return t ? fill(t, vars) : null
  }
  switch (cmd) {
    case 'cant':
      vars.MOVE = n.move(c ?? '')
      return say([effectId(b), 'default'], 'cant', 'cantNoMove')
    case '-fail':
      vars.STAT = c ? statName(c) : 'stats'
      if (b === 'unboost') return say(['unboost'], c ? 'fail' : 'failNoStat')
      return say([effectId(b)], 'alreadyStarted', 'fail') ?? say(['default'], 'fail')
    case '-notarget': return say(['default'], 'noTarget')
    case '-miss':
      if (b) { vars.POKEMON = n.mon(b); return say(['default'], 'miss') }
      vars.SOURCE = n.mon(a)
      return say(['default'], 'missNoPokemon')
    case '-immune': return say([from], 'block') ?? say(['default'], 'immune')
    case '-crit': return say(['default'], 'crit')
    case '-supereffective': return say(['default'], 'superEffective')
    case '-resisted': return say(['default'], 'resisted')
    case '-ohko': return say(['default'], 'ohko')
    case '-hitcount':
      vars.NUMBER = b
      return say(['default'], 'hitCount')
    case '-damage':
      if (!kw.from) return null
      if (kw.partiallytrapped !== undefined) return say(['default'], 'damageFromPartialTrapping')
      return say([from], 'damage') ?? (kw.from.startsWith('item:') ? say(['default'], 'damageFromItem') : say(['default'], 'damage'))
    case '-heal':
      if (kw.silent !== undefined) return null
      return say([from], 'heal') ?? (kw.from ? say(['default'], 'healFromEffect') : say(['default'], 'heal'))
    case '-sethp': return say([from], 'activate')
    case '-status': return say([b], kw.from?.startsWith('item:') ? 'startFromItem' : 'start', 'start')
    case '-curestatus': return a.includes('a: ') ? say([b], 'end') : null
    case '-cureteam': return say([from], 'activate')
    case '-boost':
    case '-unboost': {
      vars.STAT = statName(b)
      const by = Math.min(3, Number(c))
      const key = cmd.slice(1) + (by === 1 ? '' : by)
      return say(['default'], key)
    }
    case '-setboost': return say([from], 'boost')
    case '-swapboost': return say([from], 'swapBoost') ?? say(['default'], 'swapBoost')
    case '-copyboost': vars.TARGET = n.mon(b); return say(['default'], 'copyBoost')
    case '-clearboost':
    case '-clearpositiveboost':
    case '-clearnegativeboost': return kw.silent !== undefined ? null : say(['default'], 'clearBoost')
    case '-clearallboost': return say(['default'], 'clearAllBoost')
    case '-invertboost': return say(['default'], 'invertBoost')
    case '-weather':
      if (a === 'none') return null
      if (kw.upkeep !== undefined) return say([effectId(a)], 'upkeep')
      return say([effectId(a)], 'start')
    case '-fieldstart': return say([effectId(a)], 'start')
    case '-fieldend': return say([effectId(a)], 'end')
    case '-sidestart': return say([effectId(b)], 'start')
    case '-sideend': return say([effectId(b)], 'end')
    case '-start':
      if (kw.silent !== undefined) return null
      if (effectId(b) === 'typechange') { vars.TYPE = c ?? ''; return say(['default'], 'typeChange') }
      if (effectId(b).startsWith('perish')) { vars.NUMBER = effectId(b).slice(6); return say(['perishsong'], 'activate') }
      vars.MOVE = n.move(c ?? ''); vars.EFFECT = effectName(b)
      return say([effectId(b)], kw.fatigue !== undefined ? 'startFromFatigue' : 'start', 'start', 'activate')
    case '-end':
      if (kw.silent !== undefined) return null
      vars.EFFECT = effectName(b); vars.SOURCE = kw.of ? n.mon(kw.of) : vars.POKEMON
      return say([effectId(b)], 'end') ?? say(['default'], 'end')
    case '-activate':
      vars.TARGET = kw.of ? n.mon(kw.of) : vars.POKEMON
      vars.MOVE = n.move(c ?? ''); vars.EFFECT = effectName(b)
      if (['protect', 'detect', 'endure', 'substitute'].includes(effectId(b)) || !find([effectId(b)], ['activate']))
        return say([effectId(b)], 'block')
      return say([effectId(b)], 'activate')
    case '-singleturn': return say([effectId(b)], 'start', 'activate')
    case '-singlemove': return say([effectId(b)], 'start')
    case '-prepare': return say([effectId(b)], 'prepare')
    case '-mustrecharge': return null
    case '-item':
      vars.ITEM = b
      return say([from], 'addItem') ?? say(['default'], 'addItem')
    case '-enditem':
      vars.ITEM = b
      if (kw.eat !== undefined) return say(['default'], 'eatItem')
      return say([effectId(b)], 'end', 'activate') ?? say([from], 'removeItem') ?? say(['default'], 'removeItem')
    case '-ability':
      vars.ABILITY = n.ability(b)
      return say([effectId(b)], 'start') ?? say(['default'], 'abilityActivation')?.replace(/^\[|\]$/g, '') ?? null
    case '-transform': return say(['transform'], 'transform') ?? say(['default'], 'transform')
    case '-nothing': return 'But nothing happened!'
    case '-message': return a
  }
  return null
}
