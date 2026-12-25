/**
 * Reads maps, their tiles and what stands on them from a
 * pokeemerald-expansion source tree. How tiles are layered follows
 * DrawMetatile in its field_camera.c; which palettes and tiles belong to
 * which half of a tileset follows fieldmap.c.
 */
import { cell, emptyMap, type Block, type Dir, type Edge, type GameMap, type MapObject, type TileKind, type Tileset, type Trainer } from '../engine/project'
import { clean, Cpp, enumValues } from './cpp'
import { pixelsOf, readPal, writePng } from './png'
import type { PackFiles } from './pack'

export interface MapTools {
  cpp: Cpp
  have: Set<string>
  files: PackFiles
  bytes: (p: string) => Promise<Uint8Array | null>
  read: (p: string) => Promise<string>
  note: (kind: string, what: string) => void
  /** Turns the source's names into ours; '' when we don't have it. */
  species: (c: string) => string
  character: (c: string) => string
  item: (c: string) => string
  trainers: Record<string, Trainer>
  tick: (done: number) => Promise<void>
}
const toID = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const words = (s: string) => s.replace(/_Frlg$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/Pokemon/g, 'Pokémon').replace(/\bMt /, 'Mt. ')
export const mapId = (name: string) => `ex-${toID(name)}`

const EDGES: Record<string, Edge> = { up: 'north', down: 'south', left: 'west', right: 'east' }
const BACK: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' }
const GRASS = new Set(['TALL_GRASS', 'LONG_GRASS', 'ASHGRASS', 'CYCLING_ROAD_PULL_DOWN_GRASS']), CAVE = new Set(['CAVE', 'DEEP_SAND', 'INDOOR_ENCOUNTER', 'FOOTPRINTS'])
const WATER = /^(POND_WATER|INTERIOR_DEEP_WATER|DEEP_WATER|WATERFALL|SOOTOPOLIS_DEEP_WATER|OCEAN_WATER|NO_SURFACING|SEAWEED|SEAWEED_NO_SURFACING|(EAST|WEST|NORTH|SOUTH)WARD_CURRENT|FAST_WATER|CYCLING_ROAD_WATER)$/
const kindOf = (b: string): TileKind =>
  GRASS.has(b) ? 'grass' : CAVE.has(b) ? 'cave' : b === 'WATERFALL' ? 'waterfall' : WATER.test(b) ? 'water' : b === 'COUNTER' ? 'counter' : /^JUMP_SOUTH/.test(b) ? 'ledge-down' : b === 'JUMP_WEST' ? 'ledge-left' : b === 'JUMP_EAST' ? 'ledge-right' : /^JUMP_/.test(b) ? 'wall' : 'floor'
/** For exits you walk off: the way you press. */
function exitOf(b: string): Dir | null {
  const m = /^(?:(NORTH|SOUTH|EAST|WEST)_ARROW_WARP|WATER_(SOUTH)_ARROW_WARP|DEEP_(SOUTH)_WARP|(?:UP|DOWN)_(LEFT|RIGHT)_STAIR_WARP)$/.exec(b)
  return m ? ({ NORTH: 'up', SOUTH: 'down', EAST: 'right', WEST: 'left', LEFT: 'left', RIGHT: 'right' } as const)[(m[1] ?? m[2] ?? m[3] ?? m[4]) as 'NORTH'] : null
}
const opens = (b: string) => /(DOOR|LADDER|ESCALATOR|HOLE|WARP)$/.test(b) && !/SECRET_BASE|CLOSED/.test(b)

/* ------------------------------------------------------------ pictures */

interface Half { tiles: Uint8Array; meta: Uint16Array; attr: Uint32Array; pals: number[][][] }
/** Colour 1 is the black that shows behind everything; colours 2+ are 13 palettes of 15. */
const COLUMNS = 16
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
const u16 = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return Uint16Array.from({ length: b.length >> 1 }, (_, i) => v.getUint16(i * 2, true)) }

/* --------------------------------------------------------------- words */

