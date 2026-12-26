import { afterEach, describe, expect, it } from 'vitest'
import { emptyMap, kindAt, LAYERS, type Dir, type TileKind } from '../src/engine/project'
import { connect, resizeMap } from '../src/engine/build'
import { World, entity } from '../src/engine/world'
import { createMon } from '../src/engine/battle/mon'
import { waysUp } from '../src/import/maps'
import { holds, newState } from '../src/engine/state'
import { gatesOf, groundRoutine, puzzlesOf } from '../src/import/puzzles'
import { layGround } from '../src/import/ground'
import { starterProject } from '../src/starter'
import { Player } from './studio-player'

/** One row or more of tiles, one letter each. */
const KEY: Record<string, TileKind> = { '.': 'floor', '#': 'wall', i: 'ice', '>': 'push-right', v: 'spin-down', r: 'spin-right', s: 'spin-stop', '~': 'water', d: 'deep', c: 'current-right', t: 'thin', x: 'cracked' }
function room(rows: string[]) {
  const p = starterProject('T'), kinds = Object.values(KEY)
  p.tilesets.k = { ...Object.values(p.tilesets)[0], id: 'k', kinds: Object.fromEntries(kinds.map((k, i) => [i, k])) }
  const m = emptyMap('room', 'Room', rows[0].length, rows.length, 'k')
  rows.forEach((r, y) => [...r].forEach((ch, x) => { m.layers.ground[y * m.w + x] = kinds.indexOf(KEY[ch]) + 1 }))
  p.maps.room = m; p.mapOrder.push('room')
  p.items.raft = { ...Object.values(p.items)[0], id: 'raft', effect: { kind: 'tool', move: 'surf' } }
  p.items.tank = { ...p.items.raft, id: 'tank', effect: { kind: 'tool', move: 'dive' } }
  p.startItems = [{ item: 'raft', qty: 1 }, { item: 'tank', qty: 1 }]
  Object.assign(p.start, { map: 'room', x: 0, y: 0, dir: 'right' as Dir, intro: undefined })
  return { p, m }
}
let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const at = () => [g!.game.world.player.x, g!.game.world.player.y]
const tap = async (key: string, n = 14) => { (g as any).key('keydown', key); await g!.run(n); (g as any).key('keyup', key); await g!.run(90) }

describe('ground that moves you', () => {
  it('ice carries you to the other side, and to a wall', async () => {
    const { p } = room(['.iiii.#'])
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight')
    expect(at()).toEqual([5, 0])
  })
  it('spinners change direction until a stopping tile', async () => {
    const { p } = room(['.v..', '....', '.r.s', '....'])
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 20)
    expect(at()).toEqual([3, 2])
    expect(g.game.world.spinning).toBeNull()
  })
  it('thin floor holds once, then drops you to the map below', async () => {
    const { p, m } = room(['.t.'])
    p.maps.under = { ...emptyMap('under', 'Under', 3, 1, 'k'), }
    m.hole = { map: 'under' }
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 12)
    expect([...g.game.world.cracks]).toEqual([1])
    await tap('ArrowRight', 12); await tap('ArrowLeft', 20); await g.run(120)
    expect(g.game.s.map).toBe('under')
  })
  it('dives in deep water and surfaces again', async () => {
    const { p, m } = room(['.dd'])
    p.maps.sea = { ...emptyMap('sea', 'Sea', 3, 1, 'k'), surface: { map: 'room' } }
    m.dive = { map: 'sea' }
    g = new Player(p, {}); await g.run(30)
    for (const to of ['sea', 'room']) {
      for (let i = 0; i < 60 && g.game.s.map !== to; i++) { (g as any).key('keydown', 'KeyZ'); await g.run(3); (g as any).key('keyup', 'KeyZ'); await g.run(20) }
      expect(g.game.s.map).toBe(to)
    }
  })
  it('comes up somewhere else from a spot that has its own way up', async () => {
    const { p } = room(['ddd'])
    p.maps.cave = { ...emptyMap('cave', 'Cave', 3, 1, 'k'), layers: structuredClone(p.maps.room.layers), dive: { map: 'sea', at: { x: 2, y: 0 } } }
    p.maps.sea = emptyMap('sea', 'Sea', 3, 1, 'k')
    waysUp(p.maps, new Map([['sea', [{ map: 'room', at: { x: 1, y: 0 } }, { map: 'cave', at: { x: 1, y: 0 } }]]]))
    expect(p.maps.sea.surface).toEqual({ map: 'room', at: { x: 1, y: 0 }, also: [{ x: 2, y: 0, map: 'cave', at: { x: 1, y: 0 } }] })
    for (const [x, to] of [[0, 'room'], [2, 'cave']] as const) {
      p.start = { ...p.start, map: 'sea', x, y: 0 }
      g = new Player(p, {}); await g.run(30)
      for (let i = 0; i < 60 && g.game.s.map === 'sea'; i++) { (g as any).key('keydown', 'KeyZ'); await g.run(3); (g as any).key('keyup', 'KeyZ'); await g.run(20) }
      expect(g.game.s.map).toBe(to)
    }
  })
  it('knows who leads the party and who comes last', () => {
    const { p } = room(['..']), s = newState(p), [a, b] = Object.keys(p.species)
    s.party = [createMon(p, a, 5, () => 5), createMon(p, b, 5, () => 5)]
    expect([holds(s, { kind: 'first', id: a, value: true, and: [{ kind: 'last', id: b, value: true }] }), holds(s, { kind: 'first', id: b, value: true }), holds(s, { kind: 'last', id: a, value: false })]).toEqual([true, false, true])
  })
})

