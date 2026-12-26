/** Smart terrain: picks edge and corner tiles from a cell's neighbours. */
import { cell, cellSlot, cellTile, type GameMap, type Terrain, type Tileset } from './project'

// Neighbour bits. A corner only counts when both sides next to it match,
// which folds the 256 combinations down to the 47 that look different.
export const N = 1, E = 2, S = 4, W = 8, NE = 16, SE = 32, SW = 64, NW = 128

export function reduceMask(m: number): number {
  if (!(m & N) || !(m & E)) m &= ~NE
  if (!(m & S) || !(m & E)) m &= ~SE
  if (!(m & S) || !(m & W)) m &= ~SW
  if (!(m & N) || !(m & W)) m &= ~NW
  return m
}

/** The 47 distinct masks, ascending. `Terrain.tiles` follows this order. */
export const BLOB_MASKS: number[] = [...new Set(Array.from({ length: 256 }, (_, i) => reduceMask(i)))].sort((a, b) => a - b)
const INDEX = new Map(BLOB_MASKS.map((m, i) => [m, i]))

export function terrainTile(t: Terrain, mask: number): number {
  return t.tiles.length === 1 ? t.tiles[0] : t.tiles[INDEX.get(reduceMask(mask))!]
}

/**
 * Builds all 47 shapes from a 3×3 block, the way most tile sheets draw
 * terrain. `inner` holds the four inside corners (bottom-right piece
 * missing first: SE, SW, NE, NW) when the sheet has them.
 */
export function terrainFromNine(topLeft: number, columns: number, inner?: number[]): number[] {
  const at = (cx: number, cy: number) => topLeft + cy * columns + cx
  return BLOB_MASKS.map((m) => {
    const cx = m & W ? (m & E ? 1 : 2) : m & E ? 0 : 1
    const cy = m & N ? (m & S ? 1 : 2) : m & S ? 0 : 1
    if (inner && (m & 15) === 15) {
      if (!(m & SE)) return inner[0]
      if (!(m & SW)) return inner[1]
      if (!(m & NE)) return inner[2]
      if (!(m & NW)) return inner[3]
    }
    return at(cx, cy)
  })
}

const memo = new WeakMap<Terrain, Set<number>>()
export function terrainSet(t: Terrain): Set<number> {
  let s = memo.get(t)
  if (!s) memo.set(t, (s = new Set([...t.tiles, ...(t.variants ?? [])])))
  return s
}

function has(m: GameMap, layer: number[], slot: number, set: Set<number>, x: number, y: number): boolean {
  // Terrain carries on past the edge, so water at a border has no false shore.
  x = Math.max(0, Math.min(m.w - 1, x))
  y = Math.max(0, Math.min(m.h - 1, y))
  const v = layer[y * m.w + x]
  return v !== 0 && cellSlot(v) === slot && set.has(cellTile(v))
}

function maskAt(m: GameMap, layer: number[], slot: number, set: Set<number>, x: number, y: number): number {
  const t = (dx: number, dy: number, bit: number) => (has(m, layer, slot, set, x + dx, y + dy) ? bit : 0)
  return t(0, -1, N) | t(1, 0, E) | t(0, 1, S) | t(-1, 0, W) | t(1, -1, NE) | t(1, 1, SE) | t(-1, 1, SW) | t(-1, -1, NW)
}

/** Deterministic sprinkle so repainting a cell doesn't make it flicker. */
function pickVariant(t: Terrain, x: number, y: number): number {
  const v = t.variants
  if (!v?.length) return t.tiles[0]
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = (h ^ (h >>> 16)) >>> 0
  return h % 5 === 0 ? v[(h >>> 8) % v.length] : t.tiles[0]
}

/** Re-picks the edges of every terrain on `layer` around the given cells. */
function refresh(m: GameMap, tilesets: Tileset[], layerName: Terrain['layer'], cells: [number, number][]) {
  const layer = m.layers[layerName]
  const seen = new Set<number>()
  for (const [cx, cy] of cells)
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue
        const i = y * m.w + x
        if (seen.has(i)) continue
        seen.add(i)
        const v = layer[i]
        if (!v) continue
        const slot = cellSlot(v)
        const t = tilesets[slot]?.terrains.find((t) => t.layer === layerName && t.tiles.length > 1 && terrainSet(t).has(cellTile(v)))
        if (t) layer[i] = cell(slot, terrainTile(t, maskAt(m, layer, slot, terrainSet(t), x, y)))
      }
}

/** Paints terrain in place (the caller hands over a draft or a copy). */
export function paintTerrain(m: GameMap, tilesets: Tileset[], slot: number, t: Terrain, cells: [number, number][]) {
  const layer = m.layers[t.layer]
  const inside = cells.filter(([x, y]) => x >= 0 && y >= 0 && x < m.w && y < m.h)
  for (const [x, y] of inside) {
    layer[y * m.w + x] = cell(slot, t.tiles.length === 1 ? pickVariant(t, x, y) : t.tiles[0])
    // Ground terrain replaces whatever small detail stood there.
    if (t.layer === 'ground') m.layers.detail[y * m.w + x] = 0
  }
  refresh(m, tilesets, t.layer, inside)
  if (t.layer === 'ground') refresh(m, tilesets, 'detail', inside)
}

/** Clears detail and roof tiles first; clearing again resets the ground. */
export function eraseCells(m: GameMap, tilesets: Tileset[], cells: [number, number][], ground: number) {
  const inside = cells.filter(([x, y]) => x >= 0 && y >= 0 && x < m.w && y < m.h)
  for (const [x, y] of inside) {
    const i = y * m.w + x
    if (m.layers.detail[i] || m.layers.over[i] || m.solid[i]) m.layers.detail[i] = m.layers.over[i] = m.solid[i] = 0
    else m.layers.ground[i] = ground
  }
  refresh(m, tilesets, 'ground', inside)
  refresh(m, tilesets, 'detail', inside)
}

export function floodCells(m: GameMap, layer: number[], x: number, y: number, same: (a: number, b: number) => boolean): [number, number][] {
  const from = layer[y * m.w + x]
  const out: [number, number][] = []
  const seen = new Uint8Array(m.w * m.h)
  const stack = [[x, y]]
  while (stack.length) {
    const [cx, cy] = stack.pop()!
    if (cx < 0 || cy < 0 || cx >= m.w || cy >= m.h) continue
    const i = cy * m.w + cx
    if (seen[i] || !same(layer[i], from)) continue
    seen[i] = 1
    out.push([cx, cy])
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1])
  }
  return out
}
