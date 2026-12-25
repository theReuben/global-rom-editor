import { describe, expect, it } from 'vitest'
import { copyArea, pasteArea, placeMap, snap } from '../src/engine/area'
import { cellSlot, cellTile, emptyMap } from '../src/engine/project'
import { connect } from '../src/engine/build'
import { neighbours } from '../src/engine/world'
import { regionOf } from '../src/engine/region'
import { starterProject } from '../src/starter'

describe('copying part of a map', () => {
  it('brings tiles, walls and people to a map with other tilesets', () => {
    const p = starterProject('T'), m = Object.values(p.maps).find((x) => !x.indoor && x.objects.some((o) => o.kind === 'character'))!, who = m.objects.find((o) => o.kind === 'character')!
    const a = { x: Math.max(0, who.x - 1), y: Math.max(0, who.y - 1), w: 3, h: 3 }
    m.solid[a.y * m.w + a.x] = 1
    const to = emptyMap('new', 'New', 10, 10, 'indoors'), made = pasteArea(p, to, copyArea(m, a), 5, 5)
    expect(made.length).toBeGreaterThan(0)
    expect(to.solid[55]).toBe(1)
    const was = m.layers.ground[a.y * m.w + a.x], now = to.layers.ground[55]
    expect([to.tilesets[cellSlot(now)], cellTile(now)]).toEqual([m.tilesets[cellSlot(was)], cellTile(was)])
    const again = pasteArea(p, to, copyArea(m, a), 5, 5)
    expect(new Set(to.objects.map((o) => o.id)).size).toBe(made.length + again.length)
  })
  it('cuts off what falls over the edge', () => {
    const p = starterProject('T'), m = p.maps[p.start.map], to = emptyMap('n', 'N', 6, 6, 'outdoors'), size = to.layers.ground.length
    pasteArea(p, to, copyArea(m, { x: 0, y: 0, w: 5, h: 5 }), 4, -2)
    expect(to.layers.ground.length).toBe(size)
    expect(to.objects.every((o) => o.x < 6 && o.y >= 0)).toBe(true)
  })
})

describe('joining maps by place', () => {
  const world = () => {
    const p = starterProject('T')
    p.maps = {}; p.mapOrder = ['a', 'b', 'c']
    for (const id of p.mapOrder) p.maps[id] = emptyMap(id, id, 10, 10, 'outdoors')
    return p
  }
  it('snaps next to the nearest map and joins both ways', () => {
    const p = world(), r = regionOf(p), a = r.maps[0]
    expect(snap(r, 'b', a.x + 3, a.y + 12)).toEqual({ x: a.x + 3, y: a.y + 10 })
    expect(placeMap(p, r, 'b', a.x + 3, a.y + 12)).toEqual(['a'])
    expect(p.maps.b.connections.north).toEqual({ map: 'a', offset: -3 })
    expect(p.maps.a.connections.south).toEqual({ map: 'b', offset: 3 })
    const after = regionOf(p).maps, at = (id: string) => after.find((m) => m.map.id === id)!
    expect([at('b').x - at('a').x, at('b').y - at('a').y]).toEqual([3, 10])
  })
  it('separates a map that is dragged away', () => {
    const p = world(), r = regionOf(p)
    placeMap(p, r, 'b', r.maps[0].x, r.maps[0].y + 10)
    expect(placeMap(p, regionOf(p), 'b', 200, 200)).toEqual([])
    expect(p.maps.a.connections).toEqual({})
    expect(p.maps.b.connections).toEqual({})
  })
  it('lets one long side lead to several maps', () => {
    const p = world()
    p.maps.a = emptyMap('a', 'a', 10, 30, 'outdoors')
    connect(p, 'a', 'west', 'b', 0)
    connect(p, 'a', 'west', 'c', 15, null)
    expect(neighbours(p, p.maps.a).map((n) => [n.map.id, n.dx, n.dy])).toEqual([['b', -10, 0], ['c', -10, 15]])
    expect(p.maps.c.connections.east).toEqual({ map: 'a', offset: -15 })
    // Sliding one onto the other takes the other away.
    connect(p, 'a', 'west', 'c', 5, 'c')
    expect(neighbours(p, p.maps.a).map((n) => n.map.id)).toEqual(['c'])
    expect(p.maps.b.connections).toEqual({})
  })
})
