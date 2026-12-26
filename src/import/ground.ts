/**
 * Lays a map's ground from the games' own blocks: 10 bits of tile, 2 of
 * blocked or not, and 4 of height. Heights follow event_object_movement.c
 * (IsElevationMismatchAt): 0 joins any two, 15 is a bridge and keeps the
 * height you came with, and other heights don't mix.
 */
import { cell, type GameMap } from '../engine/project'
import type { Pair, TileSheets } from './tiles'

const SHUT: Record<string, string> = { EAST: 'r', WEST: 'l', NORTH: 'u', SOUTH: 'd', NORTHEAST: 'ur', NORTHWEST: 'ul', SOUTHEAST: 'dr', SOUTHWEST: 'dl', SOUTH_AND_NORTH: 'ud', WEST_AND_EAST: 'lr' }

export function layGround(m: GameMap, p: Pair, grid: ArrayLike<number>, sheets: TileSheets) {
  const { w, h } = m, n = w * h, open = (i: number) => !(grid[i] & 0xc00), high = (i: number) => grid[i] >> 12
  const does: string[] = []
  for (let i = 0; i < n; i++) {
    const k = p.look(grid[i] & 0x3ff), over = k && k.over >= 0 ? cell(k.slot, k.over) : 0
    // Up on something high, people stand in front of what would otherwise cover them.
    const up = open(i) && high(i) >= 4 && high(i) <= 12 && high(i) % 2 === 0
    m.layers.ground[i] = k ? cell(k.slot, k.ground) : 0
    m.layers.detail[i] = up ? over : 0
    m.layers.over[i] = up ? 0 : over
    m.solid[i] = sheets.mark(p, k, !open(i))
    does.push(k?.does ?? '')
  }
  // Bridges: which way they're walked shows in where the high ground is.
  const seen = new Set<number>()
  for (let i = 0; i < n; i++) {
    if (high(i) !== 15 || !open(i) || seen.has(i)) continue
    const part = [i], ends = new Set<string>()
    const vote = new Map<number, 'across' | 'along'>()
    seen.add(i)
    for (const c of part) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = (c % w) + dx, y = Math.floor(c / w) + dy, q = y * w + x
      if (x < 0 || y < 0 || x >= w || y >= h || !open(q)) continue
      if (high(q) === 15) { if (!seen.has(q)) { seen.add(q); part.push(q) } }
      else if (high(q) >= 4 && high(q) % 2 === 0) { const way = dx ? 'across' : 'along'; ends.add(way); vote.set(c, way) }
    }
    if (!ends.size) continue
    const all = ends.has('along') ? 'along' : 'across'
    for (const c of part) m.solid[c] = (ends.size > 1 ? (vote.get(c) ?? all) : all) === 'across' ? 3 : 4
  }
  // Cliff edges, and tiles with a fence along one side.
  const edges: Record<number, number> = {}, shut = (i: number, s: string) => (SHUT[/IMPASSABLE_(\w+)$/.exec(does[i])?.[1] ?? ''] ?? '').includes(s)
  for (let i = 0; i < n; i++) for (const [q, bit, a, b] of [[i + 1, 1, 'r', 'l'], [i + w, 2, 'd', 'u']] as const) {
    if ((bit === 1 && (i + 1) % w === 0) || q >= n || !open(i) || !open(q)) continue
    const [x, y] = [high(i), high(q)], sea = isSea(does[i]) || isSea(does[q])
    if (shut(i, a) || shut(q, b) || (x !== y && x && y && x !== 15 && y !== 15 && !sea && !/^JUMP_/.test(does[i] + does[q]) && !/^JUMP_/.test(does[q]))) edges[i] = (edges[i] ?? 0) | bit
  }
  if (Object.keys(edges).length) m.edges = edges
}
const isSea = (b: string) => /WATER|CURRENT|SURFACING|SEAWEED/.test(b)

