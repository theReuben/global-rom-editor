/** Map-making operations shared by the editor, the importers and the starter game. */
import { cell, emptyMap, joins, joinUp, type Block, freshId, kindAt, LAYERS, type Dir, type DoorObject, type Edge, type GameMap, type MapForm, reform, type MapObject, type Project, type Stamp, type Tileset } from './project'
import { paintTerrain } from './terrain'

export const setsOf = (p: Project, m: GameMap): Tileset[] => m.tilesets.map((id) => p.tilesets[id])

/** Slot of a tileset on a map, adding it when it isn't used there yet. */
export function slotFor(m: GameMap, tileset: string): number {
  const i = m.tilesets.indexOf(tileset)
  if (i >= 0) return i
  m.tilesets.push(tileset)
  return m.tilesets.length - 1
}

export function rectCells(x: number, y: number, w: number, h: number): [number, number][] {
  const out: [number, number][] = []
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.push([i, j])
  return out
}

export function brush(p: Project, m: GameMap, tileset: string, terrain: string, cells: [number, number][]) {
  const slot = slotFor(m, tileset)
  const t = p.tilesets[tileset].terrains.find((t) => t.id === terrain)
  if (!t) throw new Error(`No terrain "${terrain}" in ${tileset}`)
  paintTerrain(m, setsOf(p, m), slot, t, cells)
}

export function placeStamp(m: GameMap, slot: number, s: Stamp, x: number, y: number) {
  for (const layer of LAYERS) {
    const src = s.layers[layer]
    if (!src) continue
    src.forEach((t, i) => {
      if (t < 0) return
      const cx = x + (i % s.w), cy = y + Math.floor(i / s.w)
      if (cx < 0 || cy < 0 || cx >= m.w || cy >= m.h) return
      m.layers[layer][cy * m.w + cx] = cell(slot, t)
    })
  }
}
export function stampById(p: Project, m: GameMap, tileset: string, id: string, x: number, y: number) {
  const s = p.tilesets[tileset].stamps.find((s) => s.id === id)
  if (!s) throw new Error(`No object "${id}" in ${tileset}`)
  placeStamp(m, slotFor(m, tileset), s, x, y)
}

export function newObjectId(m: GameMap, kind: MapObject['kind']): string {
  const used = new Set(m.objects.map((o) => o.id))
  for (let n = 1; ; n++) if (!used.has(kind + n)) return kind + n
}

/** Changes a map's size, keeping content anchored to one corner or the middle. */
export function resizeMap(p: Project, m: GameMap, w: number, h: number, dx = 0, dy = 0, fill = m.border) {
  const move = (src: number[], f: number) => {
    const out = Array(w * h).fill(f)
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = src[y * m.w + x] }
    return out
  }
  m.layers = { ground: move(m.layers.ground, fill), detail: move(m.layers.detail, 0), over: move(m.layers.over, 0) }
  m.solid = move(m.solid, 0)
  for (const f of m.forms ?? []) f.cells = f.cells.map(([x, y, ...c]): MapForm['cells'][number] => [x + dx, y + dy, ...c]).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h)
  if (m.edges) m.edges = Object.fromEntries(Object.entries(m.edges).map(([i, v]): [number, number, number] => [(Number(i) % m.w) + dx, Math.floor(Number(i) / m.w) + dy, v]).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h).map(([x, y, v]) => [y * w + x, v]))
  m.w = w; m.h = h
  for (const o of m.objects) { o.x += dx; o.y += dy }
  m.objects = m.objects.filter((o) => o.x >= 0 && o.y >= 0 && o.x < w && o.y < h)
  if (!dx && !dy) return
  // Everything that points at this map moves with it.
  for (const other of Object.values(p.maps))
    for (const o of other.objects) if (o.kind === 'door' && o.to?.map === m.id) { o.to.x += dx; o.to.y += dy }
  for (const b of m.surface?.also ?? []) { b.x += dx; b.y += dy }
  for (const other of Object.values(p.maps)) for (const b of [other.dive, other.surface, other.hole, ...(other.surface?.also ?? [])]) if (b?.map === m.id && b.at) b.at = { x: b.at.x + dx, y: b.at.y + dy }
  if (p.start.map === m.id) { p.start.x += dx; p.start.y += dy }
}

