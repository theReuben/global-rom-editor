import { describe, expect, it } from 'vitest'
import { addBuilding, brush, connect, rectCells, removeMap, resizeMap } from '../src/engine/build'
import { cellTile, checkProject, emptyMap, kindAt } from '../src/engine/project'
import { adoptState, holds, newState, obtain } from '../src/engine/state'
import { BLOB_MASKS, eraseCells, terrainFromNine } from '../src/engine/terrain'
import { createMon } from '../src/engine/battle/mon'
import { entity, World } from '../src/engine/world'
import { blankProject, starterProject } from '../src/starter'
import { starterAssetPaths } from '../src/starter/files'
import { builtinMoves } from '../src/engine/battle/dex'
import { tinyProject } from './studio-fixture'

describe('starter project', () => {
  const p = starterProject('Test')
  it('has no problems, and every picture exists', () => {
    const files = new Map(starterAssetPaths.map((k) => [k, new Uint8Array()]))
    expect(checkProject(p, files)).toEqual([])
    const used = [...Object.values(p.species).flatMap((s) => Object.values(s.sprites)), ...Object.values(p.items).map((i) => i.icon), ...Object.values(p.characters).map((c) => c.image), ...Object.values(p.trainers).map((t) => t.sprite), ...Object.values(p.tilesets).map((t) => t.image)]
    expect(used.filter((f) => !files.has(f!))).toEqual([])
  })
  it('only teaches moves that exist', () => {
    const known = new Set(builtinMoves(9).map((m) => m.id))
    expect(Object.values(p.species).flatMap((s) => s.learnset.map((l) => l.move)).filter((m) => !known.has(m))).toEqual([])
  })
  it('can be walked from bed to the end of the route', () => {
    // Flood across tiles, doors, edges and ledges like a player would.
    const s = newState(p)
    const me = entity('player', 0, 0, 'down')
    const w = new World(p, s, me)
    const seen = new Set<string>()
    const queue: [string, number, number][] = [[p.start.map, p.start.x, p.start.y]]
    while (queue.length) {
      const [map, x, y] = queue.pop()!
      if (seen.has(`${map}:${x},${y}`)) continue
      seen.add(`${map}:${x},${y}`)
      w.enter(map)
      Object.assign(me, { x, y })
      const door = w.objectAt(x, y, 'door')
      if (door?.kind === 'door' && door.to) queue.push([door.to.map, door.to.x, door.to.y])
      for (const d of ['up', 'down', 'left', 'right'] as const) {
        const r = w.tryStep(me, d), [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[d]
        if (r.kind === 'ok') queue.push([map, x + dx, y + dy])
        if (r.kind === 'hop') queue.push([map, x + dx * 2, y + dy * 2])
        if (r.kind === 'cross') queue.push([r.map.id, r.x, r.y])
      }
    }
    const reached = (m: string) => [...seen].some((k) => k.startsWith(m + ':'))
    for (const m of p.mapOrder) expect(reached(m), m).toBe(true)
    expect(seen.has('willowpath:15,8')).toBe(true)
    // Every person, sign and item can be reached from a neighbouring tile (or across a counter).
    for (const m of Object.values(p.maps)) for (const o of m.objects) {
      if (o.kind === 'door' || o.kind === 'trigger') continue
      const near = [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 2], [2, 0], [-2, 0]].some(([dx, dy]) => seen.has(`${m.id}:${o.x + dx},${o.y + dy}`))
      expect(near, `${m.name}: ${o.name}`).toBe(true)
    }
    // Nobody stands inside a wall.
    for (const m of Object.values(p.maps)) for (const o of m.objects) if (o.kind === 'character') expect(kindAt(p, m, o.x, o.y), `${m.name}: ${o.name}`).not.toBe('wall')
  })
  it('makes a valid blank project', () => expect(checkProject(blankProject('x'))).toEqual([]))
})

