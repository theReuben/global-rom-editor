/** Draws the two starter tilesets and describes their terrain and buildings. */
import { BLOB_MASKS, N, E, S, W, NE, SE, SW, NW } from '../../src/engine/terrain'
import type { LayerName, Stamp, Terrain, TileKind, Tileset } from '../../src/engine/project'
import { hex, mix, noise, Px, type RGB } from './px'

const COLS = 16
class Sheet {
  tiles: Px[] = []
  kinds: Record<number, TileKind> = {}
  terrains: Terrain[] = []
  stamps: Stamp[] = []
  add(t: Px, kind?: TileKind): number {
    this.tiles.push(t)
    if (kind && kind !== 'floor') this.kinds[this.tiles.length - 1] = kind
    return this.tiles.length - 1
  }
  /** Cuts a drawing into tiles; rows above `solidFrom` go over the player. */
  stamp(id: string, name: string, category: string, img: Px, o: { over?: number; kind?: TileKind; kindAt?: (x: number, y: number) => TileKind | undefined; door?: [number, number]; interior?: string; layer?: LayerName } = {}) {
    const w = img.w / 16, h = img.h / 16
    const layers: Stamp['layers'] = {}
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = img.crop(x * 16, y * 16, 16, 16)
        if (t.empty) continue
        const over = y < (o.over ?? 0)
        const layer = over ? 'over' : (o.layer ?? 'detail')
        const list = (layers[layer] ??= Array(w * h).fill(-1))
        const isDoor = o.door && o.door[0] === x && o.door[1] === y
        list[y * w + x] = this.add(t, over || isDoor ? undefined : (o.kindAt?.(x, y) ?? o.kind ?? 'wall'))
      }
    this.stamps.push({ id, name, category, w, h, layers, ...(o.door ? { door: o.door } : {}), ...(o.interior ? { interior: o.interior } : {}) })
  }
  png(): Px {
    const o = new Px(COLS * 16, Math.ceil(this.tiles.length / COLS) * 16)
    this.tiles.forEach((t, i) => o.blit(t, (i % COLS) * 16, Math.floor(i / COLS) * 16))
    return o
  }
  json(id: string, name: string): Tileset {
    return { id, name, image: `tilesets/${id}.png`, columns: COLS, count: this.tiles.length, kinds: this.kinds, terrains: this.terrains, stamps: this.stamps }
  }
}

/* ------------------------------------------------------------ materials */

const G = { base: hex('#86cc6c'), light: hex('#9cdc80'), dark: hex('#6cb45c'), deep: hex('#4c9450') }
function grass(seed = 0, tufts = 3): Px {
  const t = new Px(16, 16)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, noise(x >> 1, y >> 1, 4) > 0.86 ? G.light : G.base)
  for (let i = 0; i < tufts; i++) {
    const x = 1 + Math.floor(noise(i, seed, 11) * 12), y = 2 + Math.floor(noise(i, seed, 23) * 11)
    t.set(x, y, G.dark); t.set(x + 2, y, G.dark); t.set(x + 1, y + 1, G.dark); t.set(x + 1, y, G.light)
  }
  return t
}

/**
 * Signed depth into a rounded blob for a neighbour mask: how far each pixel
 * of the middle cell is from the outside, with soft outer corners.
 */
function blobDepth(mask: number, inset: number, round: number): Float32Array {
  const size = 48
  const on = new Uint8Array(size * size)
  const cells: [number, number, boolean][] = [
    [1, 1, true], [1, 0, !!(mask & N)], [2, 1, !!(mask & E)], [1, 2, !!(mask & S)], [0, 1, !!(mask & W)],
    [2, 0, !!(mask & NE)], [2, 2, !!(mask & SE)], [0, 2, !!(mask & SW)], [0, 0, !!(mask & NW)],
  ]
  for (const [cx, cy, v] of cells) if (v) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) on[(cy * 16 + y) * size + cx * 16 + x] = 1
  const near = (src: Uint8Array, want: number, r: number) => {
    const out = new Float32Array(size * size)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let best = r
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const X = x + dx, Y = y + dy
            if (X < 0 || Y < 0 || X >= size || Y >= size) continue
            if (src[Y * size + X] === want) best = Math.min(best, Math.hypot(dx, dy))
          }
        out[y * size + x] = best
      }
    return out
  }
  const toEdge = near(on, 0, inset + round + 6)
  const core = new Uint8Array(size * size)
  for (let i = 0; i < core.length; i++) core[i] = toEdge[i] > inset + round ? 1 : 0
  const back = near(core, 1, round + 6)
  const res = new Float32Array(256)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const i = (y + 16) * size + x + 16
      res[y * 16 + x] = core[i] ? round + (toEdge[i] - inset - round) : round - back[i]
    }
  return res
}

