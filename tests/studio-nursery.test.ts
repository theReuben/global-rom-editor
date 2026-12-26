import { describe, expect, it, vi } from 'vitest'
import { GameDex } from '../src/engine/battle/dex'
import { createMon, healMon } from '../src/engine/battle/mon'
import { applyItem, BattleSession } from '../src/engine/battle/session'
import { careCost, childOf, comeHome, grownLevel, HATCH, layEgg, nurseryStep, youngest } from '../src/engine/nursery'
import { openSaves } from '../src/engine/saves'
import { newState } from '../src/engine/state'
import { starterProject } from '../src/starter'
import { Player } from './studio-player'

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const p = starterProject('T'), gd = new GameDex(p), ids = Object.keys(p.species)
for (const s of Object.values(p.species)) s.eggGroups = ['Field']
const grown = ids.find((id) => youngest(p, id) !== id)!
const mon = (id: string, gender: 'M' | 'F' = 'M', level = 20) => ({ ...createMon(p, id, level, gd.ppOf, { random: rng(4) }), gender })

describe('eggs', () => {
  it('take after the mother, from the start of her family', () => {
    const a = mon(grown, 'F'), b = mon(ids[0], 'M')
    expect(childOf(p, a, b)?.species).toBe(youngest(p, grown))
    expect(childOf(p, a, { ...b, gender: 'F' })).toBeNull()
    p.species[ids[0]].eggGroups = ['Undiscovered']
    expect(childOf(p, a, { ...b })).toBeNull()
    p.species[ids[0]].eggGroups = ['Ditto']
    expect(childOf(p, { ...a, gender: 'M' }, b)?.species).toBe(youngest(p, grown))
    p.species[ids[0]].eggGroups = ['Field']
  })
  it('turn up in time, and hatch after a long walk', () => {
    const s = newState(p), r = rng(9)
    s.nursery = { mons: [mon(grown, 'F'), mon(grown, 'M')], steps: [0, 0] }
    let n = 0
    while (!s.nursery.egg && n++ < 5000) nurseryStep(p, s, r)
    expect(n).toBeLessThan(5000)
    const egg = layEgg(p, s.nursery, gd.ppOf, r)!
    expect(egg).toMatchObject({ species: youngest(p, grown), level: 5, hp: 0, egg: HATCH })
    s.party = [mon(ids[0]), egg]
    for (let i = 1; i < HATCH; i++) expect(nurseryStep(p, s, r)).toBe(false)
    expect(nurseryStep(p, s, r)).toBe(true)
  })
  it('can neither battle nor be healed', () => {
    const egg = { ...mon(ids[0]), hp: 0, egg: 50 }
    healMon(p, egg, gd.ppOf)
    expect(egg.hp).toBe(0)
    expect(applyItem(p, { ...p.items.potion, effect: { kind: 'revive', percent: 50 } }, egg)).toBeNull()
  })
  it('and fainted Pokémon on the bench do not keep a lost battle going', () => {
    for (const at of [0, 1, 2]) {
      const party = [mon(ids[0], 'M', 3), mon(ids[1], 'M', 3), mon(ids[2], 'M', 3)]
      party.forEach((m, i) => { if (i !== at) m.hp = 0 })
      party[(at + 1) % 3].egg = 9
      const s = new BattleSession(p, gd, { party, foes: [mon(ids[0], 'M', 90)], random: rng(1), seed: [1, 2, 3, 4] })
      s.start()
      for (let i = 0; i < 60 && !s.result; i++) { expect(s.waiting).toBe('action'); s.act({ kind: 'move', slot: 0 }) }
      expect(s.result).toBe('lose')
    }
  })
  it('guests grow a point a step and cost by the level', () => {
    const m = mon(ids[0], 'M', 5), steps = 3000, to = grownLevel(p, m, steps)
    expect(to).toBeGreaterThan(5)
    expect(careCost(p, m, steps)).toBe(100 + 100 * (to - 5))
    comeHome(p, m, steps, gd.ppOf)
    expect(m.level).toBe(to)
    expect(m.moves.length).toBeLessThanOrEqual(4)
  })
})

describe('save files', () => {
  it('reads old saves and broken ones', () => {
    const old = newState(p)
    expect(openSaves(old).slots).toEqual([old, null, null])
    expect(openSaves(null).slots).toEqual([null, null, null])
    expect(openSaves({ format: 'slots', slots: [null, old, { junk: 1 }], last: 7 })).toMatchObject({ slots: [null, old, null], last: 2 })
  })
})

describe('in the game', () => {
  const field = () => {
    const q = starterProject('T'), m = q.maps[q.start.map]
    m.objects = []; m.encounters = { rate: 0, list: [] }
    m.solid.fill(2)
    q.start.x = 3; q.start.y = 3
    return q
  }
  it('the first Pokémon follows a step behind and never blocks the way', async () => {
    const q = field(), first = Object.keys(q.species)[0]
    q.rules.follow = true
    q.species[first].walk = q.start.sprite
    const g = new Player(q, { state: (s) => { s.party = [createMon(q, first, 5, gd.ppOf)] } })
    await g.run(30)
    const w = g.game.world, walk = async (code: string) => { (g as any).key('keydown', code); await g.run(8); (g as any).key('keyup', code); await g.run(30) }
    await walk('ArrowRight'); await walk('ArrowRight')
    expect(Math.abs(w.pal!.x - w.player.x) + Math.abs(w.pal!.y - w.player.y)).toBe(1)
    const x = w.player.x
    await walk('ArrowLeft'); await walk('ArrowLeft')
    expect(w.player.x).toBeLessThan(x)
  })
  it('something can be picked every so often', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1e12)
    const q = field(), item = Object.keys(q.items)[0]
    const g = new Player(q, {})
    await g.run(30)
    const pick = async (place: string) => { const done = g.game.run([{ t: 'every', hours: 24, key: 'k', then: [{ t: 'giveItem', item, qty: 1 }], else: [] }], null, place); let over = false; void done.then(() => { over = true }); await g.until(() => over) }
    const had = g.game.s.bag[item] ?? 0
    await pick('a'); await pick('a'); await pick('b')
    expect(g.game.s.bag[item]).toBe(had + 2)
    vi.setSystemTime(1e12 + 25 * 3600_000)
    await pick('a')
    expect(g.game.s.bag[item]).toBe(had + 3)
    vi.useRealTimers()
  })
  it('keys can be changed', async () => {
    const g = new Player(field(), {})
    await g.run(30)
    g.game.input.setKeys({ right: 'KeyL' })
    const x = g.game.world.player.x
    ;(g as any).key('keydown', 'KeyL'); await g.run(20); (g as any).key('keyup', 'KeyL'); await g.run(20)
    expect(g.game.world.player.x).toBeGreaterThan(x)
  })
})
