/** Where things are and where they may go. No drawing, no input. */
import { bridgeAt, DELTA, isWater, joins, kindAt, onto, walled, type Dir, type DoorObject, type Edge, type Encounter, type FieldMove, type GameMap, type GateObject, type MapObject, type Project, type TileKind, reform, type TriggerObject } from './project'
import { armHit, canTurn, turned } from './gates'
import { timeOfDay } from './evolution'
import { holds, hourOf, type GameState } from './state'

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
  /** Up on a bridge that others can pass under. */
  high: boolean
  /** An event brought them here, whatever their conditions say. */
  shown?: boolean
  /** Furniture: how many squares it fills, or that it's flat and can be walked on. */
  size?: { wide: number; deep: number; flat: boolean }
  /** The map whose list they come from; an event can carry them over an edge. */
  from?: string
}

export const entity = (id: string, x: number, y: number, dir: Dir, obj: MapObject | null = null): Entity =>
  ({ id, obj, x, y, home: [x, y], dir, mv: null, foot: 0, emote: '', hidden: false, high: false })

export interface Neighbour { map: GameMap; dx: number; dy: number; edge: Edge }

export function neighbours(p: Project, m: GameMap): Neighbour[] {
  const out: Neighbour[] = []
  for (const c of joins(m)) {
    const n = p.maps[c.map], { edge } = c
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
  /** Something heavy the player can shove along. */
  | { kind: 'push'; e: Entity }
  | { kind: 'cross'; map: GameMap; x: number; y: number; tile: TileKind; high: boolean }

const retile = (m: GameMap, i: number, [g, d, o, s]: [number, number, number, number]): GameMap => {
  const put = (l: number[], v: number) => { const c = l.slice(); c[i] = v; return c }
  return { ...m, layers: { ground: put(m.layers.ground, g), detail: put(m.layers.detail, d), over: put(m.layers.over, o) }, solid: put(m.solid, s) }
}
const passable = (k: TileKind) => k === 'floor' || k === 'grass' || k === 'cave' || k === 'ice' || k === 'thin' || k === 'cracked' || k.startsWith('push-') || k.startsWith('spin-')
const LEDGE: Partial<Record<TileKind, Dir>> = { 'ledge-down': 'down', 'ledge-left': 'left', 'ledge-right': 'right' }

export class World {
  map: GameMap
  entities: Entity[] = []
  /** The Pokémon walking behind the player. */
  pal: Entity | null = null
  /** Which way the player is spinning. */
  spinning: Dir | null = null
  /** Floor that won't take another step, by cell. */
  cracks = new Set<number>()
  private cache = new Map<string, Entity[]>()
  /** Turning gates here: how far round each is, and one on its way (t counts up to 1). */
  gates: { o: GateObject; turn: number; way?: 'cw' | 'ccw'; t: number }[] = []

  constructor(readonly p: Project, readonly s: GameState, readonly player: Entity) {
    this.map = this.mapOf(s.map)
    this.enter(s.map)
  }

  /** A map with the changes events have made to it. */
  mapOf(id: string): GameMap {
    const m = reform(this.p, this.p.maps[id], this.s.forms?.[id]), more = this.s.tiles?.[id]
    return more ? Object.entries(more).reduce((a, [i, c]) => retile(a, Number(i), c), m) : m
  }
  around(m = this.map): Neighbour[] { const l = neighbours(this.p, m); return this.s.tiles || this.s.forms ? l.map((n) => ({ ...n, map: this.mapOf(n.map.id) })) : l }
  changeForm(id: string) {
    const { map } = this
    if ((this.s.forms?.[map.id] ?? '') === id) return
    if (id) (this.s.forms ??= {})[map.id] = id
    else delete this.s.forms![map.id]
    this.map = this.mapOf(map.id)
  }
  changeTile(x: number, y: number, cells: [number, number, number, number], keep = false) {
    const { map } = this, i = y * map.w + x
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return
    this.map = retile(map, i, cells)
    if (keep) ((this.s.tiles ??= {})[map.id] ??= {})[i] = cells
  }
  looksLike(x: number, y: number, [g, d, o, shut]: [number, number, number, number]) {
    const { map: { layers: l, solid, w } } = this, i = y * w + x
    return l.ground[i] === g && l.detail[i] === d && l.over[i] === o && !!solid[i] === !!shut
  }
  /** What someone looks like now. */
  spriteOf(o: MapObject): string { return o.kind !== 'character' ? '' : (o.looks?.find((l) => holds(this.s, l.when) && this.p.characters[l.sprite])?.sprite ?? o.sprite) }

  /** People and things on a map; positions survive walking across an edge and back. */
  entitiesOf(id: string): Entity[] {
    let list = this.cache.get(id)
    if (!list) {
      list = this.p.maps[id].objects
        .filter((o) => o.kind === 'character' || o.kind === 'item')
        .map((o) => entity(o.id, o.x, o.y, o.kind === 'character' ? o.dir : 'down', o))
      list.push(...(this.s.decor?.[id] ?? []).flatMap((d) => this.furniture(d)))
      for (const e of list) e.from = id
      this.cache.set(id, list)
    }
    return list
  }
  /** Something the player put down, as a thing on the map. */
  furniture(d: { item: string; x: number; y: number }): Entity[] {
    const f = this.p.items[d.item]?.effect
    return f?.kind === 'decor' ? [{ ...entity(`decor ${d.x} ${d.y}`, d.x, d.y, 'down', { kind: 'character', id: `decor ${d.x} ${d.y}`, name: this.p.items[d.item].name, x: d.x, y: d.y, sprite: f.sprite, dir: 'down', movement: 'still', script: [] }), size: { wide: f.wide ?? 1, deep: f.deep ?? 1, flat: f.on === 'flat' } }] : []
  }
  /** Whether a thing covers this square; an even width reaches one further to the right. */
  static covers(e: { x: number; y: number; size?: Entity['size'] }, x: number, y: number): boolean {
    if (!e.size) return e.x === x && e.y === y
    const left = e.x - Math.floor((e.size.wide - 1) / 2)
    return x >= left && x < left + e.size.wide && y <= e.y && y > e.y - e.size.deep
  }
  enter(id: string, fresh = false) {
    const anew = this.map.id !== id || fresh || !this.cache.size
    if (anew) { this.cracks.clear(); this.spinning = null }
    this.map = this.mapOf(id)
    if (anew) this.gates = this.map.objects.flatMap((o) => (o.kind === 'gate' ? [{ o, turn: o.turn, t: 1 }] : []))
    this.s.map = id
    if (fresh) this.cache.clear()
    this.entities = this.entitiesOf(id)
  }

  /** An event walked the player off this map: carry on next door, with whoever is walking along. */
  crossOver(along: Iterable<Entity>): boolean {
    const me = this.player, { w, h } = this.map
    if (me.x >= 0 && me.y >= 0 && me.x < w && me.y < h) return false
    const n = this.around().find((n) => me.x >= n.dx && me.y >= n.dy && me.x < n.dx + n.map.w && me.y < n.dy + n.map.h)
    if (!n) return false
    const old = this.entities, next = this.entitiesOf(n.map.id), shift = (e: Entity) => { e.x -= n.dx; e.y -= n.dy }
    shift(me)
    if (this.pal) shift(this.pal)
    for (const e of along) { const i = old.indexOf(e); if (i >= 0) { old.splice(i, 1); shift(e); e.shown = true; next.push(e) } }
    this.enter(n.map.id)
    return true
  }
  /** Someone an event names: "id", or "map/id" for someone on another map. `home` is where the event belongs. */
  someone(who: string, home: string): Entity | null {
    const [map, id] = who.includes('/') ? who.split('/') : [home, who]
    return this.entities.find((e) => e.id === id && e.from === map) ?? (map !== home && this.p.maps[map] ? this.entitiesOf(map).find((e) => e.id === id) : this.entities.find((e) => e.id === id)) ?? null
  }

  key(o: MapObject) { return `${this.map.id}/${o.id}` }
  present(e: Entity, map = this.map): boolean {
    if (e.hidden) return false
    const o = e.obj
    if (!o || e.shown) return true
    if (this.s.gone[`${map.id}/${o.id}`]) return false
    if (o.kind === 'item' && this.s.done[`${map.id}/${o.id}`]) return false
    return holds(this.s, o.showIf)
  }
  /** `high` matters only on a bridge, where one can be above and another below. */
  entityAt(x: number, y: number, high = false): Entity | null {
    const two = bridgeAt(this.map, x, y)
    return this.entities.find((e) => World.covers(e, x, y) && !e.size?.flat && (!two || e.high === high) && this.present(e) && !(e.obj?.kind === 'item' && e.obj.hidden)) ?? null
  }
  /** Signs, doors, triggers and hidden items, which aren't drawn or solid. */
  objectAt(x: number, y: number, kind: MapObject['kind'], when: TriggerObject['when'] = 'step'): MapObject | null {
    return this.map.objects.find((o) => {
      if (o.kind !== kind || !holds(this.s, o.showIf) || (o.kind === 'trigger' && (o.when ?? 'step') !== when)) return false
      const w = o.kind === 'trigger' ? o.w : 1, h = o.kind === 'trigger' ? o.h : 1
      return x >= o.x && y >= o.y && x < o.x + w && y < o.y + h
    }) ?? null
  }

  /** Some games want a badge before a move works out here. */
  allowed(move: FieldMove): boolean {
    const id = this.p.rules.fieldBadges?.[move]
    return !id || !!this.s.badges[id] || !this.p.badges?.some((b) => b.id === id)
  }
  /** Does someone in the party, or something in the bag, make this possible? */
  can(move: FieldMove): boolean {
    if (!this.allowed(move)) return false
    return this.s.party.some((m) => m.moves.some((x) => x.id === move || this.p.moves[x.id]?.basedOn === move)) ||
      Object.keys(this.s.bag).some((id) => { const e = this.p.items[id]?.effect; return e?.kind === 'tool' && e.move === move })
  }
  /** Is this one on the water? Nobody needs to remember that they are surfing. */
  wet(e: Entity, map = this.map) { return isWater(kindAt(this.p, map, e.x, e.y, e.high)) }
  /** Up on the bridge or below it, after a step this way? null when there's no way through. */
  private level(e: Entity, dir: Dir, map: GameMap, x: number, y: number): boolean | null {
    const from = bridgeAt(this.map, e.x, e.y), to = bridgeAt(map, x, y)
    if (from && to) return e.high
    // Off a bridge at its ends only, and out from under it at the sides.
    if (from && onto(from, dir) !== e.high) return null
    return !!to && onto(to, dir)
  }
  /** Where the ground itself takes the player next. */
  pull(): Dir | null {
    const me = this.player, k = kindAt(this.p, this.map, me.x, me.y, me.high), [what, way] = k.split('-') as [string, Dir]
    if (what === 'spin') this.spinning = k === 'spin-stop' ? null : way
    if (what === 'push' || what === 'current') return way
    return k === 'ice' ? me.dir : this.spinning
  }
  private canEnter(e: Entity, tile: TileKind, dir: Dir) {
    if (!isWater(tile)) return passable(tile) && (e === this.player || !this.wet(e))
    return this.wet(e) && (tile !== 'waterfall' || (e === this.player && (dir === 'down' || this.can('waterfall'))))
  }

  /** The gate in the way of a step onto a tile, and which way it would turn. */
  private gateAt(x: number, y: number, dir: Dir) {
    for (const g of this.gates) {
      const way = holds(this.s, g.o.showIf) ? armHit(g.o, g.turn, x, y, dir) : null
      if (way) return { g, way }
    }
    return null
  }

  /** Events shut and open doors by changing the tile they stand on. */
  shut(o: DoorObject): boolean {
    const m = this.map, was = this.p.maps[m.id], i = o.y * m.w + o.x
    if (!was || (m.layers.ground[i] === was.layers.ground[i] && m.layers.over[i] === was.layers.over[i] && m.solid[i] === was.solid[i])) return !!o.shut
    return m.solid[i] === 1 || (!m.solid[i] && kindAt(this.p, m, o.x, o.y) === 'wall')
  }

  tryStep(e: Entity, dir: Dir): StepResult {
    const [dx, dy] = DELTA[dir]
    const x = e.x + dx, y = e.y + dy
    const m = this.map
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) {
      if (e !== this.player) return { kind: 'blocked' }
      for (const n of this.around()) {
        const nx = x - n.dx, ny = y - n.dy
        if (nx < 0 || ny < 0 || nx >= n.map.w || ny >= n.map.h) continue
        const high = this.level(e, dir, n.map, nx, ny)
        if (high === null) return { kind: 'blocked' }
        const tile = kindAt(this.p, n.map, nx, ny, high)
        const busy = this.entitiesOf(n.map.id).some((o) => o.x === nx && o.y === ny && this.present(o, n.map))
        return this.canEnter(e, tile, dir) && !busy ? { kind: 'cross', map: n.map, x: nx, y: ny, tile, high } : { kind: 'blocked' }
      }
      return { kind: 'blocked' }
    }
    const high = this.level(e, dir, m, x, y)
    if (high === null || (walled(m, e.x, e.y, dir) && !(e.high && high))) return { kind: 'blocked' }
    const gate = this.gates.length ? this.gateAt(x, y, dir) : null
    if (gate && (e !== this.player || !canTurn(this.p, m, gate.g.o, gate.g.turn, gate.way))) return { kind: 'blocked' }
    const there = this.entityAt(x, y, high)
    if (there?.obj?.kind === 'character' && there.obj.obstacle === 'strength' && e === this.player && !there.mv && this.can('strength')) {
      const nx = x + dx, ny = y + dy
      const hole = this.objectAt(nx, ny, 'door'), free = kindAt(this.p, m, nx, ny) === 'floor' || kindAt(this.p, m, nx, ny) === 'cave'
      return !walled(m, x, y, dir) && (hole ? there.obj.script.length > 0 && hole.kind === 'door' && !hole.exit && !!hole.to : free) && nx >= 0 && ny >= 0 && nx < m.w && ny < m.h && !this.entityAt(nx, ny) ? { kind: 'push', e: there } : { kind: 'blocked' }
    }
    if (there || (e !== this.player && this.player.x === x && this.player.y === y && (!bridgeAt(m, x, y) || this.player.high === high))) return { kind: 'blocked' }
    const tile = kindAt(this.p, m, x, y, high)
    if (LEDGE[tile] === dir) {
      const lx = x + dx, ly = y + dy
      const land = kindAt(this.p, m, lx, ly)
      return e === this.player && passable(land) && !this.entityAt(lx, ly) ? { kind: 'hop' } : { kind: 'blocked' }
    }
    // A door can sit in a wall; walking into it is how you open it.
    const door = e === this.player && this.objectAt(x, y, 'door')
    if (door) return this.shut(door as DoorObject) ? { kind: 'blocked' } : { kind: 'ok', tile }
    return this.canEnter(e, tile, dir) ? { kind: 'ok', tile } : { kind: 'blocked' }
  }

  begin(e: Entity, dir: Dir, frames: number, hop = false, k = hop ? 2 : 1) {
    const [dx, dy] = DELTA[dir]
    const pal = this.pal
    if (e === this.player && pal && (pal.x !== e.x || pal.y !== e.y)) {
      const px = e.x - pal.x, py = e.y - pal.y
      // Left behind by a warp or an event: it catches up at once.
      if (Math.abs(px) + Math.abs(py) > 2) Object.assign(pal, { x: e.x, y: e.y, mv: null, high: e.high })
      else {
        pal.dir = Math.abs(px) > Math.abs(py) ? (px > 0 ? 'right' : 'left') : py > 0 ? 'down' : 'up'
        Object.assign(pal, { x: e.x, y: e.y, high: e.high, foot: pal.foot ? 0 : 1, mv: { dx: px, dy: py, t: 0, total: frames, hop: Math.abs(px) + Math.abs(py) > 1 } })
      }
    }
    if (e === this.player && k === 1 && this.gates.length) {
      const hit = this.gateAt(e.x + dx, e.y + dy, dir)
      if (hit) { hit.g.turn = turned(hit.g.turn, hit.way); hit.g.way = hit.way; hit.g.t = 0 }
    }
    e.high = !!this.level(e, dir, this.map, e.x + dx * k, e.y + dy * k)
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
      const [dx, dy] = DELTA[e.dir], wet = this.wet(e)
      if (wet !== this.wet(this.player) || e.high !== this.player.high) continue
      for (let i = 1; i <= o.trainer.sight; i++) {
        const x = e.x + dx * i, y = e.y + dy * i
        if (x === this.player.x && y === this.player.y) { out.push({ e, steps: i - 1 }); break }
        const k = kindAt(this.p, this.map, x, y, e.high)
        if (!(wet ? isWater(k) && k !== 'waterfall' : passable(k)) || this.entityAt(x, y, e.high) || walled(this.map, x - dx, y - dy, e.dir)) break
      }
    }
    return out.sort((a, b) => a.steps - b.steps)
  }

  /** Something wild appears? `random` returns 0..1. */
  rollEncounter(tile: TileKind, random: () => number, sure = false): { species: string; level: number } | null {
    const { rate, list } = (isWater(tile) && tile !== 'waterfall' ? this.map.water : tile === 'grass' || tile === 'cave' ? (this.map.night?.list.length && timeOfDay(hourOf(this.s)) === 'night' ? this.map.night : this.map.encounters) : null) ?? { rate: 0, list: [] }
    if (!list.length || (!sure && random() * 100 >= rate)) return null
    const wild = this.pick(list, random)
    // Repellent only holds off those weaker than whoever leads.
    const lead = this.s.party.find((m) => m.hp > 0)
    return wild && this.s.repel && lead && wild.level < lead.level ? null : wild
  }
  /** Something on the hook? A better rod only catches its own kind of fish. */
  rollFishing(rod: number, random: () => number) {
    return this.pick((this.map.fishing ?? []).filter((e) => e.rod === rod), random)
  }
  private pick(list: Encounter[], random: () => number) {
    const usable = list.filter((e) => this.p.species[e.species] && e.weight > 0)
    if (!usable.length) return null
    let r = random() * usable.reduce((a, e) => a + e.weight, 0)
    const e = usable.find((e) => (r -= e.weight) < 0) ?? usable[0]
    const lo = Math.min(e.min, e.max), hi = Math.max(e.min, e.max)
    return { species: e.species, level: lo + Math.floor(random() * (hi - lo + 1)) }
  }
}