function blob(sheet: Sheet, id: string, name: string, layer: LayerName, kind: TileKind, inset: number, round: number,
  paint: (t: Px, x: number, y: number, depth: number, mask: number) => void, under?: () => Px) {
  const tiles = BLOB_MASKS.map((mask) => {
    const t = under ? under() : new Px(16, 16)
    const d = blobDepth(mask, inset, round)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) paint(t, x, y, d[y * 16 + x], mask)
    return sheet.add(t, kind)
  })
  sheet.terrains.push({ id, name, layer, tiles })
}

/* ------------------------------------------------------------- outdoors */

function roofed(w: number, h: number, o: { roof: string; wall: string; door: number; sign?: string[]; signPal?: Record<string, string>; windows: number[]; trim?: string; doorColor?: string }): Px {
  const W = w * 16, H = h * 16
  const p = new Px(W, H)
  const roof = hex(o.roof), wall = hex(o.wall), line = mix(roof, [32, 20, 40], 0.7)
  const roofH = H - 34
  const wallTop = roofH - 2
  // Walls
  p.rect(3, wallTop, W - 6, H - wallTop - 1, mix(wall, [48, 36, 60], 0.65))
  for (let y = wallTop; y < H - 2; y++)
    for (let x = 4; x < W - 4; x++) p.set(x, y, y < wallTop + 5 ? mix(wall, [64, 56, 96], 0.35) : (y - wallTop) % 6 === 5 ? mix(wall, [96, 80, 88], 0.22) : wall)
  p.rect(4, H - 5, W - 8, 3, mix(wall, [72, 64, 80], 0.5))
  // Roof: rows of rounded shingles, brighter towards the ridge
  for (let y = 1; y < roofH; y++) {
    const inset = Math.max(0, 5 - y)
    for (let x = inset; x < W - inset; x++) {
      const row = Math.floor((y - 1) / 6), ry = (y - 1) % 6, off = row % 2 ? 4 : 0, rx = (x + off) % 8
      let c = mix(roof, [255, 248, 220], 0.28 - (y / roofH) * 0.34 > 0 ? 0.28 - (y / roofH) * 0.34 : 0)
      if (y / roofH > 0.8) c = mix(roof, [40, 20, 60], 0.12)
      if (ry === 5 || (rx === 0 && ry > 1)) c = mix(roof, [40, 20, 60], 0.32)
      if (x === inset || x === W - inset - 1 || y === 1) c = line
      if (x === inset + 1 || y === 2) c = mix(roof, [255, 250, 230], 0.5)
      p.set(x, y, c)
    }
  }
  p.rect(0, roofH, W, 1, line)
  p.rect(1, roofH - 3, W - 2, 3, mix(roof, [255, 250, 230], 0.35)).rect(1, roofH - 1, W - 2, 1, mix(roof, [40, 20, 60], 0.35))
  // Windows
  for (const c of o.windows) {
    const x = c * 16 + 2, y = H - 25
    p.box(x, y, 12, 11, '#a8dcf0', o.trim ?? '#786878')
    p.rect(x + 1, y + 1, 10, 3, '#78b8e0').rect(x + 5, y + 1, 2, 9, o.trim ?? '#c8b8b0')
    p.set(x + 2, y + 6, '#f0ffff'); p.set(x + 3, y + 5, '#f0ffff'); p.set(x + 8, y + 7, '#f0ffff'); p.set(x + 9, y + 6, '#f0ffff')
    p.rect(x - 1, y + 11, 14, 2, '#f8f0e0')
  }
  // Door
  const dx = o.door * 16
  p.box(dx + 1, H - 20, 14, 20, o.doorColor ?? '#a86838', '#503028')
  p.rect(dx + 3, H - 18, 10, 7, mix(hex(o.doorColor ?? '#a86838'), [255, 240, 200], 0.3))
  p.rect(dx + 3, H - 9, 10, 7, mix(hex(o.doorColor ?? '#a86838'), [255, 240, 200], 0.15))
  p.rect(dx + 11, H - 11, 2, 2, '#f8d868')
  p.rect(dx - 1, H - 22, 18, 3, line)
  if (o.sign) {
    const sw = o.sign[0].length + 6, sx = Math.round((o.door + 0.5) * 16 - sw / 2), sy = roofH - o.sign.length - 9
    p.box(sx, sy, sw, o.sign.length + 6, '#fffcf4', line)
    p.art(o.sign, o.signPal!, sx + 3, sy + 3)
  }
  return p
}

