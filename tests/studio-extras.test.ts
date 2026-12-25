import { afterEach, describe, expect, it } from 'vitest'
import { GameDex } from '../src/engine/battle/dex'
import { createMon } from '../src/engine/battle/mon'
import { BattleSession } from '../src/engine/battle/session'
import { inherited } from '../src/engine/nursery'
import { adoptState } from '../src/engine/state'
import { checkProject, type Block } from '../src/engine/project'
import { starterProject } from '../src/starter'
import { Player } from './studio-player'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const p0 = starterProject('T'), gd = new GameDex(p0), ids = Object.keys(p0.species), wild = p0.mapOrder.find((m) => p0.maps[m].encounters.list.length)!
const mon = (id = ids[0], level = 20) => createMon(p0, id, level, gd.ppOf, { random: rng(4) })

describe('safaris', () => {
  const meet = (balls: number, seed = 3) => new BattleSession(p0, gd, { party: [mon()], foes: [mon(ids[3], 5)], safari: { balls }, seed: [1, 2, 3, 4], random: rng(seed) })
  it('nobody is sent out or hurt; balls, bait and rocks decide', () => {
    const s = meet(30), start = s.start(), hp = s.party[0].hp
    expect(start.map((e) => e.t)).toEqual(['send', 'msg'])
    expect(s.problem({ kind: 'safari', what: 'bait' })).toBeNull()
    for (let i = 0; i < 200 && !s.result; i++) for (const e of s.act({ kind: 'safari', what: (['bait', 'rock', 'ball'] as const)[i % 3] })) expect(['msg', 'ball', 'end']).toContain(e.t)
    expect(['caught', 'run']).toContain(s.result)
    expect(s.party[0].hp).toBe(hp)
  })
  it('some are caught, some flee, and the last ball ends it', () => {
    const ends = Array.from({ length: 60 }, (_, k) => { const s = meet(30, k * 7919 + 1); s.start(); while (!s.result) s.act({ kind: 'safari', what: 'ball' }); return s.result })
    expect(new Set(ends)).toEqual(new Set(['caught', 'run']))
    const s = meet(1, 5); s.start(); s.act({ kind: 'safari', what: 'ball' })
    expect([s.result !== null, s.setup.safari!.balls]).toEqual([true, 0])
  })
  it('last for their steps, then do what comes after', async () => {
    const p = starterProject('T')
    g = new Player(p, { testing: { ghost: true, calm: true } })
    await g.run(20)
    const over: Block[] = [{ t: 'switch', id: 'over', on: true }]
    await g.play([{ t: 'safari', balls: 9, steps: 2, then: over }])
    expect(g.game.s.safari).toMatchObject({ balls: 9, steps: 2 })
    expect(adoptState(p, structuredClone(g.game.s)).safari!.steps).toBe(2)
    for (let i = 0; i < 6 && !g.game.s.switches.over; i++) { await g.press(i % 2 ? 'ArrowLeft' : 'ArrowRight', 3); await g.press(i % 2 ? 'ArrowLeft' : 'ArrowRight', 30); await g.until(() => !g!.game.busy, 300) }
    expect([g.game.s.switches.over, g.game.s.safari, g.said[g.said.length - 1]]).toEqual([true, undefined, 'Time’s up! Your safari is over.'])
  })
})

describe('roaming Pokémon', () => {
  it('leave after one turn, and stay hurt', () => {
    const foe = mon(ids[3], 60), s = new BattleSession(p0, gd, { party: [mon(ids[0], 10)], foes: [foe], shy: true, seed: [1, 2, 3, 4], random: rng(2) }), full = foe.hp
    s.start()
    const at = s.moves().findIndex((m) => m.category !== 'Status')
    s.act({ kind: 'move', slot: at })
    expect(s.result === 'run' || s.result === 'lose').toBe(true)
    expect(foe.hp).toBeLessThan(full)
  })
  it('keep to places with wild Pokémon, and stop when told', async () => {
    g = new Player(starterProject('T'), {})
    await g.run(20)
    await g.play([{ t: 'roam', species: ids[2], level: 30, on: true }])
    expect(g.game.s.roaming).toMatchObject([{ map: wild, mon: { species: ids[2], level: 30 } }])
    await g.play([{ t: 'roam', species: ids[2], level: 30, on: false }])
    expect(g.game.s.roaming).toEqual([])
  })
})