describe('bridges and sides', () => {
  const world = (rows: string[], x: number, y: number, set: (m: ReturnType<typeof emptyMap>) => void) => {
    const { p, m } = room(rows)
    set(m)
    const w = new World(p, newState(p), entity('player', x, y, 'right'))
    const go = (...d: Dir[]) => d.map((k) => { const r = w.tryStep(w.player, k).kind; if (r === 'ok') { w.begin(w.player, k, 1); w.player.mv = null } return r })
    return { w, go }
  }
  it('is walked over one way and passed under the other', () => {
    const over = world(['#.#', '...', '#.#'], 0, 1, (m) => { m.solid[4] = 3 })
    expect(over.go('right')).toEqual(['ok'])
    expect(over.w.player.high).toBe(true)
    expect(over.go('down', 'right')).toEqual(['blocked', 'ok'])
    expect(over.w.player.high).toBe(false)
    const under = world(['#.#', '...', '#.#'], 1, 0, (m) => { m.solid[4] = 3 })
    expect(under.go('down')).toEqual(['ok'])
    expect(under.w.player.high).toBe(false)
    expect(under.go('right', 'down')).toEqual(['blocked', 'ok'])
  })
  it('crosses water without swimming', () => {
    const { w, go } = world(['.~.'], 0, 0, (m) => { m.solid[1] = 3 })
    expect(go('right')).toEqual(['ok'])
    expect(w.wet(w.player)).toBe(false)
  })
  it('stops at a closed side, from either tile, and keeps it when the map grows', () => {
    const { w, go } = world(['...'], 0, 0, (m) => { m.edges = { 1: 1 } })
    expect(go('right', 'right')).toEqual(['ok', 'blocked'])
    w.player.x = 2
    expect(go('left')).toEqual(['blocked'])
    const m = w.map
    resizeMap(w.p, m, 5, 2, 1, 1)
    expect(m.edges).toEqual({ 7: 1 })
  })
})

it('reads heights: bridges, cliff edges, and none of either on flat ground', () => {
  const look = () => ({ slot: 0, ground: 0, over: 1, kind: 'floor' as const, does: 'NORMAL' })
  const sheets = { mark: (_: unknown, __: unknown, solid: boolean) => (solid ? 1 : 0) } as never
  const m = emptyMap('a', 'A', 3, 3, 'k'), H = (n: number) => n << 12, W = 0xc00
  //  low      wall-high bridge high     low
  layGround(m, { ids: [], look } as never, [H(3) | W, H(3), H(3) | W, H(4), H(15), H(4), H(3) | W, H(3), H(3) | W], sheets)
  expect(m.solid[4]).toBe(3)
  expect(m.edges).toBeUndefined()
  expect(m.layers.over[3]).toBe(0) // people up there stand in front
  expect(m.layers.detail[3]).toBeGreaterThan(0)
  const c = emptyMap('b', 'B', 2, 1, 'k')
  layGround(c, { ids: [], look } as never, [H(3), H(4)], sheets)
  expect(c.edges).toEqual({ 0: 1 })
})