describe('world rules', () => {
  const setup = () => {
    const p = tinyProject(), s = newState(p), me = entity('player', 2, 2, 'down')
    return { p, s, me, w: new World(p, s, me), m: p.maps.town }
  }
  it('blocks walls and map edges, and hops ledges one way', () => {
    const { w, me, m } = setup()
    m.layers.ground[2 * 8 + 3] = 2 // tile 1: wall
    m.layers.ground[3 * 8 + 2] = 4 // tile 3: ledge
    expect(w.tryStep(me, 'right').kind).toBe('blocked')
    expect(w.tryStep(me, 'down').kind).toBe('hop')
    Object.assign(me, { x: 2, y: 4 })
    expect(w.tryStep(me, 'up').kind).toBe('blocked')
    Object.assign(me, { x: 0, y: 0 })
    expect(w.tryStep(me, 'left').kind).toBe('blocked')
  })
  it('crosses into a joined map at the right spot', () => {
    const { p, w, me } = setup()
    p.maps.north = emptyMap('north', 'North', 12, 5, 'tiles', 1)
    connect(p, 'town', 'north', 'north', -3)
    Object.assign(me, { x: 2, y: 0 })
    expect(w.tryStep(me, 'up')).toMatchObject({ kind: 'cross', x: 5, y: 4 })
    expect(p.maps.north.connections.south).toEqual({ map: 'town', offset: 3 })
  })
  it('spots the player only in a clear line', () => {
    const { p, s, w, me, m } = setup()
    m.objects.push({ kind: 'character', id: 't', name: 'T', x: 2, y: 0, sprite: 'hero', dir: 'down', movement: 'still', script: [], trainer: { id: 'rival', sight: 3 } })
    w.enter('town', true)
    expect(w.spotted()).toHaveLength(1)
    me.x = 3
    expect(w.spotted()).toHaveLength(0)
    me.x = 2
    s.beaten.rival = true
    expect(w.spotted()).toHaveLength(0)
    void p
  })
  it('keeps extra Pokémon in storage', () => {
    const { p, s } = setup()
    for (let i = 0; i < 6; i++) expect(obtain(s, createMon(p, 'leafling', 5, () => 5))).toBe('party')
    expect(obtain(s, createMon(p, 'leafling', 5, () => 5))).toBe('box')
  })
  it('opens old saves after the game changed', () => {
    const { p, s } = setup()
    obtain(s, createMon(p, 'leafling', 5, () => 5))
    s.map = 'gone'; s.bag.gone = 3
    delete p.species.leafling
    const t = adoptState(p, s)
    expect(t).toMatchObject({ map: 'town', party: [] })
    expect(t.bag.gone).toBeUndefined()
  })
  it('evaluates conditions', () => {
    const { s } = setup()
    s.switches.a = true; s.vars.n = 3
    expect(holds(s, { kind: 'switch', id: 'a', value: true })).toBe(true)
    expect(holds(s, { kind: 'switch', id: 'b', value: false })).toBe(true)
    expect(holds(s, { kind: 'var', id: 'n', op: '>=', value: 4 })).toBe(false)
    expect(holds(s, { kind: 'item', id: 'ball', value: true })).toBe(true)
    expect(holds(s, { kind: 'party', id: '', value: true })).toBe(false)
  })
})

describe('map making', () => {
  it('has 47 terrain shapes and picks edges', () => {
    expect(BLOB_MASKS).toHaveLength(47)
    expect(terrainFromNine(0, 8)[46]).toBe(9)
    const p = blankProject('x'), m = p.maps.firsttown
    const path = p.tilesets.outdoors.terrains.find((t) => t.id === 'path')!
    brush(p, m, 'outdoors', 'path', rectCells(5, 5, 3, 3))
    const at = (x: number, y: number) => path.tiles.indexOf(cellTile(m.layers.ground[y * m.w + x]))
    expect(at(6, 6)).toBe(46)
    expect(new Set([at(5, 5), at(6, 5), at(7, 5), at(5, 6), at(6, 6), at(7, 6), at(5, 7), at(6, 7), at(7, 7)]).size).toBe(9)
    eraseCells(m, [p.tilesets.outdoors], [[7, 7]], m.layers.ground[0])
    expect(at(6, 6)).not.toBe(46)
  })
  it('drops a building with a linked interior', () => {
    const p = blankProject('x'), m = p.maps.firsttown
    const s = p.tilesets.outdoors.stamps.find((s) => s.id === 'redhouse')!
    const door = addBuilding(p, m, 0, s, 4, 4, 'house', 'Home')!
    const room = p.maps[door.to!.map]
    expect(room.objects.find((o) => o.kind === 'door')).toMatchObject({ exit: 'down', to: { map: m.id, x: door.x, y: door.y } })
    expect(checkProject(p)).toEqual([])
    removeMap(p, room.id)
    expect(door.to).toBeNull()
  })
  it('resizes without breaking doors', () => {
    const p = starterProject('x'), m = p.maps.fernwick
    const door = m.objects.find((o) => o.kind === 'door')!
    const was = { x: door.x, y: door.y }
    resizeMap(p, m, 30, 24, 2, 1)
    expect(door).toMatchObject({ x: was.x + 2, y: was.y + 1 })
    expect(checkProject(p).filter((x) => x.severity === 'error')).toEqual([])
  })
})

