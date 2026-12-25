/** Where things are and where they may go. No drawing, no input. */
import { DELTA, kindAt, type Dir, type Edge, type GameMap, type MapObject, type Project, type TileKind } from './project'
import { holds, type GameState } from './state'

export interface Entity {
  id: string
  /** null for the player. */
  obj: MapObject | null
  x: number
  y: number
  home: [number, number]
  dir: Dir
  /** A step in progress: t counts up to total. */
  mv: { dx: number; dy: number; t: number; total: number; hop: boolean } | null
  foot: 0 | 1
  emote: string
  hidden: boolean
}

export const entity = (id: string, x: number, y: number, dir: Dir, obj: MapObject | null = null): Entity =>
  ({ id, obj, x, y, home: [x, y], dir, mv: null, foot: 0, emote: '', hidden: false })

export interface Neighbour { map: GameMap; dx: number; dy: number; edge: Edge }

export function neighbours(p: Project, m: GameMap): Neighbour[] {
  const out: Neighbour[] = []
  for (const edge of ['north', 'south', 'west', 'east'] as Edge[]) {
    const c = m.connections[edge]
    const n = c && p.maps[c.map]
    if (!n) continue
    out.push({
      map: n, edge,
      dx: edge === 'west' ? -n.w : edge === 'east' ? m.w : c.offset,
      dy: edge === 'north' ? -n.h : edge === 'south' ? m.h : c.offset,
    })
  }
  return out
}

export type StepResult =
  | { kind: 'ok'; tile: TileKind }
  | { kind: 'blocked' }
  | { kind: 'hop' }
  | { kind: 'cross'; map: GameMap; x: number; y: number; tile: TileKind }

const passable = (k: TileKind) => k === 'floor' || k === 'grass' || k === 'cave'
const LEDGE: Partial<Record<TileKind, Dir>> = { 'ledge-down': 'down', 'ledge-left': 'left', 'ledge-right': 'right' }

export class World {
  map: GameMap
  entities: Entity[] = []
  private cache = new Map<string, Entity[]>()

  constructor(readonly p: Project, readonly s: GameState, readonly player: Entity) {
    this.map = p.maps[s.map]
    this.enter(s.map)
  }

  /** People and things on a map; positions survive walking across an edge and back. */
  entitiesOf(id: string): Entity[] {
    let list = this.cache.get(id)
    if (!list) {
      list = this.p.maps[id].objects
        .filter((o) => o.kind === 'character' || o.kind === 'item')
        .map((o) => entity(o.id, o.x, o.y, o.kind === 'character' ? o.dir : 'down', o))
      this.cache.set(id, list)
    }
    return list
  }
  enter(id: string, fresh = false) {
    this.map = this.p.maps[id]
    this.s.map = id
    if (fresh) this.cache.clear()
    this.entities = this.entitiesOf(id)
  }

  key(o: MapObject) { return `${this.map.id}/${o.id}` }
  present(e: Entity, map = this.map): boolean {
    if (e.hidden) return false
    const o = e.obj
    if (!o) return true
    if (o.kind === 'item' && this.s.done[`${map.id}/${o.id}`]) return false
    return holds(this.s, o.showIf)
  }
  entityAt(x: number, y: number): Entity | null {
    return this.entities.find((e) => e.x === x && e.y === y && this.present(e) && !(e.obj?.kind === 'item' && e.obj.hidden)) ?? null
  }
  /** Signs, doors, triggers and hidden items, which aren't drawn or solid. */
  objectAt(x: number, y: number, kind: MapObject['kind']): MapObject | null {
    return this.map.objects.find((o) => {
      if (o.kind !== kind || !holds(this.s, o.showIf)) return false
      const w = o.kind === 'trigger' ? o.w : 1, h = o.kind === 'trigger' ? o.h : 1
      return x >= o.x && y >= o.y && x < o.x + w && y < o.y + h
    }) ?? null
  }

  tryStep(e: Entity, dir: Dir): StepResult {
    const [dx, dy] = DELTA[dir]
    const x = e.x + dx, y = e.y + dy
    const m = this.map
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) {
      if (e !== this.player) return { kind: 'blocked' }
      for (const n of neighbours(this.p, m)) {
        const nx = x - n.dx, ny = y - n.dy
        if (nx < 0 || ny < 0 || nx >= n.map.w || ny >= n.map.h) continue
        const tile = kindAt(this.p, n.map, nx, ny)
        const busy = this.entitiesOf(n.map.id).some((o) => o.x === nx && o.y === ny && this.present(o, n.map))
        return passable(tile) && !busy ? { kind: 'cross', map: n.map, x: nx, y: ny, tile } : { kind: 'blocked' }
      }
      return { kind: 'blocked' }
    }
    if (this.entityAt(x, y) || (e !== this.player && this.player.x === x && this.player.y === y)) return { kind: 'blocked' }
    const tile = kindAt(this.p, m, x, y)
    if (LEDGE[tile] === dir) {
      const lx = x + dx, ly = y + dy
      const land = kindAt(this.p, m, lx, ly)
      return e === this.player && passable(land) && !this.entityAt(lx, ly) ? { kind: 'hop' } : { kind: 'blocked' }
    }
    // A door can sit in a wall; walking into it is how you open it.
    if (e === this.player && this.objectAt(x, y, 'door')) return { kind: 'ok', tile }
    return passable(tile) ? { kind: 'ok', tile } : { kind: 'blocked' }
  }

  begin(e: Entity, dir: Dir, frames: number, hop = false) {
    const [dx, dy] = DELTA[dir]
    const k = hop ? 2 : 1
    e.dir = dir
    e.x += dx * k
    e.y += dy * k
    e.foot = e.foot ? 0 : 1
    e.mv = { dx: dx * k, dy: dy * k, t: 0, total: frames, hop }
  }

  /** Trainers with a clear line to the player, nearest first. */
  spotted(): { e: Entity; steps: number }[] {
    const out: { e: Entity; steps: number }[] = []
    for (const e of this.entities) {
      const o = e.obj
      if (o?.kind !== 'character' || !o.trainer || !this.p.trainers[o.trainer.id]?.party.length || this.s.beaten[o.trainer.id] || !this.present(e) || e.mv) continue
      const [dx, dy] = DELTA[e.dir]
      for (let i = 1; i <= o.trainer.sight; i++) {
        const x = e.x + dx * i, y = e.y + dy * i
        if (x === this.player.x && y === this.player.y) { out.push({ e, steps: i - 1 }); break }
        if (!passable(kindAt(this.p, this.map, x, y)) || this.entityAt(x, y)) break
      }
    }
    return out.sort((a, b) => a.steps - b.steps)
  }

  /** Something wild appears? `random` returns 0..1. */
  rollEncounter(tile: TileKind, random: () => number): { species: string; level: number } | null {
    const { rate, list } = this.map.encounters
    const usable = list.filter((e) => this.p.species[e.species] && e.weight > 0)
    if ((tile !== 'grass' && tile !== 'cave') || !usable.length || random() * 100 >= rate) return null
    let r = random() * usable.reduce((a, e) => a + e.weight, 0)
    const e = usable.find((e) => (r -= e.weight) < 0) ?? usable[0]
    const lo = Math.min(e.min, e.max), hi = Math.max(e.min, e.max)
    return { species: e.species, level: lo + Math.floor(random() * (hi - lo + 1)) }
  }
}