describe('a series of battles', () => {
  it('borrows strength, and gives the real party back as it was', async () => {
    const p = starterProject('T'), t = Object.keys(p.trainers)[0]
    g = new Player(p, { state: (s) => { s.party = [mon(ids[0], 9)] } })
    await g.run(20)
    const before = structuredClone(g.game.s.party), levels: number[] = [], money = g.game.s.money, game = g.game as any, fight: string[] = ['win', 'win']
    game.fight = async (foes: any[], tr: any, _m: string, _c: boolean, o: any) => { levels.push(game.s.party[0].level, foes[0].level); expect([tr.money, o.noExp]).toEqual([0, true]); game.s.party[0].hp = 1; return fight.shift() }
    const block: Block = { t: 'series', battles: 2, team: 1, level: 50, trainers: [t], then: [{ t: 'switch', id: 'won', on: true }], else: [{ t: 'switch', id: 'lost', on: true }] }
    await g.play([block])
    expect([levels, g.game.s.switches.won, g.game.s.party, g.game.s.money]).toEqual([[50, 50, 50, 50], true, before, money])
    fight.push('lose')
    await g.play([block])
    expect([g.game.s.switches.lost, g.game.s.party]).toEqual([true, before])
  })
  it('needs opponents', () => {
    const p = starterProject('T')
    p.start.intro = 'x'; p.events = { x: { id: 'x', name: 'X', script: [{ t: 'series', battles: 2, team: 1, level: 50, trainers: [], then: [], else: [] }] } }
    expect(checkProject(p).some((x) => /trainer/.test(x.text))).toBe(true)
  })
  it('winning teaches nothing', () => {
    const me = mon(ids[0], 60), xp = me.exp, s = new BattleSession(p0, gd, { party: [me], foes: [mon(ids[3], 2)], noExp: true, seed: [1, 2, 3, 4], random: rng(2) })
    s.start()
    for (let i = 0; i < 20 && !s.result; i++) s.act({ kind: 'move', slot: Math.max(0, s.moves().findIndex((m) => m.category !== 'Status')) })
    expect([s.result, me.exp]).toEqual(['win', xp])
  })
})

it('the Hall of Fame remembers a party', async () => {
  g = new Player(starterProject('T'), { state: (s) => { s.party = [mon(), mon(ids[1], 30)] } })
  await g.run(20)
  await g.play([{ t: 'fame' }])
  expect(g.game.s.fame).toMatchObject([{ party: [{ species: ids[0], level: 20 }, { species: ids[1], level: 30 }] }])
  const { [ids[0]]: _, ...rest } = p0.species
  expect(adoptState({ ...p0, species: rest }, structuredClone(g.game.s)).fame![0].party.length).toBe(1)
})

it('an Itemfinder points at what is buried', async () => {
  const p = starterProject('T'), m = p.maps[p.start.map]
  p.items.finder = { ...Object.values(p.items)[0], id: 'finder', name: 'Itemfinder', effect: { kind: 'finder' } }
  m.objects = [{ kind: 'item', id: 'h', name: 'Hidden', x: p.start.x + 3, y: p.start.y, item: 'finder', qty: 1, hidden: true }]
  g = new Player(p, {})
  await g.run(20)
  expect(g.game.fieldItem(p.items.finder)).toBeNull()
  await g.until(() => g!.said.length > 0 && !g!.game.busy)
  expect([g.game.world.player.dir, g.said[0]]).toEqual(['right', expect.stringContaining('responding')])
  g.game.s.done[`${m.id}/h`] = true; g.said = []
  g.game.fieldItem(p.items.finder)
  await g.until(() => g!.said.length > 0 && !g!.game.busy)
  expect(g.said[0]).toContain('no response')
})

it('eggs know what their parents could teach', () => {
  const s = p0.species[ids[0]], own = s.learnset.filter((l) => l.level > 5).map((l) => l.move)[0], a = mon(), b = mon()
  a.moves = b.moves = [{ id: own, pp: 5 }]
  expect(inherited(p0, { species: s.id, mother: a, father: b })).toContain(own)
  expect(inherited(p0, { species: s.id, mother: a, father: { ...b, moves: [] } })).not.toContain(own)
  const q = { ...p0, species: { ...p0.species, charmander: { ...s, id: 'charmander', learnset: [] } } }
  expect(inherited(q, { species: 'charmander', mother: { ...a, moves: [] }, father: { ...b, moves: [{ id: 'dragondance', pp: 5 }, { id: 'surf', pp: 5 }] } })).toEqual(['dragondance'])
})
