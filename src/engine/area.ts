/** Copying part of a map, and joining maps by where they sit. */
import { connect, newObjectId, slotFor } from './build'
import { cell, cellSlot, cellTile, LAYERS, type Edge, type GameMap, type LayerName, type MapObject, type Project } from './project'
import type { Region } from './region'

export interface Area { x: number; y: number; w: number; h: number }
/** A piece of a map that can be put down anywhere, whichever tilesets the other map uses. */
export interface Clip { w: number; h: number; tilesets: string[]; layers: Record<LayerName, number[]>; solid: number[]; objects: MapObject[] }

const inside = (a: Area, x: number, y: number) => x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h

export function copyArea(m: GameMap, a: Area): Clip {
  const take = (from: number[]) => Array.from({ length: a.w * a.h }, (_, i) => from[(a.y + Math.floor(i / a.w)) * m.w + a.x + (i % a.w)] ?? 0)
  return {
    w: a.w, h: a.h, tilesets: [...m.tilesets], solid: take(m.solid),
    layers: Object.fromEntries(LAYERS.map((l) => [l, take(m.layers[l])])) as Clip['layers'],
    objects: structuredClone(m.objects.filter((o) => inside(a, o.x, o.y))).map((o) => ({ ...o, x: o.x - a.x, y: o.y - a.y })),
  }
}

/** Puts a copied area down; parts over the edge are cut off. Returns the new objects' ids. */
export function pasteArea(p: Project, m: GameMap, clip: Clip, x: number, y: number): string[] {
  const slots = new Map<number, number>(), made: string[] = []
  const slot = (s: number) => { if (!slots.has(s)) slots.set(s, p.tilesets[clip.tilesets[s]] ? slotFor(m, clip.tilesets[s]) : -1); return slots.get(s)! }
  for (let j = 0; j < clip.h; j++) for (let i = 0; i < clip.w; i++) {
    const tx = x + i, ty = y + j, from = j * clip.w + i, to = ty * m.w + tx
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) continue
    for (const l of LAYERS) { const v = clip.layers[l][from], s = v ? slot(cellSlot(v)) : -1; m.layers[l][to] = s >= 0 ? cell(s, cellTile(v)) : 0 }
    m.solid[to] = clip.solid[from]
  }
  for (const o of clip.objects) {
    if (o.x + x < 0 || o.y + y < 0 || o.x + x >= m.w || o.y + y >= m.h) continue
    const id = newObjectId(m, o.kind)
    m.objects.push({ ...structuredClone(o), id, x: o.x + x, y: o.y + y })
    made.push(id)
  }
  return made
}

/** Joins a map to whatever it was dropped against, or leaves it on its own. Positions are in region tiles. */
export function placeMap(p: Project, region: Region, id: string, x: number, y: number, reach = 4): string[] {
  const m = p.maps[id], edges: Edge[] = ['north', 'south', 'west', 'east']
  const at = snap(region, id, x, y, reach) ?? { x, y }
  for (const e of edges) connect(p, id, e, null)
  const joined: string[] = []
  for (const o of region.maps) {
    if (o.map.id === id) continue
    const over = Math.min(at.x + m.w, o.x + o.map.w) - Math.max(at.x, o.x), down = Math.min(at.y + m.h, o.y + o.map.h) - Math.max(at.y, o.y)
    const edge: Edge | null = over > 0 && o.y + o.map.h === at.y ? 'north' : over > 0 && at.y + m.h === o.y ? 'south' : down > 0 && o.x + o.map.w === at.x ? 'west' : down > 0 && at.x + m.w === o.x ? 'east' : null
    if (!edge || m.connections[edge]) continue
    connect(p, id, edge, o.map.id, edge === 'north' || edge === 'south' ? o.x - at.x : o.y - at.y)
    joined.push(o.map.id)
  }
  return joined
}

/** The nearest spot flush against another map, or null when nothing is close. */
export function snap(region: Region, id: string, x: number, y: number, reach = 4): { x: number; y: number } | null {
  const m = region.maps.find((r) => r.map.id === id)?.map
  if (!m) return null
  let best: { x: number; y: number; d: number } | null = null
  for (const o of region.maps) {
    if (o.map.id === id) continue
    const w = o.map.w, h = o.map.h, over = Math.min(x + m.w, o.x + w) - Math.max(x, o.x), down = Math.min(y + m.h, o.y + h) - Math.max(y, o.y)
    // Close to lining up counts as lined up.
    const line = (a: number, b: number) => (Math.abs(a - b) <= 2 ? b : a)
    const tries = [
      ...(over > 0 ? [{ x: line(x, o.x), y: o.y + h }, { x: line(x, o.x), y: o.y - m.h }] : []),
      ...(down > 0 ? [{ x: o.x + w, y: line(y, o.y) }, { x: o.x - m.w, y: line(y, o.y) }] : []),
    ]
    for (const t of tries) {
      const d = Math.max(Math.abs(t.x - x), Math.abs(t.y - y))
      if (d <= reach && (!best || d < best.d)) best = { ...t, d }
    }
  }
  return best && { x: best.x, y: best.y }
}
