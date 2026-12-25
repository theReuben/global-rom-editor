/** Edits the map view can make, each a single undo step. */
import { addBuilding, brush as paint, newObjectId, placeStamp, rectCells, setsOf, slotFor } from '../../engine/build'
import { copyArea, pasteArea, type Clip } from '../../engine/area'
import { cell, cellSlot, cellTile, DELTA, sideOf, type Dir, type GameMap, type MapObject, type Project } from '../../engine/project'
import { eraseCells, floodCells, terrainSet } from '../../engine/terrain'
import { edit, editMap, select, studio } from '../store'
import { toast } from '../ui'
import { setTool, tool, type Brush } from './tool'

type Cells = [number, number][]

export function paintCells(map: string, b: Brush, cells: Cells, key: string) {
  if (b.kind === 'terrain') editMap('Paint', map, (m, p) => paint(p, m, b.tileset, b.id, cells), key)
  if (b.kind === 'tiles')
    editMap('Paint tiles', map, (m, p) => {
      const slot = slotFor(m, b.tileset), t = p.tilesets[b.tileset]
      for (const [x, y] of cells) for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) {
        const tile = b.tile + j * t.columns + i
        if (x + i < m.w && y + j < m.h && x + i >= 0 && y + j >= 0 && tile < t.count) m.layers[b.layer][(y + j) * m.w + x + i] = cell(slot, tile)
      }
    }, key)
}

/** Rectangle and fill with a block of tiles repeat the pattern. */
export function paintArea(map: string, b: Brush, cells: Cells, label: string) {
  if (b.kind === 'terrain') return paintCells(map, b, cells, '')
  if (b.kind !== 'tiles' || !cells.length) return
  const x0 = Math.min(...cells.map((c) => c[0])), y0 = Math.min(...cells.map((c) => c[1]))
  editMap(label, map, (m, p) => {
    const slot = slotFor(m, b.tileset), t = p.tilesets[b.tileset]
    for (const [x, y] of cells) m.layers[b.layer][y * m.w + x] = cell(slot, b.tile + ((y - y0) % b.h) * t.columns + ((x - x0) % b.w))
  })
}

export function fillFrom(map: string, b: Brush, x: number, y: number) {
  const { project: p } = studio(), m = p.maps[map]
  if (b.kind !== 'terrain' && b.kind !== 'tiles') return
  const layerName = b.kind === 'tiles' ? b.layer : p.tilesets[b.tileset].terrains.find((t) => t.id === b.id)!.layer
  // Edge pieces of one terrain count as the same thing.
  const group = (v: number) => {
    if (!v) return 'none'
    const slot = cellSlot(v), set = p.tilesets[m.tilesets[slot]]
    const t = set?.terrains.find((t) => t.layer === layerName && terrainSet(t).has(cellTile(v)))
    return t ? `${slot}:${t.id}` : String(v)
  }
  const cells = floodCells(m, m.layers[layerName], x, y, (a, c) => group(a) === group(c))
  // Detail fills stay on the ground they started on, or trees would cover the lake.
  const g0 = groundGroup(p, m, y * m.w + x)
  paintArea(map, b, layerName === 'ground' ? cells : cells.filter(([cx, cy]) => groundGroup(p, m, cy * m.w + cx) === g0), 'Fill')
}
function groundGroup(p: Project, m: GameMap, i: number) {
  const v = m.layers.ground[i]
  const t = v ? p.tilesets[m.tilesets[cellSlot(v)]]?.terrains.find((t) => t.layer === 'ground' && terrainSet(t).has(cellTile(v))) : null
  return t?.id ?? String(v)
}

/** The most common plain ground, used when erasing down to nothing. */
function baseGround(p: Project, m: GameMap): number {
  for (let slot = 0; slot < m.tilesets.length; slot++) {
    const t = p.tilesets[m.tilesets[slot]]?.terrains.find((t) => t.layer === 'ground' && t.tiles.length === 1)
    if (t) return cell(slot, t.tiles[0])
  }
  return 0
}
export function erase(map: string, cells: Cells, key: string) {
  editMap('Erase', map, (m, p) => eraseCells(m, setsOf(p, m), cells, baseGround(p, m)), key)
}
export function setWalk(map: string, cells: Cells, value: number, key: string) {
  editMap('Change walkable tiles', map, (m) => { for (const [x, y] of cells) if (x >= 0 && y >= 0 && x < m.w && y < m.h) m.solid[y * m.w + x] = value }, key)
}

/** Closes or opens one side of a tile. */
export function setEdge(map: string, x: number, y: number, d: Dir) {
  editMap('Change walkable tiles', map, (m) => {
    const [nx, ny] = [x + DELTA[d][0], y + DELTA[d][1]]
    if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) return
    const [i, bit] = sideOf(m, x, y, d), v = ((m.edges ??= {})[i] ?? 0) ^ bit
    if (v) m.edges[i] = v; else delete m.edges[i]
  })
}

