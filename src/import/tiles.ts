/**
 * Turns the games' map tiles, which are built from small pieces in many
 * palettes, into one ordinary picture per tileset. How tiles are layered
 * follows DrawMetatile in field_camera.c; which palettes and tiles belong
 * to which half of a tileset follows fieldmap.c.
 */
import type { Dir, TileKind, Tileset } from '../engine/project'
import { writePng } from './png'
import type { PackFiles } from './pack'

export const BACK: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' }
const GRASS = new Set(['TALL_GRASS', 'LONG_GRASS', 'ASHGRASS', 'CYCLING_ROAD_PULL_DOWN_GRASS', 'SEAWEED', 'SEAWEED_NO_SURFACING']), CAVE = new Set(['CAVE', 'DEEP_SAND', 'INDOOR_ENCOUNTER', 'FOOTPRINTS'])
const WATER = /^(POND_WATER|INTERIOR_DEEP_WATER|DEEP_WATER|WATERFALL|SOOTOPOLIS_DEEP_WATER|OCEAN_WATER|FAST_WATER|CYCLING_ROAD_WATER)$/
const WAY: Record<string, Dir> = { EAST: 'right', WEST: 'left', NORTH: 'up', SOUTH: 'down', EASTWARD: 'right', WESTWARD: 'left', NORTHWARD: 'up', SOUTHWARD: 'down', RIGHT: 'right', LEFT: 'left', UP: 'up', DOWN: 'down' }
/** Tiles that move people by themselves, from field_player_avatar.c. */
function carries(b: string): TileKind | null {
  const flow = /^(\w+WARD)_CURRENT$/.exec(b), walk = /^(?:WALK|SLIDE)_(NORTH|SOUTH|EAST|WEST)$/.exec(b), spin = /^SPIN_(RIGHT|LEFT|UP|DOWN)$/.exec(b)
  return flow && WAY[flow[1]] ? `current-${WAY[flow[1]]}` : walk ? `push-${WAY[walk[1]]}` : spin ? `spin-${WAY[spin[1]]}`
    : ({ ICE: 'ice', TRICK_HOUSE_PUZZLE_8_FLOOR: 'ice', STOP_SPINNING: 'spin-stop', THIN_ICE: 'thin', CRACKED_FLOOR: 'cracked', DEEP_WATER: 'deep', INTERIOR_DEEP_WATER: 'deep', SOOTOPOLIS_DEEP_WATER: 'deep' } as Record<string, TileKind>)[b] ?? null
}
export const kindOf = (b: string): TileKind => carries(b) ??
  (GRASS.has(b) ? 'grass' : CAVE.has(b) ? 'cave' : b === 'WATERFALL' ? 'waterfall' : WATER.test(b) ? 'water' : b === 'COUNTER' ? 'counter' : /^JUMP_SOUTH/.test(b) ? 'ledge-down' : b === 'JUMP_WEST' ? 'ledge-left' : b === 'JUMP_EAST' ? 'ledge-right' : /^JUMP_/.test(b) ? 'wall' : 'floor')
/** For exits you walk off: the way you press. */
export function exitOf(b: string): Dir | null {
  const m = /^(?:(NORTH|SOUTH|EAST|WEST)_ARROW_WARP|WATER_(SOUTH)_ARROW_WARP|DEEP_(SOUTH)_WARP|(?:UP|DOWN)_(LEFT|RIGHT)_STAIR_WARP)$/.exec(b)
  return m ? ({ NORTH: 'up', SOUTH: 'down', EAST: 'right', WEST: 'left', LEFT: 'left', RIGHT: 'right' } as const)[(m[1] ?? m[2] ?? m[3] ?? m[4]) as 'NORTH'] : null
}
export const opens = (b: string) => /(DOOR|LADDER|ESCALATOR|HOLE|WARP)$/.test(b) && !/SECRET_BASE|CLOSED/.test(b)

/* ------------------------------------------------------------ pictures */