/** Everything spoken and scripted, by label. */
class Scripts {
  private at = new Map<string, [string[], number]>()
  constructor(readonly t: MapTools, readonly flags: Set<string>, readonly shared?: Scripts) {}
  private find(label: string): [string[], number] | undefined { return this.at.get(label) ?? this.shared?.find(label) }
  lines(label: string): string { const a = this.find(label); return a ? a[0].slice(a[1], a[1] + 12).join('\n') : '' }
  add(text: string) {
    const lines = text.split('\n').map((l) => l.replace(/^\s+/, '').replace(/\s+@.*$/, '').trimEnd())
    lines.forEach((l, i) => { const m = /^(\w+)::?$/.exec(l); if (m && !this.at.has(m[1])) this.at.set(m[1], [lines, i + 1]) })
  }
  text(label: string, sign = false): string {
    const a = this.find(label)
    if (!a) return ''
    let s = ''
    for (let i = a[1]; i < a[0].length; i++) {
      const m = /^\.string\s+"(.*)"$/.exec(a[0][i])
      if (m) { s += m[1]; if (/\$$/.test(m[1])) break } else if (s || !/^(\.|$|#)/.test(a[0][i])) break
    }
    // Words filled in by code we don't run would leave holes.
    if (/\{STR_VAR|\{B_/.test(s)) return ''
    return s.replace(/\$$/, '').replace(/\{PLAYER\}/g, '{player}').replace(/\{RIVAL\}/g, 'your rival').replace(/\{POKEBLOCK\}/g, 'Pokéblock').replace(/\{(LEFT|RIGHT|UP|DOWN)_ARROW\}/g, (_, d) => ({ LEFT: '←', RIGHT: '→', UP: '↑', DOWN: '↓' })[d as 'UP'])
      .replace(/\{[A-Z][^}]*\}/g, '').replace(/\\"/g, '"').replace(/\\p/g, '\n').replace(/\\[nl]/g, sign ? '\n' : ' ').replace(/ +/g, ' ').trim()
  }
  /**
   * What happens the first time you talk to someone. Story checks are
   * answered as they stand at the start of the game.
   */
  play(label: string): { blocks: Block[]; fight?: { id: string; before: string; defeat: string } } {
    const out: { fight?: { id: string; before: string; defeat: string } } = {}
    let budget = 400
    const walk = (label: string, depth: number): Block[] => {
      const a = this.find(label), list: Block[] = []
      if (!a || depth > 8) return list
      const say = (l: string, sign = false) => { const text = this.text(l, sign); if (text) list.push({ t: 'say', text }) }
      for (let i = a[1]; i < a[0].length && budget-- > 0; i++) {
        const m = /^(\w+)\s*(.*)$/.exec(a[0][i])
        if (!m || a[0][i].startsWith('.') || /^\w+::?$/.test(a[0][i])) continue
        const [, op] = m, args = m[2].split(',').map((x) => x.trim())
        if (op === 'end' || op === 'return' || op === 'step_end' || /^(multichoice|dynmultichoice|switch|yesnobox|special_dynamic|warp\w*)/.test(op)) return list
        if (op === 'goto') return [...list, ...walk(args[0], depth + 1)]
        if (op === 'call') {
          if (/PkmnCenterNurse$/.test(args[0])) list.push({ t: 'ask', text: 'Welcome! Shall I heal your Pokémon?', yes: [{ t: 'heal' }, { t: 'say', text: 'Your Pokémon are fighting fit. We hope to see you again!' }], no: [{ t: 'say', text: 'We hope to see you again!' }] })
          else list.push(...walk(args[0], depth + 1))
        } else if (op === 'msgbox' || op === 'message') {
          if (args[1] !== 'MSGBOX_YESNO') { say(args[0], args[1] === 'MSGBOX_SIGN'); continue }
          const text = this.text(args[0]), next = /^goto_if_eq\s+VAR_RESULT\s*,\s*(\w+)\s*,\s*(\w+)/.exec(a[0].slice(i + 1).find((l) => l && !/^(#|@)/.test(l)) ?? '')
          if (!text) return list
          const rest: [string[], number] = [a[0], i + 1 + (next ? a[0].slice(i + 1).findIndex((l) => l.startsWith('goto_if_eq')) + 1 : 0)], key = `${label}~${i}`
          this.at.set(key, rest)
          const on = walk(key, depth + 1), jump = next ? walk(next[2], depth + 1) : on, yes = next && /^(YES|TRUE|1)$/.test(next[1])
          return [...list, { t: 'ask', text, yes: yes ? jump : on, no: yes ? on : jump }]
        } else if (op === 'pokemart') {
          const shop = this.find(args[0]), items: string[] = []
          for (let j = shop?.[1] ?? 0; shop && j < shop[0].length; j++) { const it = /^\.2byte\s+(ITEM_\w+)/.exec(shop[0][j]); if (it) { if (it[1] !== 'ITEM_NONE') items.push(this.t.item(it[1])) } else if (shop[0][j] && !shop[0][j].startsWith('.align')) break }
          if (items.length) list.push({ t: 'shop', items })
        } else if (op.startsWith('trainerbattle')) {
          const id = args.find((x) => /^TRAINER_/.test(x)), texts = args.filter((x) => this.text(x)), quiet = op === 'trainerbattle_no_intro'
          if (id && !out.fight) { out.fight = { id, before: quiet ? '' : this.text(texts[0] ?? ''), defeat: this.text(texts[quiet ? 0 : 1] ?? '') }; list.length = 0 } else if (out.fight) return list
        } else if (/^(goto|call)_if_/.test(op) && this.holds(op.replace(/^(goto|call)_if_/, ''), args)) {
          const then = walk(args[args.length - 1], depth + 1)
          if (op.startsWith('goto')) return [...list, ...then]
          list.push(...then)
        }
      }
      return list
    }
    const blocks = walk(label, 0)
    return { blocks: blocks.length > 40 ? blocks.slice(0, 40) : blocks, ...out }
  }
  private holds(how: string, a: string[]): boolean {
    if (how === 'set') return this.flags.has(a[0])
    if (how === 'unset') return !this.flags.has(a[0])
    if (how === 'not_defeated') return true
    // Only story numbers, which begin at 0. The rest are worked out by code.
    if (!/^VAR_[A-Z]/.test(a[0]) || /^VAR_(RESULT|FACING|LAST_TALKED|TEMP)/.test(a[0])) return false
    const n = /^(TRUE|FALSE)$/.test(a[1]) ? Number(a[1] === 'TRUE') : Number(a[1])
    return Number.isFinite(n) && ({ eq: n === 0, ne: n !== 0, lt: 0 < n, le: 0 <= n, gt: 0 > n, ge: 0 >= n } as Record<string, boolean>)[how] === true
  }
}

/* ---------------------------------------------------------------- maps */

export async function readMaps(t: MapTools): Promise<{ maps: Record<string, GameMap>; tilesets: Record<string, Tileset> }> {
  const maps: Record<string, GameMap> = {}, tilesets: Record<string, Tileset> = {}
  const { read, bytes, note } = t
  const json = async (p: string) => { try { return JSON.parse(await read(p)) } catch { return null } }
  const layouts = new Map<string, any>(((await json('data/layouts/layouts.json'))?.layouts ?? []).filter((l: any) => l?.id).map((l: any) => [l.id, l]))
  if (!layouts.size) return { maps, tilesets }

  /* Tile pictures */
  const symbols = new Map<string, string[]>()
  for (const f of ['src/data/tilesets/graphics.h', 'src/data/tilesets/metatiles.h', 'src/graphics.c']) for (const m of clean(await read(f)).matchAll(/\b(g\w+)(?:\s*\[[^\]]*\])+\s*=\s*([^;]*);/g)) symbols.set(m[1], [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]).filter((x) => x.includes('/')))
  const headers = new Map([...clean(await read('src/data/tilesets/headers.h')).matchAll(/struct Tileset (\w+)\s*=\s*\{([^}]*)\}/g)].map((m) => [m[1], new Map([...m[2].matchAll(/\.(\w+)\s*=\s*(\w+)/g)].map((x) => [x[1], x[2]]))]))
  const behaviours = new Map<number, string>()
  for (const [k, v] of enumValues(t.cpp, t.cpp.run(await read('include/constants/metatile_behaviors.h')))) if (k.startsWith('MB_') && !behaviours.has(v)) behaviours.set(v, k.slice(3))
  const halves = new Map<string, Half | null>()
  const half = async (name: string, wide: boolean): Promise<Half | null> => {
    if (halves.has(name)) return halves.get(name)!
    const h = headers.get(name), file = (k: string) => symbols.get(h?.get(k) ?? '')?.[0] ?? ''
    const [pic, meta, attr] = [await bytes(file('tiles').replace(/\.4bpp.*$/, '.png')), await bytes(file('metatiles')), await bytes(file('metatileAttributes'))]
    const px = pic && pixelsOf(pic)
    let out: Half | null = null
    if (px && meta && attr) {
      const tiles = new Uint8Array(px.px.length), n = (px.w * px.h) / 64, across = px.w / 8, a = u16(attr)
      for (let i = 0; i < n; i++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) tiles[i * 64 + y * 8 + x] = px.px[(Math.floor(i / across) * 8 + y) * px.w + (i % across) * 8 + x]
      const pals: number[][][] = []
      for (const p of symbols.get(h?.get('palettes') ?? '') ?? []) pals.push(readPal(await read(p.replace(/\.gbapal.*$/, '.pal'))))
      // FireRed keeps 4 bytes per tile, Emerald 2; both end up as [behaviour, layering].
      out = { tiles, meta: u16(meta), pals, attr: wide ? Uint32Array.from({ length: a.length >> 1 }, (_, i) => (a[i * 2] & 0x1ff) | (((a[i * 2 + 1] >> 13) & 3) << 16)) : Uint32Array.from(a, (v) => (v & 0xff) | ((v >> 12) << 16)) }
    } else note('Tiles that couldn’t be read', name.replace('gTileset_', ''))
    halves.set(name, out)
    return out
  }

  interface Look { slot: number; ground: number; over: number; kind: TileKind; does: string }
  interface Pair { ids: string[]; look: (n: number) => Look | null }
  const sheets = new Map<string, { sheet: Sheet; name: string; looks: Map<number, Look>; votes: Map<number, number>; kinds: Map<number, TileKind> }>()
  const pairs = new Map<string, Pair | null>()
  const pair = async (l: any): Promise<Pair | null> => {
    const key = `${l.primary_tileset}+${l.secondary_tileset}`
    if (pairs.has(key)) return pairs.get(key)!
    const wide = l.layout_version === 'frlg', N = wide ? 640 : 512, P = wide ? 7 : 6
    const a = await half(l.primary_tileset, wide), b = await half(l.secondary_tileset, wide)
    if (!a || !b) { pairs.set(key, null); return null }
    const colours: number[][] = [[0, 0, 0], [0, 0, 0]]
    for (let p = 0; p < 13; p++) for (let c = 1; c < 16; c++) colours.push((p < P ? a : b).pals[p]?.[c] ?? [0, 0, 0])
    const short = (s: string) => s.replace('gTileset_', ''), one = `ex-${toID(short(l.primary_tileset))}`, two = `${one}-${toID(short(l.secondary_tileset))}`
    const sheetOf = (id: string, name: string) => { if (!sheets.has(id)) sheets.set(id, { sheet: new Sheet(colours), name, looks: new Map(), votes: new Map(), kinds: new Map() }); return sheets.get(id)! }
    const main = sheetOf(one, words(short(l.primary_tileset))), extra = sheetOf(two, words(short(l.secondary_tileset)))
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
      const does = behaviours.get(h.attr[i] & 0xffff) ?? ''
      const look: Look = { slot, ground: s.sheet.add(ground), over: s.sheet.share(over), kind: kindOf(does), does }
      s.looks.set(n, look)
      s.kinds.set(look.ground, look.kind)
      return look
    }
    // The whole set, in its own order, so it's useful for making new maps too.
    for (let n = 0; n < Math.min(N, a.meta.length >> 3); n++) if (!a.meta.subarray(n * 8, n * 8 + 8).some((v) => (v & 0x3ff) >= N || v >> 12 >= P)) make(n)
    for (let n = 0; n < b.meta.length >> 3; n++) make(N + n)
    const out = { ids: [one, two], look: make }
    pairs.set(key, out)
    return out
  }

  /* What's known at the start of the story */
  const hidden = new Set([...(await read('data/scripts/new_game.inc')).matchAll(/^\s*setflag\s+(\w+)/gm)].map((m) => m[1]))
  const shared = new Scripts(t, hidden)
  for (const f of [...t.have].filter((f) => /^data\/(text|scripts)\/[^/]*\.inc$/.test(f) || f === 'data/event_scripts.s').sort()) shared.add(await read(f))

  const wild = new Map<string, any>()
  const group = (await json('src/data/wild_encounters.json'))?.wild_encounter_groups?.find((g: any) => g.for_maps)
  const field = (type: string) => group?.fields?.find((f: any) => f.type === type)
  for (const e of group?.encounters ?? []) if (e.map && !wild.has(e.map)) wild.set(e.map, e)

  /* First pass: the ground */
  const names = [...new Set([...t.have].map((f) => /^data\/maps\/([^/]+)\/map\.json$/.exec(f)?.[1]).filter((x): x is string => !!x))].sort()
  const raw = new Map<string, { j: any; name: string; id: string; p: Pair; grid: Uint16Array; w: number; h: number }>()
  let n = 0
  for (const name of names) {
    if (++n % 20 === 0) await t.tick((n / names.length) * 0.5)
    const j = await json(`data/maps/${name}/map.json`), l = layouts.get(j?.layout)
    // Rooms for playing over a cable, which games here don't do.
    if (!j || !l || /^(UnionRoom|TradeCenter|RecordCorner|BattleColosseum)/.test(name)) continue
    const p = await pair(l), b = await bytes(l.blockdata_filepath), w = Number(l.width), h = Number(l.height)
    if (!p || !b || b.length < w * h * 2) { note('Maps that couldn’t be read', words(name)); continue }
    raw.set(j.id, { j, name, id: mapId(name), p, grid: u16(b), w, h })
  }
  // A tile is solid if most maps say so; the exceptions are marked on the map itself.
  for (const { grid, p } of raw.values()) for (const v of grid) {
    const k = p.look(v & 0x3ff)
    if (k?.kind === 'floor') { const s = sheets.get(p.ids[k.slot])!; s.votes.set(k.ground, (s.votes.get(k.ground) ?? 0) + (v & 0xc00 ? 1 : -1)) }
  }
  for (const s of sheets.values()) for (const [i, v] of s.votes) if (v > 0) s.kinds.set(i, 'wall')

  /* Second pass: everything else */
  n = 0
  for (const { j, name, id, p, grid, w, h } of raw.values()) {
    if (++n % 20 === 0) await t.tick(0.5 + (n / raw.size) * 0.4)
    const indoor = j.map_type === 'MAP_TYPE_INDOOR' || j.map_type === 'MAP_TYPE_SECRET_BASE'
    const m: GameMap = { ...emptyMap(id, words(name), w, h, p.ids[0]), tilesets: p.ids, indoor, backdrop: indoor ? 'indoor' : j.map_type === 'MAP_TYPE_UNDERGROUND' ? 'cave' : 'field', objects: [], connections: {} }
    const does = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? '' : (p.look(grid[y * w + x] & 0x3ff)?.does ?? ''))
    for (let i = 0; i < w * h; i++) {
      const k = p.look(grid[i] & 0x3ff)
      m.layers.ground[i] = k ? cell(k.slot, k.ground) : 0
      m.layers.detail[i] = 0
      m.layers.over[i] = k && k.over >= 0 ? cell(k.slot, k.over) : 0
      const solid = (grid[i] & 0xc00) !== 0, usual = k ? sheets.get(p.ids[k.slot])!.kinds.get(k.ground)! : 'wall'
      // Ledges, water and counters are solid in their own way.
      m.solid[i] = usual === 'floor' || usual === 'grass' || usual === 'cave' ? (solid ? 1 : 0) : usual === 'wall' && !solid ? 2 : 0
    }
    const edge = await bytes(layouts.get(j.layout).border_filepath), be = edge && edge.length > 1 ? p.look(u16(edge)[0] & 0x3ff) : null
    m.border = be ? cell(be.slot, be.ground) : 0

    const s = new Scripts(t, hidden, shared)
    s.add(await read(`data/maps/${name}/scripts.inc`))
    const put = (o: Omit<MapObject, 'id' | 'showIf'> & Record<string, unknown>, k: number) => m.objects.push({ id: `${o.kind}${k + 1}`, showIf: null, ...o } as MapObject)
    ;(j.warp_events || []).forEach((e: any, k: number) => {
      const b = does(e.x, e.y), exit = exitOf(b)
      if (!exit && !opens(b)) return // only somewhere to arrive
      const to = raw.get(e.dest_map), at = to?.j.warp_events?.[Number(e.dest_warp_id)]
      let go: { map: string; x: number; y: number; dir: Dir } | null = null
      if (to && at) { const there = exitOf(to.p.look(to.grid[at.y * to.w + at.x] & 0x3ff)?.does ?? ''); go = { map: to.id, x: at.x, y: at.y, dir: there ? BACK[there] : 'down' } }
      if (!go && /UNION_ROOM|TRADE_CENTER|RECORD_CORNER|COLOSSEUM/.test(e.dest_map)) return
      put({ kind: 'door', name: exit ? 'Exit' : 'Door', x: e.x, y: e.y, to: go, ...(exit ? { exit } : {}) }, k)
    })
    const item = (c: string) => (/^ITEM_/.test(c ?? '') && c !== 'ITEM_NONE' ? t.item(c) : '')
    ;(j.object_events || []).forEach((o: any, k: number) => {
      if (o.type === 'clone' || !o.graphics_id || hidden.has(o.flag)) return
      if (/ITEM_BALL/.test(o.graphics_id)) { const it = item(o.trainer_sight_or_berry_tree_id) || item(/^\s*finditem\s+(\w+)/m.exec(s.lines(o.script))?.[1] ?? ''); if (it) put({ kind: 'item', name: 'Item', x: o.x, y: o.y, item: it, qty: 1 }, k); return }
      const sprite = t.character(o.graphics_id)
      const block = /CUTTABLE_TREE/.test(o.graphics_id) ? 'cut' : /BREAKABLE_ROCK/.test(o.graphics_id) ? 'rocksmash' : /PUSHABLE_BOULDER/.test(o.graphics_id) ? 'strength' : null
      if (block && sprite) { put({ kind: 'character', name: { cut: 'Small tree', rocksmash: 'Cracked rock', strength: 'Boulder' }[block], x: o.x, y: o.y, sprite, dir: 'down', movement: 'still', script: [], trainer: null, obstacle: block }, k); return }
      if (!sprite) { note('Things on maps without a matching character', words(o.graphics_id.replace(/OBJ_EVENT_GFX_/, '').toLowerCase())); return }
      const r = s.play(o.script), mv = String(o.movement_type ?? '')
      const dir = (/FACE_(UP|DOWN|LEFT|RIGHT)|WALK_(?:SEQUENCE_)?(UP|DOWN|LEFT|RIGHT)/.exec(mv)?.slice(1).find(Boolean) ?? 'DOWN').toLowerCase() as Dir
      const fight = r.fight && t.trainers[`ex-${toID(r.fight.id.replace('TRAINER_', ''))}`]
      if (fight && r.fight) {
        if (r.fight.before) fight.before = r.fight.before
        if (r.fight.defeat) fight.defeat = r.fight.defeat
        const after = r.blocks.find((b) => b.t === 'say')
        if (after?.t === 'say') fight.after = after.text
      }
      put({ kind: 'character', name: fight ? fight.name : words(String(o.script ?? '').replace(/^.*EventScript_/, '')).replace(/^0x0$/, '') || 'Person', x: o.x, y: o.y, sprite, dir,
        movement: /WANDER|WALK_/.test(mv) ? 'wander' : /LOOK_AROUND|ROTATE|FACE_\w+_AND_/.test(mv) ? 'look' : 'still', script: fight ? [] : r.blocks,
        trainer: fight ? { id: fight.id, sight: o.trainer_type === 'TRAINER_TYPE_NONE' ? 0 : Math.max(0, Math.min(9, Number(o.trainer_sight_or_berry_tree_id) || 0)) } : null }, k)
    })
    ;(j.bg_events || []).forEach((e: any, k: number) => {
      if (e.type === 'hidden_item') { const it = item(e.item); if (it) put({ kind: 'item', name: 'Hidden item', x: e.x, y: e.y, item: it, qty: Number(e.quantity) || 1, hidden: true }, 500 + k); return }
      if (e.type !== 'sign') return
      const { blocks } = s.play(e.script)
      if (blocks.length) put({ kind: 'sign', name: 'Sign', x: e.x, y: e.y, script: blocks }, k)
    })
    for (let i = 0; i < w * h; i++) if (does(i % w, Math.floor(i / w)) === 'PC') put({ kind: 'sign', name: 'Storage computer', x: i % w, y: Math.floor(i / w), script: [{ t: 'say', text: '{player} switched on the computer.' }, { t: 'storage' }] }, 700 + i)
    for (const c of j.connections || []) { const to = raw.get(c.map), side = EDGES[c.direction]; if (to && side && !m.connections[side]) m.connections[side] = { map: to.id, offset: Number(c.offset) } }

    const all = wild.get(j.id)
    /** One row per Pokémon, however many slots it fills. */
    const table = (type: string, only?: number[]) => {
      const rates: number[] = field(type)?.encounter_rates ?? []
      const by = new Map<string, { species: string; min: number; max: number; weight: number }>()
      ;(all?.[type]?.mons ?? []).forEach((x: any, k: number) => {
        const sp = only && !only.includes(k) ? '' : t.species(x.species)
        if (!sp) return
        const e = by.get(sp)
        if (e) { e.min = Math.min(e.min, x.min_level); e.max = Math.max(e.max, x.max_level); e.weight += rates[k] ?? 1 } else by.set(sp, { species: sp, min: x.min_level, max: x.max_level, weight: rates[k] ?? 1 })
      })
      // wild_encounter.c: rate × 16 out of 2880 per step.
      return { rate: Math.max(1, Math.round(((all?.[type]?.encounter_rate ?? 0) * 1600) / 2880)), list: [...by.values()] }
    }
    if (all?.land_mons) m.encounters = table('land_mons')
    if (all?.water_mons) m.water = table('water_mons')
    const rods = field('fishing_mons')?.groups
    if (all?.fishing_mons && rods) m.fishing = (['old_rod', 'good_rod', 'super_rod'] as const).flatMap((r, i) => table('fishing_mons', rods[r] ?? []).list.map((e) => ({ ...e, rod: (i + 1) as 1 | 2 | 3 })))
    maps[id] = m
  }

  for (const [id, s] of sheets) {
    if (!s.sheet.pics.length) continue
    const image = `expansion/tilesets/${id.slice(3)}.png`
    t.files.set(image, s.sheet.png())
    tilesets[id] = { id, name: s.name, image, columns: COLUMNS, count: s.sheet.pics.length, kinds: Object.fromEntries([...s.kinds].filter(([, k]) => k !== 'floor')), terrains: [], stamps: [] }
  }
  // A few maps have nothing in one of their two halves.
  for (const m of Object.values(maps)) if (m.tilesets.some((x) => !tilesets[x])) { note('Maps that couldn’t be read', m.name); delete maps[m.id] }
  return { maps, tilesets }
}
