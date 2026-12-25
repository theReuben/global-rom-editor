import { describe, expect, it } from 'vitest'
import { GameDex } from '../src/engine/battle/dex'
import { createMon } from '../src/engine/battle/mon'
import { BattleSession } from '../src/engine/battle/session'
import { typeId, typesOf } from '../src/engine/project'
import { starterProject } from '../src/starter'
import { TYPES } from '../src/engine/project'

describe('types of your own', () => {
  it('get an id the battle rules can use', () => {
    const p = starterProject('T')
    expect(typeId(p, 'Cosmic')).toBe('Cosmic')
    expect(typeId(p, 'fire')).toBe('Firex')
    expect(typeId(p, '???')).toBe('Own')
    p.types = [{ id: 'Cosmic', name: 'Cosmic', color: '#112233' }]
    expect(typeId(p, 'cosmic')).toBe('Cosmicx')
    expect(typesOf(p)).toHaveLength(TYPES.length + 1)
  })
  for (const mechanics of [3, 9] as const) it(`count in battle with generation ${mechanics} rules`, () => {
    const hit = (k: number) => {
      const p = starterProject('T'), [a, b] = Object.keys(p.species)
      p.rules.mechanics = mechanics
      p.types = [{ id: 'Cosmic', name: 'Cosmic', color: '#112233' }]
      p.matchups = { Cosmic: { Cosmic: k }, Normal: { Fire: 0 } }
      p.species[b].types = ['Cosmic']
      p.moves.beam = { id: 'beam', name: 'Beam', type: 'Cosmic', category: 'Physical', power: 40, accuracy: 0, pp: 10, desc: '', basedOn: 'tackle' } as any
      const gd = new GameDex(p), random = () => 0.5, foe = createMon(p, b, 50, gd.ppOf, { random })
      expect(gd.effectiveness('Cosmic', ['Cosmic'])).toBe(k)
      expect(gd.effectiveness('Normal', ['Fire'])).toBe(0)
      expect(gd.effectiveness('Water', ['Fire'])).toBe(2)
      const s = new BattleSession(p, gd, { party: [createMon(p, a, 50, gd.ppOf, { random, moves: ['beam'] })], foes: [foe], random, seed: [1, 2, 3, 4] })
      s.start()
      const full = foe.hp, e = s.act({ kind: 'move', slot: 0 }).find((x) => x.t === 'hp' && x.who === 'foe' && x.hit)
      return e?.t === 'hp' ? full - e.hp : 0
    }
    const usual = hit(1)
    expect(usual).toBeGreaterThan(0)
    expect(hit(2) / usual).toBeGreaterThan(1.7)
    expect(hit(0.5) / usual).toBeLessThan(0.65)
    expect(hit(0)).toBe(0)
  })
})