describe('on the water', () => {
  /** A pond with a waterfall (5) down the middle column. */
  const pond = () => {
    const p = tinyProject(), m = p.maps.town
    p.tilesets.tiles.kinds[5] = 'waterfall'
    const put = (x: number, y: number, t: number) => { m.layers.ground[y * m.w + x] = t + 1 }
    for (let y = 1; y < 6; y++) for (let x = 3; x < 6; x++) put(x, y, y === 3 ? 5 : 4)
    const me = entity('player', 2, 2, 'right'), s = newState(p)
    s.party = [createMon(p, 'leafling', 20, () => 10, { random: () => 0.5 })]
    return { p, m, s, me, w: new World(p, s, me) }
  }
  it('is closed to walkers, open to surfers, and shore is always reachable', () => {
    const { m, me, w } = pond()
    expect(kindAt(w.p, m, 3, 2)).toBe('water')
    expect(w.tryStep(me, 'right').kind).toBe('blocked')
    me.x = 3
    expect(w.wet(me)).toBe(true)
    expect(w.tryStep(me, 'right').kind).toBe('ok')
    expect(w.tryStep(me, 'left').kind).toBe('ok')
  })
  it('lets you down a waterfall, but up only with the move or a tool for it', () => {
    const { p, s, me, w } = pond()
    Object.assign(me, { x: 4, y: 2 })
    expect(w.tryStep(me, 'down').kind).toBe('ok')
    me.y = 4
    expect(w.tryStep(me, 'up').kind).toBe('blocked')
    p.items.boots = { id: 'boots', name: 'Climber', desc: '', pocket: 'key', price: 0, icon: '', effect: { kind: 'tool', move: 'waterfall' } }
    s.bag.boots = 1
    expect(w.tryStep(me, 'up').kind).toBe('ok')
    delete s.bag.boots
    s.party[0].moves[0].id = 'waterfall'
    expect(w.tryStep(me, 'up').kind).toBe('ok')
  })
  it('keeps swimmers in and walkers out, and they only challenge their own kind', () => {
    const { m, me, w } = pond()
    m.objects.push({ kind: 'character', id: 'swim', name: '', sprite: 'hero', x: 3, y: 2, dir: 'left', movement: 'wander', script: [], trainer: { id: 'rival', sight: 4 }, showIf: null })
    const w2 = new World(w.p, w.s, me), swim = w2.entities[0]
    expect(w2.tryStep(swim, 'left').kind).toBe('blocked')
    me.x = 1
    expect(w2.tryStep(swim, 'left').kind).toBe('blocked')
    expect(w2.spotted()).toEqual([])
    Object.assign(me, { x: 5, y: 2 }); swim.dir = 'right'
    expect(w2.spotted()).toHaveLength(1)
  })
  it('has its own wild Pokémon and rods, and repels only the weaker', () => {
    const { m, s, w } = pond()
    m.water = { rate: 100, list: [{ species: 'emberkit', min: 9, max: 9, weight: 1 }] }
    m.fishing = [{ species: 'thornling', min: 30, max: 30, weight: 1, rod: 2 }]
    expect(w.rollEncounter('water', () => 0)).toEqual({ species: 'emberkit', level: 9 })
    expect(w.rollEncounter('grass', () => 0)).toBeNull()
    expect(w.rollFishing(1, () => 0)).toBeNull()
    expect(w.rollFishing(2, () => 0)?.species).toBe('thornling')
    s.repel = 5
    expect(w.rollEncounter('water', () => 0)).toBeNull()
    m.water.list[0].min = m.water.list[0].max = 20
    expect(w.rollEncounter('water', () => 0)?.level).toBe(20)
  })
  it('lets the strong push a boulder, but not into anything', () => {
    const { m, s, me, w } = pond()
    m.objects.push({ kind: 'character', id: 'rock', name: '', sprite: 'hero', x: 1, y: 2, dir: 'down', movement: 'still', script: [], obstacle: 'strength', showIf: null })
    const w2 = new World(w.p, s, me)
    expect(w2.tryStep(me, 'left').kind).toBe('blocked')
    s.party[0].moves[0].id = 'strength'
    expect(w2.tryStep(me, 'left').kind).toBe('push')
    w2.entities[0].x = 0; me.x = 1
    expect(w2.tryStep(me, 'left').kind).toBe('blocked')
  })
})