/** Puts an object, building or thing on the map; the drop end of drag and drop. */
export function drop(map: string, b: Brush, x: number, y: number) {
  const p = studio().project
  if (b.kind === 'stamp') {
    const t = p.tilesets[b.tileset], s = t?.stamps.find((s) => s.id === b.id)
    if (!s) return
    if (!s.door) return editMap(`Add ${s.name}`, map, (m) => placeStamp(m, slotFor(m, b.tileset), s, x, y))
    edit(`Add ${s.name}`, (d) => { const m = d.maps[map]; addBuilding(d, m, slotFor(m, b.tileset), s, x, y, s.interior ?? null) })
    toast(s.interior ? `${s.name} added, with a room inside.` : `${s.name} added.`, { undo: true })
    return
  }
  if (b.kind === 'terrain' || b.kind === 'tiles') return paintCells(map, b, [[x, y]], '')
  if (b.kind === 'clip') return paste(map, b.clip, x, y)
  const m = p.maps[map]
  if (x < 0 || y < 0 || x >= m.w || y >= m.h) return
  const id = newObjectId(m, b.object === 'patch' ? 'character' : b.object)
  const at = { id, x, y, showIf: null }
  const firstItem = Object.keys(p.items)[0] ?? ''
  const o: MapObject =
    b.object === 'character' ? { ...at, kind: 'character', name: p.characters[b.sprite!]?.name ?? 'Person', sprite: b.sprite!, dir: 'down', movement: 'still', script: [{ t: 'say', text: 'Hello!' }], trainer: null }
    : b.object === 'door' ? { ...at, kind: 'door', name: 'Door', to: null, exit: null }
    : b.object === 'sign' ? { ...at, kind: 'sign', name: 'Sign', script: [{ t: 'say', text: 'Write something here.' }] }
    : b.object === 'item' ? { ...at, kind: 'item', name: p.items[firstItem]?.name ?? 'Item', item: firstItem, qty: 1, hidden: false }
    : b.object === 'patch' ? { ...at, kind: 'character', name: 'Berry patch', sprite: Object.values(p.characters).find((c) => c.layout === 'still')?.id ?? Object.keys(p.characters)[0] ?? '', dir: 'down', movement: 'still', script: [], trainer: null, patch: { item: '' } }
    : b.object === 'gate' ? { ...at, kind: 'gate', name: 'Turning gate', arms: [1, 1, 0, 1], turn: 0 }
    : { ...at, kind: 'trigger', name: 'Step trigger', w: 1, h: 1, once: true, script: [] }
  editMap(`Add ${o.name}`, map, (d) => { d.objects.push(o) })
  setTool({ tool: 'select' })
  select({ map, object: id })
}

export function updateObject<T extends MapObject>(map: string, id: string, label: string, fn: (o: T) => void, key = '') {
  edit(label, (p) => { const o = p.maps[map]?.objects.find((o) => o.id === id); if (o) fn(o as T) }, key)
}
export function deleteObject(map: string, id: string) {
  const o = studio().project.maps[map].objects.find((o) => o.id === id)
  if (!o) return
  editMap(`Delete ${o.name}`, map, (m) => { m.objects = m.objects.filter((x) => x.id !== id) })
  select(null)
  toast(`${o.name} deleted.`, { undo: true })
}
export function duplicateObject(map: string, id: string) {
  const m = studio().project.maps[map], o = m.objects.find((o) => o.id === id)
  if (!o) return
  const free = rectCells(o.x - 2, o.y - 2, 5, 5).filter(([x, y]) => x >= 0 && y >= 0 && x < m.w && y < m.h && !m.objects.some((q) => q.x === x && q.y === y))
    .sort((a, b) => Math.hypot(a[0] - o.x - 0.4, a[1] - o.y) - Math.hypot(b[0] - o.x - 0.4, b[1] - o.y))[0] ?? [o.x, o.y]
  const copy = { ...structuredClone(o), id: newObjectId(m, o.kind), x: free[0], y: free[1] }
  editMap(`Duplicate ${o.name}`, map, (d) => { d.objects.push(copy) })
  select({ map, object: copy.id })
}

/* ------------------------------------------------------- copy and paste */

let clipboard: Clip | null = null
export const hasClip = () => !!clipboard
/** Copies the picked-out tiles and whoever stands on them, or just the selected object. */
export function copy(cut = false): boolean {
  const { project: p, mapId, selection } = studio(), m = p.maps[mapId], area = tool().area?.map === mapId ? tool().area : null
  if (area) {
    clipboard = copyArea(m, area)
    if (cut) clearArea('Cut')
    toast(cut ? 'Cut. Click where it should go, or press Ctrl+V.' : 'Copied. Press Ctrl+V to place it, on this map or another.')
    return true
  }
  const o = selection?.map === mapId && m.objects.find((x) => x.id === selection.object)
  if (!o) return false
  clipboard = { w: 0, h: 0, tilesets: [], layers: { ground: [], detail: [], over: [] }, solid: [], objects: [{ ...structuredClone(o), x: 0, y: 0 }] }
  if (cut) { editMap(`Cut ${o.name}`, mapId, (d) => { d.objects = d.objects.filter((x) => x.id !== o.id) }); select(null) }
  toast(`${o.name} ${cut ? 'cut' : 'copied'}. Press Ctrl+V to place it.`)
  return true
}
/** Picks up what was copied, ready to be put down with a click. */
export function holdClip() {
  if (!clipboard) return
  select(null)
  setTool({ tool: 'paint', brush: { kind: 'clip', clip: clipboard }, area: null })
}
function paste(map: string, clip: Clip, x: number, y: number) {
  let made: string[] = []
  editMap('Paste', map, (m, p) => { made = pasteArea(p, m, clip, x, y) })
  // Someone on their own is usually wanted once; an area may be repeated.
  if (!clip.w && made[0]) { setTool({ tool: 'select' }); select({ map, object: made[0] }) }
}
export function clearArea(label = 'Clear area') {
  const a = tool().area
  if (!a) return
  editMap(label, a.map, (m, p) => {
    const base = baseGround(p, m)
    for (const [x, y] of rectCells(a.x, a.y, a.w, a.h)) { const i = y * m.w + x; m.layers.ground[i] = base; m.layers.detail[i] = m.layers.over[i] = 0; m.solid[i] = 0 }
    m.objects = m.objects.filter((o) => o.x < a.x || o.y < a.y || o.x >= a.x + a.w || o.y >= a.y + a.h)
  })
}