const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...']
const BAG = ['..###..', '.#...#.', '#######', '##o#o##', '#######', '#######', '.#####.']

function tree(): Px {
  const p = new Px(32, 48)
  // trunk and shadow
  for (let y = 38; y < 47; y++) for (let x = 6; x < 27; x++) if (((x - 16) / 11) ** 2 + ((y - 43) / 4) ** 2 < 1) p.set(x, y, '#5c9c50')
  p.rect(12, 34, 8, 11, '#604030').rect(13, 34, 4, 10, '#a07048').rect(13, 34, 2, 10, '#b88858')
  const c = [hex('#205848'), hex('#2c7850'), hex('#409c58'), hex('#60b868'), hex('#88d078')]
  const clumps: [number, number, number][] = [[8, 28, 8], [24, 28, 8], [16, 30, 9], [7, 19, 7], [25, 19, 7], [16, 21, 10], [11, 11, 7], [21, 11, 7], [16, 7, 6]]
  for (const [cx, cy, r] of clumps)
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++) {
        const d = Math.hypot(x - cx, y - cy) / r
        if (d > 1) continue
        const l = (-0.5 * (x - cx) - 0.75 * (y - cy)) / r + (noise(x, y, 5) - 0.5) * 0.35
        p.set(x, y, d > 0.88 ? c[l > 0.55 ? 2 : 0] : l > 0.62 ? c[4] : l > 0.2 ? c[3] : l > -0.3 ? c[2] : c[1])
      }
  return p
}

