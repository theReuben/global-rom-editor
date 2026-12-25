import { describe, expect, it } from 'vitest'
import { GameDex } from '../src/engine/battle/dex'
import { tell } from '../src/engine/battle/abilities'
import { createMon } from '../src/engine/battle/mon'
import { BattleSession, type BattleEvent } from '../src/engine/battle/session'
import { addFromPack, emptyPack } from '../src/import/library'
import { checkProject, type AbilityPart } from '../src/engine/project'
import { starterProject } from '../src/starter'

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const words = (ev: BattleEvent[]) => ev.flatMap((e) => (e.t === 'msg' ? [e.text] : [])).join('\n')
const lost = (ev: BattleEvent[], who: string) => { let hp = 0; for (const e of ev) if (e.t === 'hp' && e.who === who && e.hit && !hp) hp = e.max - e.hp; return hp }

/** One turn: whoever has the ability on `side`, each using one move. */
function turn(gen: number, side: 'you' | 'foe', parts: AbilityPart[], mine: string, theirs: string, o: { basedOn?: string; seed?: number; hp?: number; turns?: number } = {}) {
  const p = starterProject('T')
  p.rules.mechanics = gen as never
  p.abilities = { customnew: { id: 'customnew', name: 'Brave Heart', desc: '', basedOn: o.basedOn ?? '', parts } }
  const ids = Object.keys(p.species)
  for (const id of ids) p.species[id].abilities = ['', '', '']
  const gd = new GameDex(p), one = (i: number, move: string, own: boolean) => { const m = createMon(p, ids[i], 30, gd.ppOf, { random: rng(1), moves: [move], perfect: true }); m.ability = own ? 'customnew' : ''; return m }
  const you = one(0, mine, side === 'you'), foe = one(1, theirs, side === 'foe')
  if (o.hp) you.hp = Math.ceil(you.hp * o.hp)
  const s = new BattleSession(p, gd, { party: [you], foes: [foe], random: rng(5), seed: [o.seed ?? 3, 2, 3, 4] })
  const start = s.start(), ev = []
  for (let i = 0; i < (o.turns ?? 1); i++) ev.push(...s.act({ kind: 'move', slot: 0 }))
  return { start, ev, s, you, foe, gd }
}

describe.each([3, 9])('abilities people make (generation %i rules)', (gen) => {
  it('change what moves of a type do, either way', () => {
    const plain = lost(turn(gen, 'you', [], 'surf', 'splash').ev, 'foe')
    expect(plain).toBeGreaterThan(0)
    expect(lost(turn(gen, 'you', [{ do: 'power', type: 'Water', times: 2, when: 'always' }], 'surf', 'splash').ev, 'foe')).toBeGreaterThan(plain * 1.6)
    expect(lost(turn(gen, 'you', [{ do: 'power', type: 'Fire', times: 2, when: 'always' }], 'surf', 'splash').ev, 'foe')).toBe(plain)
    expect(lost(turn(gen, 'you', [{ do: 'power', type: '', times: 2, when: 'low' }], 'surf', 'splash').ev, 'foe')).toBe(plain)
    expect(lost(turn(gen, 'you', [{ do: 'power', type: '', times: 2, when: 'low' }], 'surf', 'splash', { hp: 0.2 }).ev, 'foe')).toBeGreaterThan(plain * 1.6)
    expect(lost(turn(gen, 'foe', [{ do: 'shield', type: 'Water', times: 0.5 }], 'surf', 'splash').ev, 'foe')).toBeLessThan(plain * 0.7)
    expect(lost(turn(gen, 'foe', [{ do: 'shield', type: 'Water', times: 0 }], 'surf', 'splash').ev, 'foe')).toBe(0)
    expect(lost(turn(gen, 'you', [{ do: 'stat', stat: 'spa', times: 2 }], 'surf', 'splash').ev, 'foe')).toBeGreaterThan(plain * 1.6)
  })
  it('act on coming in, and say their own name', () => {
    const r = turn(gen, 'you', [{ do: 'enter', who: 'foes', stat: 'atk', by: -1 }, { do: 'weather', kind: 'raindance' }], 'splash', 'splash')
    expect(words(r.start)).toContain('Brave Heart')
    expect(words(r.start)).not.toContain('customnew')
    expect(words(r.start)).toMatch(/Attack fell/)
    expect(words(r.start)).toMatch(/rain/i)
  })
  it('protect, hurt back, heal and climb', () => {
    expect(words(turn(gen, 'foe', [{ do: 'safe', status: 'psn' }], 'toxic', 'splash').ev)).not.toMatch(/poisoned/)
    expect(turn(gen, 'you', [{ do: 'touch', status: 'par', chance: 100 }], 'splash', 'tackle').s.active('foe', 0)).toBeTruthy()
    expect(words(turn(gen, 'you', [{ do: 'touch', status: 'par', chance: 100 }], 'splash', 'tackle').ev)).toMatch(/paraly/i)
    const healed = turn(gen, 'you', [{ do: 'turn', percent: 10 }], 'splash', 'splash', { hp: 0.5 }).ev.filter((e) => e.t === 'hp' && e.who === 'you' && !e.hit)
    expect(healed.length).toBe(1)
    expect(words(turn(gen, 'you', [{ do: 'rise', on: 'turn', stat: 'spe', by: 1 }], 'splash', 'splash', { turns: 2 }).ev)).toMatch(/Speed rose/)
  })
  it('add to a built-in ability', () => {
    const r = turn(gen, 'you', [{ do: 'enter', who: 'self', stat: 'def', by: 1 }], 'splash', 'splash', { basedOn: 'intimidate' })
    expect(words(r.start)).toMatch(/Attack fell[\s\S]*Defense rose/)
  })
})

it('describe themselves, travel with their Pokémon, and are missed when gone', () => {
  const p = starterProject('T'), a = { id: 'customglow', name: 'Glow', desc: '', basedOn: '', parts: [{ do: 'turn', percent: 6 }] as AbilityPart[] }
  expect(tell(a.parts[0])).toBe('Restores 6% of its HP each turn.')
  const s = { ...Object.values(p.species)[0], id: 'glowy', name: 'Glowy', abilities: ['customglow', '', ''] as [string, string, string], evolutions: [], learnset: [] }
  const pack = { ...emptyPack('mine', 'Mine'), species: { glowy: s }, abilities: { customglow: a } }
  const q = addFromPack(p, pack, new Map(), { species: ['glowy'] }).project
  expect(q.abilities?.customglow.name).toBe('Glow')
  expect(checkProject(q).some((x) => /Glowy has an ability/.test(x.text))).toBe(false)
  expect(checkProject({ ...q, abilities: {} }).some((x) => /Glowy has an ability/.test(x.text))).toBe(true)
})
