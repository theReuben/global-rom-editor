import { describe, expect, it } from 'vitest'
import { createMon } from '../src/engine/battle/mon'
import { companions, evolutionFor, luck, timeOfDay, type Around } from '../src/engine/evolution'
import type { Evolution, EvolutionNeed } from '../src/engine/project'
import { tinyProject } from './studio-fixture'

const setup = (evolutions: Evolution[]) => { const p = tinyProject(); p.species.emberkit.evolutions = evolutions; return { p, m: createMon(p, 'emberkit', 10, () => 5, { random: () => 0.3 }) } }
const type = (id: string) => (id === 'vinewhip' ? 'Grass' : 'Normal')
const happens = (n: EvolutionNeed, a: Around = {}, change: (m: ReturnType<typeof createMon>) => void = () => {}) => { const { p, m } = setup([{ method: 'level', level: 1, to: 'leafling', needs: [n] }]); change(m); return evolutionFor(p, m, a, type)?.to === 'leafling' }

describe('evolution conditions', () => {
  it('follows the clock', () => {
    expect([5, 6, 10, 19, 20].map(timeOfDay)).toEqual(['night', 'morning', 'day', 'evening', 'night'])
    expect([happens({ k: 'time', is: 'night' }, { hour: 23 }), happens({ k: 'time', is: 'night' }, { hour: 12 }), happens({ k: 'time', is: 'night', not: true }, { hour: 12 })]).toEqual([true, false, true])
  })
  it('checks the Pokémon itself', () => {
    expect([happens({ k: 'hold', item: 'x' }, {}, (m) => { m.item = 'x' }), happens({ k: 'hold', item: 'x' }), happens({ k: 'hold', item: '' })]).toEqual([true, false, false])
    expect([happens({ k: 'friendship' }, {}, (m) => { m.friendship = 160 }), happens({ k: 'friendship' }, {}, (m) => { m.friendship = 159 })]).toEqual([true, false])
    expect([happens({ k: 'move', move: 'tackle' }), happens({ k: 'move', move: 'surf' }), happens({ k: 'moveType', type: 'Grass' }), happens({ k: 'moveType', type: 'Fairy' })]).toEqual([true, false, true, false])
    expect([happens({ k: 'gender', is: 'M' }, {}, (m) => { m.gender = 'M' }), happens({ k: 'gender', is: 'F' }, {}, (m) => { m.gender = 'M' })]).toEqual([true, false])
    expect([happens({ k: 'nature', is: 'calm' }, {}, (m) => { m.nature = 'Timid' }), happens({ k: 'nature', is: 'lively' }, {}, (m) => { m.nature = 'Jolly' })]).toEqual([true, true])
    expect(happens({ k: 'steps', steps: 1000 }, {}, (m) => { m.steps = 1000 })).toBe(true)
    expect((['attack', 'equal', 'defence'] as const).filter((is) => happens({ k: 'stats', is }))).toHaveLength(1)
  })
  it('splits individuals the same way every time', () => {
    const { m } = setup([]), l = luck(m)
    expect(luck(structuredClone(m))).toBe(l)
    const all = Array.from({ length: 4000 }, (_, i) => luck({ ...m, uid: `mon${i}` }))
    expect(all.filter((x) => x < 50).length / 4000).toBeCloseTo(0.5, 1)
  })
  it('checks the party, bag and place', () => {
    const { p, m } = setup([]), other = createMon(p, 'leafling', 5, () => 5)
    expect([happens({ k: 'member', species: 'leafling' }, { party: [m, other] }), happens({ k: 'member', species: 'leafling' }, { party: [m] }), happens({ k: 'memberType', type: 'Grass' }, { party: [other] })]).toEqual([true, false, true])
    expect([happens({ k: 'bag', item: 'ball', qty: 2 }, { bag: { ball: 2 } }), happens({ k: 'bag', item: 'ball', qty: 2 }, { bag: { ball: 1 } })]).toEqual([true, false])
    expect([happens({ k: 'map', map: 'town' }, { map: 'town' }), happens({ k: 'map', map: '' }, { map: '' })]).toEqual([true, false])
  })
  it('prefers the most specific match, and items only work when used', () => {
    const { p, m } = setup([{ method: 'level', level: 5, to: 'leafling' }, { method: 'level', level: 5, to: 'thornling', needs: [{ k: 'map', map: 'town' }] }, { method: 'item', item: 'stone', to: 'thornling' }, { method: 'other', to: 'thornling' }])
    expect([evolutionFor(p, m, {}, type)?.to, evolutionFor(p, m, { map: 'town' }, type)?.to, evolutionFor(p, m, {}, type, 'stone')?.to, evolutionFor(p, m, {}, type, 'potion')]).toEqual(['leafling', 'thornling', 'thornling', null])
  })
  it('brings companions along when their conditions are met', () => {
    const { p, m } = setup([{ method: 'extra', to: 'thornling', needs: [{ k: 'bag', item: 'ball', qty: 1 }] }])
    expect([evolutionFor(p, m, {}, type), companions(p, 'emberkit', m, { bag: { ball: 1 } }, type).length, companions(p, 'emberkit', m, {}, type).length]).toEqual([null, 1, 0])
  })
})
