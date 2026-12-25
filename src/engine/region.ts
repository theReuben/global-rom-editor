/** Lays the outdoor maps out side by side, for the region map and for flying. */
import { DELTA, kindAt, walkBlocks, type GameMap, type Project } from './project'
import { neighbours } from './world'

export interface Placed { map: GameMap; x: number; y: number }
export interface Region { maps: Placed[]; w: number; h: number }

/** Joined maps keep their places; groups with no link between them stand next to each other. */
export function regionOf(p: Project): Region {
  const open = p.mapOrder.map((id) => p.maps[id]).filter((m) => m && !m.indoor && m.backdrop !== 'cave')
  const left = new Set(open.map((m) => m.id)), out: Placed[] = []
  let right = 0, tall = 0
  for (const first of open) {
    if (!left.has(first.id)) continue
    const group: Placed[] = [], todo: Placed[] = [{ map: first, x: 0, y: 0 }]
    left.delete(first.id)
    for (let at = todo.shift(); at; at = todo.shift()) {
      group.push(at)
      for (const n of neighbours(p, at.map)) if (left.delete(n.map.id)) todo.push({ map: n.map, x: at.x + n.dx, y: at.y + n.dy })
    }
    const x0 = Math.min(...group.map((g) => g.x)), y0 = Math.min(...group.map((g) => g.y))
    for (const g of group) out.push({ map: g.map, x: g.x - x0 + right, y: g.y - y0 })
    right += Math.max(...group.map((g) => g.x + g.map.w)) - x0 + 6
    tall = Math.max(tall, Math.max(...group.map((g) => g.y + g.map.h)) - y0)
  }
  return { maps: out, w: Math.max(0, right - 6), h: tall }
}

/** Where someone flying here touches down: the maker's spot, or outside a place that heals. */
export function landingOf(p: Project, m: GameMap): { x: number; y: number } | null {
  if (m.landing === null) return null
  if (m.landing) return m.landing
  if (m.indoor || m.backdrop === 'cave') return null
  for (const o of m.objects) {
    const room = o.kind === 'door' && o.to && p.maps[o.to.map]
    if (!room || !room.indoor || !room.objects.some((x) => 'script' in x && [...walkBlocks(x.script)].some((b) => b.t === 'heal'))) continue
    const [dx, dy] = DELTA.down
    if (kindAt(p, m, o.x + dx, o.y + dy) === 'floor') return { x: o.x + dx, y: o.y + dy }
  }
  return null
}