/** One tileset as the game keeps it; `attr` holds [behaviour, layering]. */
/** Tiles redrawn every so many sixtieths of a second. `at` counts from the start of the half. */
export interface TileMove { at: number; frames: Uint8Array[]; ticks: number }
export interface Half { tiles: Uint8Array; meta: Uint16Array; attr: Uint32Array; pals: number[][][]; moves?: TileMove[] }
/** Colour 1 is the black that shows behind everything; colours 2+ are 13 palettes of 15. */
export const COLUMNS = 16
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
const same = (a: Uint8Array, b: Uint8Array) => a.every((v, i) => v === b[i])
class Sheet {
  pics: Uint8Array[] = []
  /** Moving tiles, and the later frames, which go after all the others. */
  moving = new Map<number, { frames: (number | Uint8Array)[]; ms: number }>()
  private seen = new Map<string, number>()
  constructor(readonly colours: number[][]) {}
  add(px: Uint8Array): number { return this.pics.push(px) - 1 }
  /** Same picture, same number; -1 when there's nothing to see. */
  share(px: Uint8Array): number {
    if (!px.some((v) => v)) return -1
    const k = px.join()
    if (!this.seen.has(k)) this.seen.set(k, this.add(px))
    return this.seen.get(k)!
  }
  /** Puts the later frames in; everything up to here is what the maker sees. */
  settle(): Tileset['moving'] {
    const at = new Map<string, number>(), out: NonNullable<Tileset['moving']> = {}
    for (const [i, m] of this.moving) out[i] = { ms: m.ms, frames: m.frames.map((f) => { if (typeof f === 'number') return f; const k = f.join(); if (!at.has(k)) at.set(k, this.add(f)); return at.get(k)! }) }
    return this.moving.size ? out : undefined
  }
  png(): Uint8Array {
    const w = COLUMNS * 16, h = Math.ceil(this.pics.length / COLUMNS) * 16, out = new Uint8Array(w * h)
    this.pics.forEach((p, i) => { for (let y = 0; y < 16; y++) out.set(p.subarray(y * 16, y * 16 + 16), (Math.floor(i / COLUMNS) * 16 + y) * w + (i % COLUMNS) * 16) })
    return writePng(w, h, out, this.colours)
  }
}

export interface Look { slot: number; ground: number; over: number; kind: TileKind; does: string }
/** Two halves used together, as every map does. */
export interface Pair { ids: string[]; look: (n: number) => Look | null }

/**
 * Furniture made of map tiles, as a picture of its own. The top layer is the
 * furniture and the bottom one is the floor, as the game's own preview has it.
 * An even width gets an empty column, so its left middle square stays put.
 */
export function furniturePic(a: Half, b: Half, list: number[], w: number, h: number, wide = false): Uint8Array | null {
  const N = wide ? 640 : 512, P = wide ? 7 : 6, pad = w % 2 ? 0 : 16, W = w * 16 + pad, px = new Uint8Array(W * h * 16), colours: number[][] = [[0, 0, 0]]
  for (let p = 0; p < 13; p++) for (let c = 1; c < 16; c++) colours.push((p < P ? a : b).pals[p]?.[c] ?? [0, 0, 0])
  for (let i = 0; i < w * h; i++) for (let q = 0; q < 4; q++) {
    const v = b.meta[list[i] * 8 + 4 + q]
    if (v === undefined) return null
    const n = v & 0x3ff, pal = v >> 12, from = n < N ? a.tiles : b.tiles, at = (n < N ? n : n - N) * 64
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const c = from[at + (v & 0x800 ? 7 - y : y) * 8 + (v & 0x400 ? 7 - x : x)] ?? 0
      if (c && pal < 13) px[(Math.floor(i / w) * 16 + (q >> 1) * 8 + y) * W + pad + (i % w) * 16 + (q & 1) * 8 + x] = 1 + pal * 15 + c - 1
    }
  }
  return px.some((v) => v) ? writePng(W, h * 16, px, colours) : null
}
/** Squares across and down for each shape, and what furniture of each sort does. */
export const SHAPES = [[1, 1], [2, 1], [3, 1], [4, 2], [2, 2], [1, 2], [1, 3], [2, 4], [3, 3], [3, 2]]
/** What a piece of furniture does, by the original's rule for where it goes: solid, walked on, only its foot is solid, on a wall. */
export const standing = (rule: number, w: number, h: number) => ({ ...(rule === 1 ? { on: 'flat' as const } : rule === 3 ? { on: 'wall' as const } : {}), ...(w > 1 ? { wide: w } : {}), ...(h > 1 && rule !== 2 ? { deep: h } : {}) })