/** Makes a map to paint another look of a place on, and links the two. Gives back its id. */
export function paintLook(p: Project, m: GameMap, look?: string): string {
  const f = m.forms?.find((x) => x.id === look), name = f?.name ?? `Look ${(m.forms?.length ?? 0) + 2}`
  const { layers, solid, edges, border, tilesets } = reform(p, m, look), id = freshId(p.maps, `${m.id}-look`)
  p.maps[id] = structuredClone({ ...emptyMap(id, `${m.name} (${name})`, m.w, m.h, tilesets[0]), layers, solid, border, tilesets, ...(edges ? { edges } : {}), indoor: m.indoor, backdrop: m.backdrop, music: m.music })
  if (f) { f.map = id; f.cells = [] } else (m.forms ??= []).push({ id: `${m.id}-${id.slice(m.id.length + 1)}`, name, map: id, cells: [] })
  return id
}

const BACK: Record<Edge, Edge> = { north: 'south', south: 'north', west: 'east', east: 'west' }
/**
 * Joins two maps edge to edge, both ways. A side can lead to several maps as long
 * as they don't share any of it: whatever overlaps the new one is undone, and so is
 * `instead`, the map this one takes the place of (every map on that side if not given).
 */
export function connect(p: Project, from: string, edge: Edge, to: string | null, offset = 0, instead?: string | null) {
  const drop = (id: string, side: Edge, gone: (map: string) => boolean) => {
    const m = p.maps[id], list = joins(m), out = list.filter((j) => j.edge === side && gone(j.map))
    if (!out.length) return
    m.connections = joinUp(list.filter((j) => !out.includes(j)))
    for (const j of out) { const other = p.maps[j.map]; if (other) other.connections = joinUp(joins(other).filter((x) => x.edge !== BACK[side] || x.map !== id)) }
  }
  drop(from, edge, (map) => (instead === undefined ? true : map === instead))
  if (!to || !p.maps[to]) return
  const long = (m: GameMap) => (edge === 'north' || edge === 'south' ? m.w : m.h)
  const add = (a: string, side: Edge, b: string, at: number) => {
    const m = p.maps[a], there = new Map(joins(m).filter((j) => j.edge === side).map((j) => [j.map, j.offset])), size = long(p.maps[b])
    drop(a, side, (map) => { const o = there.get(map)!, other = p.maps[map]; return map === b || !other || (o < at + size && at < o + long(other)) })
    m.connections = joinUp([...joins(m), { edge: side, map: b, offset: at }])
  }
  add(from, edge, to, offset)
  add(to, BACK[edge], from, -offset)
}

/** Removes a map and everything that led to it. */
export function removeMap(p: Project, id: string) {
  delete p.maps[id]
  p.mapOrder = p.mapOrder.filter((m) => m !== id)
  for (const m of Object.values(p.maps)) {
    if (joins(m).some((j) => j.map === id)) m.connections = joinUp(joins(m).filter((j) => j.map !== id))
    if (m.surface?.also) m.surface.also = m.surface.also.filter((b) => b.map !== id)
    for (const k of ['dive', 'surface', 'hole'] as const) if (m[k]?.map === id) delete m[k]
    if (m.forms) m.forms = m.forms.filter((f) => f.map !== id)
    for (const o of m.objects) if (o.kind === 'door' && o.to?.map === id) o.to = null
  }
  if (p.start.map === id) {
    const next = p.maps[p.mapOrder[0]]
    if (next) Object.assign(p.start, { map: next.id, ...freeSpot(p, next) })
  }
}

/** A walkable tile, as close to the middle as possible. */
export function freeSpot(p: Project, m: GameMap): { x: number; y: number } {
  const cx = Math.floor(m.w / 2), cy = Math.floor(m.h / 2)
  const all = rectCells(0, 0, m.w, m.h).sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy))
  const hit = all.find(([x, y]) => kindAt(p, m, x, y) === 'floor' && !m.objects.some((o) => o.x === x && o.y === y))
  return hit ? { x: hit[0], y: hit[1] } : { x: cx, y: cy }
}

export const INTERIORS = [
  { id: 'house', name: 'House' }, { id: 'center', name: 'Healing centre' }, { id: 'shop', name: 'Shop' }, { id: 'lab', name: 'Laboratory' }, { id: 'empty', name: 'Empty room' },
]