describe('gates, swapped tiles and walks across maps', () => {
  it('a turning gate swings round, unless a wall is in the way', async () => {
    const { p, m } = room(['....', '....', '....', '....'])
    // One arm pointing up from the post between the first two columns.
    m.objects.push({ kind: 'gate', id: 'gate1', name: 'Gate', x: 1, y: 2, arms: [1, 0, 0, 0], turn: 0 })
    Object.assign(p.start, { x: 0, y: 1 })
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 6)
    expect([at(), g.game.world.gates[0].turn]).toEqual([[1, 1], 1])
    g.stop()
    m.solid[2 * m.w + 1] = 1
    m.objects[m.objects.length - 1] = { kind: 'gate', id: 'gate1', name: 'Gate', x: 1, y: 2, arms: [1, 1, 0, 0], turn: 0 }
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 6)
    expect([at(), g.game.world.gates[0].turn]).toEqual([[0, 1], 0])
  })
  it('swaps tiles back and forth', async () => {
    const { p, m } = room(['....', '....'])
    const a = [...LAYERS.map((l) => m.layers[l][3]), 0] as never, b = [...LAYERS.map((l) => m.layers[l][3]), 1] as never
    m.objects.push({ kind: 'trigger', id: 't', name: 'T', x: 1, y: 0, w: 1, h: 1, once: false, script: [{ t: 'swap', cells: [{ x: 3, y: 0, a, b }] }] })
    g = new Player(p, {}); await g.run(30)
    const shut = () => kindAt(p, g!.game.world.map, 3, 0) === 'wall'
    expect(shut()).toBe(false)
    await tap('ArrowRight', 6); expect(shut()).toBe(true)
    await tap('ArrowLeft', 14); expect(at()).toEqual([0, 0]); await tap('ArrowRight', 14); expect(at()).toEqual([1, 0]); expect(shut()).toBe(false)
  })
  it('an event can walk the player into the next map and carry on there', async () => {
    const { p, m } = room(['....', '....'])
    p.maps.next = { ...structuredClone(m), id: 'next', name: 'Next', objects: [] }; p.mapOrder.push('next')
    connect(p, 'room', 'east', 'next', 0)
    m.objects.push({ kind: 'trigger', id: 't', name: 'T', x: 1, y: 0, w: 1, h: 1, once: true, script: [{ t: 'move', who: 'player', steps: ['right', 'right', 'right', 'right'], wait: true }, { t: 'switch', id: 'done', on: true }] as never })
    p.switches.done = { id: 'done', name: 'Done' } as never
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 6); await g.run(200)
    expect([g.game.s.map, at(), g.game.s.switches.done]).toEqual(['next', [1, 0], true])
  })
})