export function outdoors(): { sheet: Px; json: Tileset } {
  const s = new Sheet()
  const g = [grass(0, 0), grass(1, 2), grass(2, 3), grass(7, 1)].map((t) => s.add(t))
  s.terrains.push({ id: 'grass', name: 'Grass', layer: 'ground', tiles: [g[0]], variants: [g[1], g[2], g[3]] })

  // Tall grass: broad blades with a dark base, tiling both ways.
  const tall = grass(0, 0)
  for (let cy = 0; cy < 2; cy++)
    for (let cx = 0; cx < 2; cx++) {
      const x = cx * 8, y = cy * 8
      tall.art([
        '..d..d..',
        '.dLddLd.',
        'dLmLLmLd',
        'dLmmmmLd',
        'dmmddmmd',
        'DdmmmmdD',
        'DDdmmdDD',
        '.DDDDDD.',
      ], { d: '#388850', D: '#2c7048', L: '#90dc88', m: '#54b068' }, x, y)
    }
  s.terrains.push({ id: 'tallgrass', name: 'Tall grass', layer: 'ground', tiles: [s.add(tall, 'grass')] })

  const sand = [hex('#e8d8a0'), hex('#f4e8b8'), hex('#d4bc80'), hex('#b09860')]
  blob(s, 'path', 'Path', 'ground', 'floor', 1, 5, (t, x, y, d) => {
    if (d < 0) return
    t.set(x, y, d < 1 ? sand[3] : d < 2 ? sand[2] : noise(x, y, 9) > 0.94 ? sand[2] : noise(x, y, 31) > 0.93 ? sand[1] : sand[0])
  }, () => grass(0, 0))

  const water = [hex('#4888d8'), hex('#5ca0e8'), hex('#80c0f4'), hex('#c8ecfc'), hex('#38609c')]
  blob(s, 'water', 'Water', 'ground', 'water', 1, 6, (t, x, y, d, mask) => {
    if (d < 0) return
    let c: RGB = y % 8 === 3 && (x + (y >> 3) * 6) % 16 < 5 ? water[2] : y % 8 === 4 && (x + (y >> 3) * 6 + 15) % 16 < 5 ? water[0] : water[1]
    if (d < 5) c = mix(c, water[2], 0.5)
    if (d < 3) c = water[3]
    if (d < 2) c = hex('#e0cc98')
    if (d < 1) c = hex('#a08858')
    // The bank casts a shadow on the water below it.
    if (!(mask & N) && y >= 3 && y < 6 && d >= 2) c = water[4]
    t.set(x, y, c)
  }, () => grass(0, 0))

  const leaf = [hex('#205848'), hex('#2c7850'), hex('#409c58'), hex('#60b868'), hex('#88d078')]
  blob(s, 'forest', 'Trees', 'detail', 'wall', 0, 5, (t, x, y, d, mask) => {
    const south = !(mask & S)
    if (south && y > 11) {
      if (d >= 0 || (x > 2 && x < 13)) {
        if (Math.abs((x % 8) - 4) < 2 && y < 15) t.set(x, y, x % 8 < 4 ? '#a07048' : '#604030')
        else if (y > 12 && d > -2) t.set(x, y, '#5c9c50')
      }
      return
    }
    if (d < 0) return
    // Overlapping round clumps, four to a tile, lit from the top left.
    const px = (x + (y >> 3) * 4) % 8 - 3.5, py = (y % 8) - 3.5
    const l = -0.14 * px - 0.2 * py + (noise(x, y, 5) - 0.5) * 0.3 - (Math.hypot(px, py) > 4.2 ? 0.8 : 0)
    let c = l > 0.6 ? leaf[4] : l > 0.15 ? leaf[3] : l > -0.45 ? leaf[2] : leaf[1]
    if (d < 1) c = leaf[0]
    else if (d < 2.4 && !(mask & N) && y < 6) c = leaf[4]
    if (south && y > 8) c = mix(c, leaf[0], 0.45)
    t.set(x, y, c)
  })

  // Fence: posts with rails towards each neighbour.
  const post = { o: '#786048', a: '#f8f0dc', b: '#d8c8a8' }
  s.terrains.push({
    id: 'fence', name: 'Fence', layer: 'detail', tiles: BLOB_MASKS.map((m) => {
      const t = new Px(16, 16)
      if (m & N) t.rect(6, 0, 4, 6, post.o).rect(7, 0, 2, 6, post.a)
      if (m & S) t.rect(6, 10, 4, 6, post.o).rect(7, 10, 2, 6, post.a)
      for (const [bit, x] of [[W, 0], [E, 9]] as const)
        if (m & bit) t.rect(x, 4, 7, 4, post.o).rect(x, 5, 7, 2, post.a).rect(x, 9, 7, 4, post.o).rect(x, 10, 7, 2, post.b)
      t.box(5, 1, 6, 14, post.a, post.o).rect(8, 2, 2, 12, post.b).rect(4, 14, 8, 1, '#5c9c50')
      return s.add(t, 'wall')
    }),
  })

  const flower = (a: string, b: string) => {
    const t = new Px(16, 16)
    for (const [x, y] of [[2, 2], [9, 8]] as const) t.art(['.pp.pp', 'ppyypp', '.pyyp.', 'pp..pp', '..gg..', '.gg...'], { p: a, y: b, g: '#409050' }, x - 1, y)
    return s.add(t)
  }
  s.terrains.push({ id: 'redflower', name: 'Red flowers', layer: 'detail', tiles: [flower('#f07070', '#f8e070')] })
  s.terrains.push({ id: 'blueflower', name: 'Blue flowers', layer: 'detail', tiles: [flower('#88a0f8', '#fff8c0')] })

  // Ledges: a strip you can hop down.
  const ledge = (part: 'l' | 'm' | 'r') => {
    const t = grass(0, 0)
    for (let x = part === 'l' ? 2 : 0; x < (part === 'r' ? 14 : 16); x++) {
      const end = (part === 'l' && x < 4) || (part === 'r' && x > 11) ? 1 : 0
      t.set(x, 6 + end, G.light)
      for (let y = 7 + end; y < 13 - end; y++) t.set(x, y, y < 8 + end ? '#c8a868' : (x + y * 3) % 7 === 0 ? '#806040' : '#a88050')
      t.set(x, 13 - end, '#684830'); t.set(x, 14 - end, G.deep)
    }
    return s.add(t, 'ledge-down')
  }
  const [ll, lm, lr] = [ledge('l'), ledge('m'), ledge('r')]
  s.terrains.push({
    id: 'ledge', name: 'Ledge', layer: 'ground',
    tiles: BLOB_MASKS.map((m) => ((m & E) && (m & W) ? lm : m & E ? ll : m & W ? lr : lm)),
  })

  const home = (id: string, name: string, roof: string, wall: string) =>
    s.stamp(id, name, 'Buildings', roofed(5, 4, { roof, wall, door: 2, windows: [1, 3] }), { over: 1, door: [2, 3], interior: 'house' })
  home('redhouse', 'Red house', '#e07060', '#f4e8d0')
  home('bluehouse', 'Blue house', '#6890d8', '#f0ece4')
  home('greenhouse', 'Green house', '#68b078', '#f4ecd4')
  s.stamp('center', 'Healing centre', 'Buildings',
    roofed(5, 5, { roof: '#f07888', wall: '#fcf4f0', door: 2, windows: [0, 4], sign: HEART, signPal: { '#': '#f05068' }, doorColor: '#88c8e8' }), { over: 1, door: [2, 4], interior: 'center' })
  s.stamp('shop', 'Shop', 'Buildings',
    roofed(4, 4, { roof: '#5888e0', wall: '#f4f4fc', door: 1, windows: [2, 3], sign: BAG, signPal: { '#': '#3868c8', o: '#f8e070' }, doorColor: '#88c8e8' }), { over: 1, door: [1, 3], interior: 'shop' })
  s.stamp('lab', 'Laboratory', 'Buildings',
    roofed(7, 5, { roof: '#a898b8', wall: '#f0ecf4', door: 3, windows: [0, 1, 5, 6], doorColor: '#7888a8' }), { over: 1, door: [3, 4], interior: 'lab' })

  s.stamp('tree', 'Tree', 'Nature', tree(), { over: 1 })
  const rock = new Px(16, 16)
  for (let y = 2; y < 16; y++) for (let x = 0; x < 16; x++) {
    const u = (x - 7.5) / 7.5, v = (y - 9) / 6.6
    if (u * u + v * v > 1) continue
    const l = -0.5 * u - 0.7 * v
    rock.set(x, y, u * u + v * v > 0.8 ? '#584858' : l > 0.4 ? '#d0c4c0' : l > -0.05 ? '#a89ca0' : '#807480')
  }
  s.stamp('rock', 'Rock', 'Nature', rock)
  const bush = new Px(16, 16)
  for (let y = 3; y < 16; y++) for (let x = 0; x < 16; x++) {
    const u = (x - 7.5) / 7.8, v = (y - 9) / 6.4, r = u * u + v * v
    if (r > 1) continue
    const l = -0.5 * u - 0.7 * v + (noise(x, y, 5) - 0.5) * 0.5
    bush.set(x, y, r > 0.82 ? leaf[0] : l > 0.42 ? leaf[4] : l > 0.1 ? leaf[3] : l > -0.3 ? leaf[2] : leaf[1])
  }
  s.stamp('bush', 'Bush', 'Nature', bush)
  const sign = new Px(16, 16).rect(7, 9, 3, 6, '#604030').box(1, 1, 14, 10, '#d8a868', '#604030').rect(3, 3, 10, 1, '#805838').rect(3, 5, 8, 1, '#805838').rect(3, 7, 9, 1, '#805838').rect(4, 15, 8, 1, '#5c9c50')
  s.stamp('sign', 'Signpost', 'Outdoor', sign)
  const mail = new Px(16, 16).rect(7, 9, 2, 6, '#786878').box(2, 2, 12, 8, '#f07868', '#803840').rect(3, 3, 10, 2, '#f8a898').rect(4, 6, 6, 1, '#803840').rect(5, 15, 6, 1, '#5c9c50')
  s.stamp('mailbox', 'Mailbox', 'Outdoor', mail)
  const lamp = new Px(16, 32).rect(7, 10, 2, 19, '#485068').rect(5, 28, 6, 2, '#485068').box(3, 1, 10, 9, '#fff4b0', '#485068').rect(5, 3, 3, 4, '#ffffff').rect(2, 0, 12, 2, '#485068')
  s.stamp('lamp', 'Street lamp', 'Outdoor', lamp, { over: 1 })
  return { sheet: s.png(), json: s.json('outdoors', 'Outdoors') }
}

