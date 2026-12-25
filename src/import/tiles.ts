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
const GRASS = new Set(['TALL_GRASS', 'LONG_GRASS', 'ASHGRASS', 'CYCLING_ROAD_PULL_DOWN_GRASS']), CAVE = new Set(['CAVE', 'DEEP_SAND', 'INDOOR_ENCOUNTER', 'FOOTPRINTS'])
const WATER = /^(POND_WATER|INTERIOR_DEEP_WATER|DEEP_WATER|WATERFALL|SOOTOPOLIS_DEEP_WATER|OCEAN_WATER|NO_SURFACING|SEAWEED|SEAWEED_NO_SURFACING|(EAST|WEST|NORTH|SOUTH)WARD_CURRENT|FAST_WATER|CYCLING_ROAD_WATER)$/
export const kindOf = (b: string): TileKind =>
  GRASS.has(b) ? 'grass' : CAVE.has(b) ? 'cave' : b === 'WATERFALL' ? 'waterfall' : WATER.test(b) ? 'water' : b === 'COUNTER' ? 'counter' : /^JUMP_SOUTH/.test(b) ? 'ledge-down' : b === 'JUMP_WEST' ? 'ledge-left' : b === 'JUMP_EAST' ? 'ledge-right' : /^JUMP_/.test(b) ? 'wall' : 'floor'
/** For exits you walk off: the way you press. */
export function exitOf(b: string): Dir | null {
  const m = /^(?:(NORTH|SOUTH|EAST|WEST)_ARROW_WARP|WATER_(SOUTH)_ARROW_WARP|DEEP_(SOUTH)_WARP|(?:UP|DOWN)_(LEFT|RIGHT)_STAIR_WARP)$/.exec(b)
  return m ? ({ NORTH: 'up', SOUTH: 'down', EAST: 'right', WEST: 'left', LEFT: 'left', RIGHT: 'right' } as const)[(m[1] ?? m[2] ?? m[3] ?? m[4]) as 'NORTH'] : null
}
export const opens = (b: string) => /(DOOR|LADDER|ESCALATOR|HOLE|WARP)$/.test(b) && !/SECRET_BASE|CLOSED/.test(b)

/* ------------------------------------------------------------ pictures */

/** One tileset as the game keeps it; `attr` holds [behaviour, layering]. */
export interface Half { tiles: Uint8Array; meta: Uint16Array; attr: Uint32Array; pals: number[][][] }
/** Colour 1 is the black that shows behind everything; colours 2+ are 13 palettes of 15. */
export const COLUMNS = 16
class Sheet {
  pics: Uint8Array[] = []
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
  png(): Uint8Array {
    const w = COLUMNS * 16, h = Math.ceil(this.pics.length / COLUMNS) * 16, out = new Uint8Array(w * h)
    this.pics.forEach((p, i) => { for (let y = 0; y < 16; y++) out.set(p.subarray(y * 16, y * 16 + 16), (Math.floor(i / COLUMNS) * 16 + y) * w + (i % COLUMNS) * 16) })
    return writePng(w, h, out, this.colours)
  }
}

export interface Look { slot: number; ground: number; over: number; kind: TileKind; does: string }
/** Two halves used together, as every map does. */
export interface Pair { ids: string[]; look: (n: number) => Look | null }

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
    const draw = (e: Uint16Array, into: Uint8Array) => {
      for (let q = 0; q < 4; q++) {
        const v = e[q], n = v & 0x3ff, from = n < N ? a.tiles : b.tiles, at = (n < N ? n : n - N) * 64, pal = v >> 12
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
      const ground = new Uint8Array(256), over = new Uint8Array(256)
      draw(e.subarray(0, 4), ground)
      draw(e.subarray(4, 8), layer === 1 ? ground : over)
      for (let k = 0; k < 256; k++) ground[k] ||= 1
      const does = this.behaviours.get(h.attr[i] & 0xffff) ?? ''
      const look: Look = { slot, ground: s.sheet.add(ground), over: s.sheet.share(over), kind: kindOf(does), does }
      s.looks.set(n, look)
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
    return usual === 'floor' || usual === 'grass' || usual === 'cave' ? (solid ? 1 : 0) : usual === 'wall' && !solid ? 2 : 0
  }
  finish(files: PackFiles, path: (id: string) => string): Record<string, Tileset> {
    const out: Record<string, Tileset> = {}
    for (const [id, s] of this.sheets) {
      if (!s.sheet.pics.length) continue
      const image = path(id)
      files.set(image, s.sheet.png())
      out[id] = { id, name: s.name, image, columns: COLUMNS, count: s.sheet.pics.length, kinds: Object.fromEntries([...s.kinds].filter(([, k]) => k !== 'floor')), terrains: [], stamps: [] }
    }
    return out
  }
}