/** Furnished room built from the starter "Indoors" tiles; the exit mat is at `mat`. */
export function buildInterior(p: Project, kind: string, name: string): { map: GameMap; mat: { x: number; y: number } } | null {
  if (!p.tilesets.indoors) return null
  const I = 'indoors'
  const big = kind === 'center' || kind === 'lab'
  const w = big ? 13 : kind === 'shop' ? 10 : 9, h = big ? 10 : 8
  const m = emptyMap(freshId(p.maps, name), name, w, h, I)
  const b = (t: string, x: number, y: number, bw: number, bh: number) => brush(p, m, I, t, rectCells(x, y, bw, bh))
  const s = (id: string, x: number, y: number) => stampById(p, m, I, id, x, y)
  b(kind === 'house' || kind === 'empty' ? 'wood' : 'tile', 0, 0, w, h)
  b(kind === 'center' ? 'pinkwall' : kind === 'shop' || kind === 'lab' ? 'bluewall' : 'wall', 0, 0, w, 2)
  const voidTile = p.tilesets.indoors.terrains.find((t) => t.id === 'void')!.tiles[0]
  m.border = cell(0, voidTile)
  m.indoor = true
  m.backdrop = 'indoor'
  m.music = 'chip:indoor'
  const mat = { x: Math.floor(w / 2), y: h - 1 }
  s('mat', mat.x, mat.y)
  const talk = (nm: string, sprite: string, x: number, y: number, script: Block[], dir: Dir = 'down') =>
    p.characters[sprite] && m.objects.push({ kind: 'character', id: newObjectId(m, 'character'), name: nm, x, y, sprite, dir, movement: 'still', script, trainer: null, showIf: null })
  if (kind === 'house') {
    s('bookshelf', 0, 0); s('window', 3, 0); s('window', 6, 0); s('tv', 4, 1); s('plant', 8, 0)
    b('rug', 3, 3, 4, 3); s('table', 4, 4); s('stool', 3, 5); s('stool', 6, 5)
  }
  if (kind === 'center') {
    b('counter', 3, 3, 7, 1); s('healer', 3, 1); s('computer', 10, 1); s('plant', 0, 1); s('plant', 12, 1)
    b('rug', 5, 5, 3, 3); s('table', 1, 6); s('table', 10, 6)
    talk('Nurse', 'nurse', 6, 2, [
      { t: 'ask', text: 'Welcome! Shall I heal your Pokémon?', yes: [{ t: 'say', text: "All right, I'll take them for a moment.", name: 'Nurse' }, { t: 'heal' }, { t: 'say', text: 'Thank you for waiting! Your Pokémon are fighting fit. See you again!', name: 'Nurse' }], no: [{ t: 'say', text: 'Come back any time!', name: 'Nurse' }] },
    ])
    m.objects.push({ kind: 'sign', id: 'sign1', name: 'Storage computer', x: 10, y: 2, script: [{ t: 'say', text: '{player} switched on the computer.' }, { t: 'storage' }], showIf: null })
  }
  if (kind === 'shop') {
    b('shopcounter', 0, 3, 3, 1); b('shopcounter', 2, 3, 1, 2); s('shelf', 4, 0); s('shelf', 7, 0); s('shelf', 6, 4); s('shelf', 8, 4)
    talk('Clerk', 'clerk', 1, 2, [{ t: 'say', text: 'Welcome! What can I get you?', name: 'Clerk' }, { t: 'shop', items: Object.values(p.items).filter((i) => i.price > 0 && i.pocket !== 'key').slice(0, 7).map((i) => i.id) }, { t: 'say', text: 'Please come again!', name: 'Clerk' }])
  }
  if (kind === 'lab') {
    s('bookshelf', 0, 0); s('bookshelf', 2, 0); s('computer', 5, 0); s('labdesk', 8, 0); s('labdesk', 5, 3); s('plant', 12, 0); s('bookshelf', 0, 5); s('bookshelf', 11, 5)
  }
  return { map: m, mat }
}

/**
 * Drops a building and, when asked, makes the inside too, with doors
 * linked both ways. Returns the door that was added.
 */
export function addBuilding(p: Project, m: GameMap, slot: number, s: Stamp, x: number, y: number, inside: string | null, name = s.name): DoorObject | null {
  placeStamp(m, slot, s, x, y)
  if (!s.door) return null
  const at = { x: x + s.door[0], y: y + s.door[1] }
  // Replacing a building reuses its doorway instead of stacking a second one.
  m.objects = m.objects.filter((o) => !(o.kind === 'door' && o.x === at.x && o.y === at.y))
  const door: DoorObject = { kind: 'door', id: newObjectId(m, 'door'), name: `${name} door`, ...at, to: null, exit: null, showIf: null }
  m.objects.push(door)
  const room = inside ? buildInterior(p, inside, name) : null
  if (room) {
    p.maps[room.map.id] = room.map
    p.mapOrder.splice(p.mapOrder.indexOf(m.id) + 1, 0, room.map.id)
    room.map.objects.push({ kind: 'door', id: 'door1', name: 'Exit', ...room.mat, to: { map: m.id, ...at, dir: 'down' }, exit: 'down', showIf: null })
    door.to = { map: room.map.id, ...room.mat, dir: 'up' }
  }
  return door
}