/* -------------------------------------------------------------- indoors */

export function indoors(): { sheet: Px; json: Tileset } {
  const s = new Sheet()
  const wood = (seed: number) => {
    const t = new Px(16, 16)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const row = y >> 2, cut = (row * 7 + seed * 5) % 16
      t.set(x, y, y % 4 === 3 ? '#c09058' : x === cut ? '#b08048' : noise(x >> 2, y, 3 + seed) > 0.8 ? '#e4bc80' : '#d8ac70')
    }
    return t
  }
  const w0 = s.add(wood(0))
  s.terrains.push({ id: 'wood', name: 'Wooden floor', layer: 'ground', tiles: [w0] })
  const tile = new Px(16, 16)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) tile.set(x, y, x % 8 === 7 || y % 8 === 7 ? '#c8ccd8' : ((x >> 3) + (y >> 3)) % 2 ? '#f0f0f8' : '#e4e8f0')
  s.terrains.push({ id: 'tile', name: 'Tiled floor', layer: 'ground', tiles: [s.add(tile)] })
  const dark = s.add(new Px(16, 16).rect(0, 0, 16, 16, '#181420'), 'wall')
  s.terrains.push({ id: 'void', name: 'Outside', layer: 'ground', tiles: [dark] })

  const wall = (top: boolean, base: string) => {
    const t = new Px(16, 16), b = hex(base)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.set(x, y, x % 8 === 0 ? mix(b, [120, 100, 120], 0.12) : b)
    if (top) t.rect(0, 0, 16, 3, mix(b, [80, 64, 88], 0.6)).rect(0, 3, 16, 2, mix(b, [255, 255, 255], 0.5))
    else t.rect(0, 11, 16, 5, '#a87850').rect(0, 11, 16, 1, '#c89868').rect(0, 15, 16, 1, '#604030')
    return s.add(t, 'wall')
  }
  // One brush gives the upper wall, then the skirting where the floor starts.
  const wallTerrain = (id: string, name: string, base: string) => {
    const a = wall(true, base), b = wall(false, base)
    s.terrains.push({ id, name, layer: 'ground', tiles: BLOB_MASKS.map((m) => (m & S ? a : b)) })
  }
  wallTerrain('wall', 'Cream wall', '#f4e4c0')
  wallTerrain('pinkwall', 'Pink wall', '#f8d4d8')
  wallTerrain('bluewall', 'Blue wall', '#cce0f4')
  blob(s, 'rug', 'Red rug', 'detail', 'floor', 1, 2, (t, x, y, d) => {
    if (d < 0) return
    t.set(x, y, d < 1 ? '#883040' : d < 2 ? '#f8d890' : d < 3 ? '#d05860' : (x + y) % 8 === 0 || (x - y + 16) % 8 === 0 ? '#d86068' : '#e07078')
  })
  blob(s, 'greenrug', 'Green rug', 'detail', 'floor', 1, 2, (t, x, y, d) => {
    if (d < 0) return
    t.set(x, y, d < 1 ? '#306048' : d < 2 ? '#f0f0c8' : (x + y) % 8 === 0 ? '#70b088' : '#80c098')
  })

  const F = 'Furniture'
  const o = '#583828'
  s.stamp('mat', 'Exit mat', 'Exits', new Px(16, 16).box(1, 3, 14, 11, '#e07868', '#783040').rect(3, 5, 10, 7, '#f0a088').art(['..##..', '..##..', '######', '.####.', '..##..'], { '#': '#a04048' }, 5, 6), { kind: 'floor' })
  s.stamp('stairs', 'Stairs', 'Exits', (() => { const t = new Px(16, 16).rect(0, 0, 16, 16, o); for (let i = 0; i < 4; i++) t.rect(1, 1 + i * 4, 14, 3, mix(hex('#f0d0a0'), [90, 60, 60], i * 0.17)); return t })(), { kind: 'floor' })
  s.stamp('table', 'Table', F, (() => {
    const t = new Px(32, 32).box(1, 4, 30, 20, '#c88850', o).rect(3, 6, 26, 14, '#e0a868').rect(4, 7, 24, 2, '#f0c890').rect(2, 20, 28, 3, '#a06838')
    return t.rect(3, 24, 4, 6, o).rect(25, 24, 4, 6, o).rect(4, 24, 2, 5, '#a06838').rect(26, 24, 2, 5, '#a06838')
  })())
  s.stamp('stool', 'Stool', F, new Px(16, 16).box(2, 5, 12, 9, '#e87878', '#783848').rect(4, 6, 8, 5, '#f8a0a0').rect(5, 7, 4, 1, '#ffd0d0'), { kind: 'floor' })
  s.stamp('bookshelf', 'Bookshelf', F, (() => {
    const t = new Px(32, 32).box(0, 0, 32, 32, '#a87048', o).rect(1, 1, 30, 3, '#d0a070')
    const cols = ['#e06860', '#6890d8', '#68b078', '#f0c860', '#a080c8', '#f0f0f0']
    for (let r = 0; r < 3; r++) {
      t.rect(2, 5 + r * 9, 28, 8, '#583828')
      for (let i = 0; i < 9; i++) { const h = 5 + Math.floor(noise(i, r, 2) * 3); t.rect(3 + i * 3, 13 + r * 9 - h, 2, h, cols[Math.floor(noise(i, r, 8) * 6)]) }
    }
    return t
  })())
  s.stamp('bed', 'Bed', F, new Px(16, 32).box(1, 1, 14, 30, '#f8f8ff', o).box(3, 3, 10, 7, '#ffffff', '#b8b8d0').rect(2, 12, 12, 17, '#6890d8').rect(2, 12, 12, 3, '#a8c4f0').rect(2, 26, 12, 3, '#4868a8').rect(2, 29, 12, 1, '#a06838'))
  s.stamp('tv', 'TV', F, new Px(16, 16).box(1, 1, 14, 11, '#686878', '#303040').rect(3, 3, 10, 7, '#78c8e0').rect(4, 4, 4, 2, '#d0f4ff').rect(3, 12, 10, 3, '#a06838').rect(3, 14, 10, 1, o))
  s.stamp('plant', 'Potted plant', F, (() => {
    const t = new Px(16, 32)
    for (let y = 2; y < 24; y++) for (let x = 0; x < 16; x++) { const u = (x - 7.5) / 7.5, v = (y - 12) / 11; if (u * u + v * v < 1) { const l = -u - v + noise(x, y, 6) * 1.6 - 0.8; t.set(x, y, u * u + v * v > 0.8 ? '#205848' : l > 0.5 ? '#88d078' : l > -0.2 ? '#50a860' : '#2c7850') } }
    return t.box(3, 21, 10, 10, '#d88060', '#703830').rect(4, 22, 8, 2, '#f0a080')
  })(), { over: 1 })
  s.stamp('window', 'Window', F, new Px(16, 16).box(1, 2, 14, 11, '#a8dcf0', '#886858').rect(7, 3, 2, 9, '#f8f0e0').rect(2, 3, 5, 3, '#d8f4ff').rect(9, 3, 5, 3, '#d8f4ff').rect(0, 12, 16, 2, '#f8f0e0'))
  s.stamp('painting', 'Painting', F, new Px(16, 16).box(1, 2, 14, 11, '#f8e0a0', '#a07038').rect(3, 4, 10, 4, '#90c8f0').rect(3, 8, 10, 3, '#78b868').rect(9, 5, 2, 2, '#fff8c0'))
  s.stamp('kitchen', 'Kitchen', F, (() => {
    const t = new Px(48, 32)
    t.box(0, 6, 48, 26, '#e8e4ec', '#605868').rect(1, 7, 46, 6, '#fcfcff').rect(1, 13, 46, 1, '#a8a0b0')
    for (let i = 0; i < 3; i++) t.box(3 + i * 15, 16, 12, 13, '#f8f4fc', '#b0a8b8').rect(12 + i * 15 - 4, 21, 2, 3, '#807888')
    t.box(4, 7, 13, 5, '#a0b8d0', '#707890').rect(9, 3, 2, 5, '#a8a8b8')
    return t.rect(33, 8, 5, 4, '#403848').rect(40, 8, 5, 4, '#403848').rect(34, 9, 3, 2, '#f08050')
  })())

  // Counters are painted like terrain and let you talk across them.
  const counter = (id: string, name: string, top: string, front: string) => blob(s, id, name, 'detail', 'counter', 0, 1, (t, x, y, d, mask) => {
    const south = !(mask & S)
    const e = mix(hex(front), [40, 24, 56], 0.6)
    if (d < 1 && !(south && y === 15)) return t.set(x, y, e)
    if (south && y > 8) return t.set(x, y, y === 9 || y === 15 ? e : y === 10 ? mix(hex(front), [255, 255, 255], 0.3) : hex(front))
    t.set(x, y, d < 2 ? mix(hex(top), [255, 255, 255], 0.6) : hex(top))
  })
  counter('counter', 'Counter', '#f8f0f4', '#f08898')
  counter('shopcounter', 'Shop counter', '#f0f4fc', '#6890d8')
  s.stamp('healer', 'Healing machine', 'Special', new Px(32, 32).box(1, 3, 30, 28, '#d8dce8', '#505870').rect(2, 4, 28, 3, '#f8fcff').box(5, 9, 22, 9, '#f8a8b0', '#a04858').art(HEART, { '#': '#ffffff' }, 12, 10).rect(4, 21, 24, 1, '#9098b0').rect(5, 24, 3, 3, '#f8d860').rect(10, 24, 3, 3, '#78d088').rect(15, 24, 11, 3, '#505870'))
  s.stamp('shelf', 'Shop shelf', 'Special', (() => {
    const t = new Px(32, 32).box(0, 2, 32, 30, '#e8ecf8', '#505870')
    for (let r = 0; r < 2; r++) { t.rect(2, 5 + r * 13, 28, 10, '#8898c0'); for (let i = 0; i < 6; i++) t.box(3 + i * 4 + (i >> 1), 8 + r * 13, 4, 6, ['#f07868', '#78c888', '#f0c860'][(i + r) % 3], '#505870') }
    return t
  })())
  s.stamp('computer', 'Computer', 'Special', new Px(16, 32).box(1, 3, 14, 13, '#c8ccd8', '#484c60').rect(3, 5, 10, 8, '#385878').rect(4, 6, 5, 1, '#90f0c0').rect(4, 8, 7, 1, '#90f0c0').box(0, 16, 16, 15, '#e0c090', '#705040').rect(2, 18, 12, 4, '#f4f4fc').rect(3, 19, 10, 1, '#a0a4b8'))
  s.stamp('labdesk', 'Lab desk', 'Special', new Px(48, 32).box(0, 5, 48, 26, '#d0d4e0', '#505468').rect(1, 6, 46, 10, '#f0f4fc').rect(1, 16, 46, 1, '#9094a8').box(5, 1, 10, 11, '#a8e0c8', '#407060').rect(7, 6, 6, 4, '#58b890').box(20, 8, 12, 6, '#ffffff', '#a0a4b8').rect(22, 10, 8, 1, '#8890a8').box(36, 0, 8, 13, '#f0b0b8', '#905060').rect(38, 6, 4, 5, '#e06878').box(4, 19, 18, 10, '#e4e8f0', '#9094a8').box(26, 19, 18, 10, '#e4e8f0', '#9094a8'))
  return { sheet: s.png(), json: s.json('indoors', 'Indoors') }
}