describe('things that get pushed, picked up and remembered', () => {
  const boulder = (x: number, script: unknown[] = []) => ({ kind: 'character', id: 'rock', name: 'Boulder', x, y: 0, sprite: 'hero', dir: 'down', movement: 'still', trainer: null, obstacle: 'strength', script, showIf: null }) as never
  const strong = (p: ReturnType<typeof room>['p']) => { p.items.arm = { ...p.items.raft, id: 'arm', effect: { kind: 'tool', move: 'strength' } }; p.startItems = [...(p.startItems ?? []), { item: 'arm', qty: 1 }]; p.switches.hit = 'Hit'; p.switches.fell = 'Fell' }
  it('a boulder presses what it lands on; walking there does nothing', async () => {
    const { p, m } = room(['....'])
    strong(p)
    const plate = { kind: 'trigger', id: 'plate', name: 'Plate', x: 2, y: 0, w: 1, h: 1, once: false, when: 'push', script: [{ t: 'switch', id: 'hit', on: true }], showIf: null } as never
    m.objects = [plate]
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 3); await tap('ArrowRight', 3)
    expect([at(), g.game.s.switches.hit]).toEqual([[2, 0], undefined])
    g.stop()
    m.objects = [plate, boulder(1)]
    g = new Player(p, {}); await g.run(30)
    await tap('ArrowRight', 3)
    expect([at(), g.game.s.switches.hit]).toEqual([[0, 0], true])
  })
  it('a boulder with something to do goes down a hole, and others stop short', async () => {
    for (const script of [[], [{ t: 'switch', id: 'fell', on: true }]]) {
      const { p, m } = room(['....'])
      strong(p)
      m.objects = [boulder(1, script), { kind: 'door', id: 'hole', name: 'Hole', x: 2, y: 0, to: { map: 'room', x: 0, y: 0, dir: 'down' }, exit: null, showIf: null }]
      g = new Player(p, {}); await g.run(30)
      await tap('ArrowRight', 3)
      expect(g.game.s.switches.fell).toBe(script.length ? true : undefined)
      expect(g.game.world.entityAt(1, 0) === null).toBe(script.length > 0)
      g.stop()
    }
  })
  it('doors, items and events leave word of what happened', async () => {
    const { p, m } = room(['.....'])
    p.variables = { way: 'Way', two: 'Two' }; p.switches.got = 'Got'
    m.objects = [{ kind: 'item', id: 'i', name: 'Item', x: 1, y: 0, item: 'raft', qty: 1, sets: 'got', showIf: null }, { kind: 'door', id: 'd', name: 'Door', x: 2, y: 0, to: { map: 'room', x: 3, y: 0, dir: 'right' }, exit: null, sets: { id: 'way', value: 7 }, showIf: null },
      { kind: 'trigger', id: 't', name: 'T', x: 4, y: 0, w: 1, h: 1, once: true, script: [{ t: 'var', id: 'two', op: 'set', value: 0, from: 'way' }, { t: 'rest', map: 'room', x: 4, y: 0, dir: 'up' }, { t: 'heal', stay: true }], showIf: null }]
    g = new Player(p, {}); await g.run(30)
    await tap('KeyZ', 3); await tap('KeyZ', 3)
    expect(g.game.s.switches.got).toBe(true)
    await tap('ArrowRight', 3); await tap('ArrowRight', 3); await g.run(120)
    if (at()[0] < 4) await tap('ArrowRight', 3)
    expect(g.game.s.vars).toMatchObject({ way: 7, two: 7 })
    expect(g.game.s.rest).toMatchObject({ x: 4, dir: 'up' })
  })
})

describe('puzzles read from code', () => {
  it('finds the switches, beams and gates by name', () => {
    const src = `
static const struct RotatingGatePuzzle sRotatingGate_FortreePuzzleConfig[] = {
    { .x = 6, .y = 7, .shape = GATE_SHAPE_T1, .orientation = GATE_ORIENTATION_90, },
};`
    expect(gatesOf(src, 'Nowhere')).toEqual([])
    const code = 'const struct UCoords8 sMauvilleGymSwitchCoords[] = {\n {0 + MAP_OFFSET, 15 + MAP_OFFSET},\n {4 + MAP_OFFSET, 12 + MAP_OFFSET},\n};\nvoid MauvilleGymSetDefaultBarriers(void)\n{\n    for (y = 5 + MAP_OFFSET; y < 17 + MAP_OFFSET; y++)\n for (x = 0 + MAP_OFFSET; x < 9 + MAP_OFFSET; x++)\n case METATILE_MauvilleGym_On:\n MapGridSetMetatileIdAt(x, y, METATILE_MauvilleGym_Off);\n}'
    const ids: Record<string, number> = { METATILE_MauvilleGym_PressedSwitch: 7, METATILE_MauvilleGym_RaisedSwitch: 8 }
    const puzzles = puzzlesOf(code, '', (n) => ids[n] ?? null), place = { map: 'M', w: 9, h: 20, at: () => ({ id: 8, solid: false }), tile: (id: number) => [id, 0, 0, 0] as never }
    expect(groundRoutine(puzzles, 'MauvilleGymPressSwitch', 1, place)).toEqual([{ t: 'tile', x: 0, y: 15, cells: [8, 0, 0, 0] }, { t: 'tile', x: 4, y: 12, cells: [7, 0, 0, 0] }])
    expect(groundRoutine(puzzles, 'MauvilleGymPressSwitch', 1, { ...place, at: () => ({ id: 3, solid: false }) })).toBeNull()
    expect(groundRoutine(puzzles, 'SomethingElse', 1, place)).toBeNull()
  })
})