export class TileSheets {
  private sheets = new Map<string, { sheet: Sheet; name: string; looks: Map<number, Look>; votes: Map<number, number>; kinds: Map<number, TileKind> }>()
  constructor(private readonly behaviours: Map<number, string>) {}
  private sheet(id: string, name: string, colours: number[][]) {
    if (!this.sheets.has(id)) this.sheets.set(id, { sheet: new Sheet(colours), name, looks: new Map(), votes: new Map(), kinds: new Map() })
    return this.sheets.get(id)!
  }
  /** `wide` is how FireRed splits the two; Emerald's first half is smaller. */
  pair(a: Half, b: Half, ids: [string, string], names: [string, string], wide: boolean): Pair {
    const N = wide ? 640 : 512, P = wide ? 7 : 6
    const colours: number[][] = [[0, 0, 0], [0, 0, 0]]
    for (let p = 0; p < 13; p++) for (let c = 1; c < 16; c++) colours.push((p < P ? a : b).pals[p]?.[c] ?? [0, 0, 0])
    const main = this.sheet(ids[0], names[0], colours), extra = this.sheet(ids[1], names[1], colours)
    const movesOf = (n: number) => { const h = n < N ? a : b, i = n < N ? n : n - N; return (h.moves ?? []).filter((m) => i >= m.at && i < m.at + m.frames[0].length / 64) }
    const draw = (e: Uint16Array, into: Uint8Array, t = -1) => {
      for (let q = 0; q < 4; q++) {
        const v = e[q], n = v & 0x3ff, pal = v >> 12, m = t < 0 ? undefined : movesOf(n)[0]
        const from = m ? m.frames[Math.floor(t / m.ticks) % m.frames.length] : n < N ? a.tiles : b.tiles, at = ((n < N ? n : n - N) - (m?.at ?? 0)) * 64
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          const c = from[at + (v & 0x800 ? 7 - y : y) * 8 + (v & 0x400 ? 7 - x : x)] ?? 0
          if (c && pal < 13) into[((q >> 1) * 8 + y) * 16 + (q & 1) * 8 + x] = 2 + pal * 15 + c - 1
        }
      }
    }
    const make = (n: number): Look | null => {
      const h = n < N ? a : b, i = n < N ? n : n - N
      if ((i + 1) * 8 > h.meta.length || i >= h.attr.length) return null
      const e = h.meta.subarray(i * 8, i * 8 + 8), layer = h.attr[i] >> 16
      // A shared tile that borrows from the other half looks different on every map set.
      const slot = n >= N || e.some((v) => (v & 0x3ff) >= N || v >> 12 >= P) ? 1 : 0, s = slot ? extra : main
      if (s.looks.has(n)) return s.looks.get(n)!
      const paint = (t = -1) => {
        const ground = new Uint8Array(256), over = new Uint8Array(256)
        draw(e.subarray(0, 4), ground, t)
        draw(e.subarray(4, 8), layer === 1 ? ground : over, t)
        for (let k = 0; k < 256; k++) ground[k] ||= 1
        return { ground, over }
      }
      const { ground, over } = paint()
      const does = this.behaviours.get(h.attr[i] & 0xffff) ?? ''
      const look: Look = { slot, ground: s.sheet.add(ground), over: s.sheet.share(over), kind: kindOf(does), does }
      s.looks.set(n, look)
      const moves = [...new Set([...e].flatMap((v) => movesOf(v & 0x3ff)))]
      if (moves.length) {
        const ticks = moves.map((m) => m.ticks).reduce(gcd), all = Math.min(32, moves.map((m) => (m.ticks / ticks) * m.frames.length).reduce((x, y) => (x * y) / gcd(x, y)))
        const steps = Array.from({ length: all }, (_, i) => paint(i * ticks))
        for (const [i, still, which] of [[look.ground, ground, 'ground'], [look.over, over, 'over']] as const) {
          if (i < 0 || s.sheet.moving.has(i) || steps.every((p) => same(p[which], still))) continue
          s.sheet.moving.set(i, { ms: Math.round((ticks * 1000) / 60), frames: steps.map((p) => (same(p[which], still) ? i : p[which])) })
        }
      }
      s.kinds.set(look.ground, look.kind)
      return look
    }
    // The whole set, in its own order, so it's useful for making new maps too.
    for (let n = 0; n < Math.min(N, a.meta.length >> 3); n++) if (!a.meta.subarray(n * 8, n * 8 + 8).some((v) => (v & 0x3ff) >= N || v >> 12 >= P)) make(n)
    for (let n = 0; n < b.meta.length >> 3; n++) make(N + n)
    return { ids, look: make }
  }
  /** Counts where a plain tile is walked on and where it isn't. */
  vote(p: Pair, block: number, solid: boolean) {
    const k = p.look(block)
    if (k?.kind === 'floor') { const s = this.sheets.get(p.ids[k.slot])!; s.votes.set(k.ground, (s.votes.get(k.ground) ?? 0) + (solid ? 1 : -1)) }
  }
  /** A tile is solid if most maps say so; the exceptions are marked on the map itself. */
  settle() { for (const s of this.sheets.values()) for (const [i, v] of s.votes) if (v > 0) s.kinds.set(i, 'wall') }
  /** Whether this square needs marking: 0 as usual, 1 solid here, 2 open here. */
  mark(p: Pair, k: Look | null, solid: boolean): number {
    const usual = k ? this.sheets.get(p.ids[k.slot])!.kinds.get(k.ground)! : 'wall'
    // Ledges, water and counters are solid in their own way.
    return usual === 'floor' || usual === 'grass' || usual === 'cave' || /^(ice|thin|cracked|push|spin)/.test(usual) ? (solid ? 1 : 0) : usual === 'wall' && !solid ? 2 : 0
  }
  finish(files: PackFiles, path: (id: string) => string): Record<string, Tileset> {
    const out: Record<string, Tileset> = {}
    for (const [id, s] of this.sheets) {
      if (!s.sheet.pics.length) continue
      const image = path(id)
      const count = s.sheet.pics.length, moving = s.sheet.settle()
      files.set(image, s.sheet.png())
      out[id] = { id, name: s.name, image, columns: COLUMNS, count, ...(moving ? { moving } : {}), kinds: Object.fromEntries([...s.kinds].filter(([, k]) => k !== 'floor')), terrains: [], stamps: [] }
    }
    return out
  }
}
