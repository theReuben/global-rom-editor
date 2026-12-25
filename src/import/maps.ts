/**
 * Reads maps, their tiles and what stands on them from a
 * pokeemerald-expansion source tree. How tiles are layered follows
 * DrawMetatile in its field_camera.c; which palettes and tiles belong to
 * which half of a tileset follows fieldmap.c.
 */
import { people, STAND_INS, type Lady } from './extras'
import { sentence } from './frontier'
import { layGround } from './ground'
import { ORIGIN } from './frontier'
import { once } from './gifts'
import { Story, tidy, unstick, type StoryPlace } from './story'
import { gatesOf, groundRoutine, puzzlesOf, type Puzzles } from './puzzles'
import { cell, emptyMap, joins, joinUp, walkBlocks, type Badge, type Block, type CharacterObject, type Condition, type Project, type Dir, type Edge, type GameMap, type MapForm, type MapObject, type Tileset, type SharedEvent, type Trainer, type Weather } from '../engine/project'
import { clean, Cpp, enumValues } from './cpp'
import { pixelsOf, readPal } from './png'
import { sourceMoves } from './tile-anims'
import { BACK, exitOf, opens, TileSheets, type Half, type Pair } from './tiles'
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
  move: (c: string) => string
  spelled?: (label: string, what?: 'item') => string
  tutor?: (n: number) => string
  /** The picture of a tree with these berries on it. */
  tree: (berry: string) => string
  item: (c: string) => string
  trainers: Record<string, Trainer>
  /** The background for battles on a map that asks for a special one. */
  scene?(c: string): string | undefined
  /** The library's id for a song, or ''. */
  song(symbol: string): string
  tick: (done: number) => Promise<void>
  /** Hands over the tiles that furniture is made of. */
  furnish?(a: Half, b: Half): void
  /** Badges on their own, by number. */
  badge?(n: number, kanto: boolean): Promise<string>
}

/** The original story: what people do on each map as the player gets on with it. */
export interface StoryPack {
  objects: Record<string, MapObject[]>
  events: Record<string, SharedEvent>
  switches: Record<string, string>
  variables: Record<string, string>
  /** Story switches that are on in a new game. */
  on: string[]
  badges: Badge[]
  start?: Partial<Project['start']>
  dexAfter?: string
  runAfter?: string
}
const toID = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const words = (s: string) => s.replace(/_Frlg$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/Pokemon/g, 'Pokémon').replace(/\bMt /, 'Mt. ')
export const mapId = (name: string) => `ex-${toID(name)}`

const EDGES: Record<string, Edge> = { up: 'north', down: 'south', left: 'west', right: 'east' }
const u16 = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return Uint16Array.from({ length: b.length >> 1 }, (_, i) => v.getUint16(i * 2, true)) }

/* --------------------------------------------------------------- words */

/** Everything spoken and scripted, by label. */
class Scripts {
  private at = new Map<string, [string[], number]>()
  private equals = new Map<string, number>()
  /** A number the script gives a name itself. */
  equ(name: string): number | undefined { return this.equals.get(name) ?? this.shared?.equ(name) }
  constructor(readonly t: MapTools, readonly flags: Set<string>, readonly shared?: Scripts) {}
  find(label: string): [string[], number] | undefined { return this.at.get(label) ?? this.shared?.find(label) }
  lines(label: string): string { const a = this.find(label); return a ? a[0].slice(a[1], a[1] + 12).join('\n') : '' }
  add(text: string) {
    const lines = text.split('\n').map((l) => l.replace(/^\s+/, '').replace(/\s+@.*$/, '').trimEnd())
    lines.forEach((l) => { const m = /^\.(?:equ|set)\s+(\w+),\s*(\d+)$/.exec(l); if (m && !this.equals.has(m[1])) this.equals.set(m[1], Number(m[2])) })
    lines.forEach((l, i) => { const m = /^(\w+)::?$/.exec(l); if (m && !this.at.has(m[1])) this.at.set(m[1], [lines, i + 1]) })
  }
  /** The first words here that fit. */
  said(what: RegExp): string { const [l] = this.at.values().next().value ?? [[]]; return what.exec(l.map((x) => /^\.string\s+"(.*)"$/.exec(x)?.[1] ?? '').join('').replace(/\\[nlp]/g, ' ').replace(/\{[^}]*\}/g, ''))?.[1] ?? '' }
  has(line: string): boolean { return [...this.at.values()].some(([l]) => l.includes(line)) }
  text(label: string, sign = false, fill?: (slot: string) => string): string {
    const a = this.find(label)
    if (!a) return ''
    let s = ''
    for (let i = a[1]; i < a[0].length; i++) {
      const m = /^\.(?:string|braille)\s+"(.*)"$/.exec(a[0][i])
      if (m) { s += m[1]; if (/\$$/.test(m[1])) break } else if (s || !/^(\.|$|#|brailleformat)/.test(a[0][i])) break
    }
    if (fill) s = s.replace(/\{(STR_VAR_\d)\}/g, (_, k) => fill(k) || '…').replace(/\{RIVAL\}/g, '{text:ex-rival}').replace(/\{B_\w+\}/g, '…')
    // Words filled in by code we don't run would leave holes.
    if (/\{STR_VAR|\{B_/.test(s)) return ''
    return s.replace(/\$$/, '').replace(/\{PLAYER\}/g, '{player}').replace(/\{RIVAL\}/g, 'your rival').replace(/\{POKEBLOCK\}/g, 'Pokéblock').replace(/\{(LEFT|RIGHT|UP|DOWN)_ARROW\}/g, (_, d) => ({ LEFT: '←', RIGHT: '→', UP: '↑', DOWN: '↓' })[d as 'UP'])
      .replace(/\{[A-Z][^}]*\}/g, '').replace(/\\"/g, '"').replace(/\\p/g, '\n').replace(/\\[nl]/g, sign ? '\n' : ' ').replace(/ +/g, ' ').trim()
  }
  /**
   * What happens the first time you talk to someone. Story checks are
   * answered as they stand at the start of the game.
   */
  play(label: string, also: string[] = []): { blocks: Block[]; fight?: { id: string; before: string; defeat: string }; set: string[] } {
    const out: { fight?: { id: string; before: string; defeat: string }; set: string[] } = { set: [] }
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
        } else if (op === 'giveitem') {
          if (/^ITEM_[A-Z]/.test(args[0]) && args[0] !== 'ITEM_NONE') list.push({ t: 'giveItem', item: this.t.item(args[0]), qty: Number(args[1]) || 1 })
        } else if (op === 'special' && args[0] === 'HealPlayerParty') list.push({ t: 'heal' })
        else if (op === 'setflag') out.set.push(args[0])
        else if (op === 'pokemart') {
          const shop = this.find(args[0]), items: string[] = []
          for (let j = shop?.[1] ?? 0; shop && j < shop[0].length; j++) { const it = /^\.2byte\s+(ITEM_\w+)/.exec(shop[0][j]); if (it) { if (it[1] !== 'ITEM_NONE') items.push(this.t.item(it[1])) } else if (shop[0][j] && !shop[0][j].startsWith('.align')) break }
          if (items.length) list.push({ t: 'shop', items })
        } else if (op.startsWith('trainerbattle')) {
          const id = args.find((x) => /^TRAINER_/.test(x)), texts = args.filter((x) => this.text(x)), quiet = op === 'trainerbattle_no_intro'
          if (id && !out.fight) { out.fight = { id, before: quiet ? '' : this.text(texts[0] ?? ''), defeat: this.text(texts[quiet ? 0 : 1] ?? '') }; list.length = 0 } else if (out.fight) return list
        } else if (/^(goto|call)_if_/.test(op) && this.holds(op.replace(/^(goto|call)_if_/, ''), args, also)) {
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
  private holds(how: string, a: string[], also: string[]): boolean {
    const on = this.flags.has(a[0]) || also.includes(a[0])
    if (how === 'set') return on
    if (how === 'unset') return !on
    if (how === 'not_defeated') return true
    // Only story numbers, which begin at 0. The rest are worked out by code.
    if (!/^VAR_[A-Z]/.test(a[0]) || /^VAR_(RESULT|FACING|LAST_TALKED|TEMP)/.test(a[0])) return false
    const n = /^(TRUE|FALSE)$/.test(a[1]) ? Number(a[1] === 'TRUE') : Number(a[1])
    return Number.isFinite(n) && ({ eq: n === 0, ne: n !== 0, lt: 0 < n, le: 0 <= n, gt: 0 > n, ge: 0 >= n } as Record<string, boolean>)[how] === true
  }
}

/* ---------------------------------------------------------------- maps */

const SKIES: Record<string, Weather> = { RAIN: 'rain', RAIN_THUNDERSTORM: 'storm', DOWNPOUR: 'storm', SNOW: 'snow', SANDSTORM: 'sandstorm', FOG_HORIZONTAL: 'fog', FOG_DIAGONAL: 'fog', FOG: 'fog', VOLCANIC_ASH: 'ash', SHADE: 'shade', DROUGHT: 'sun', ROUTE119_CYCLE: 'rain', UNDERWATER_BUBBLES: 'bubbles', UNDERWATER: 'bubbles' }
/** `weather` is the source's own name for it, with or without WEATHER_ in front. */
export const skyOf = (weather: string, dark: boolean): Partial<GameMap> => { const w = SKIES[weather.replace(/^WEATHER_/, '')]; return { ...(w ? { weather: w } : {}), ...(dark ? { dark } : {}) } }

export async function readMaps(t: MapTools): Promise<{ maps: Record<string, GameMap>; tilesets: Record<string, Tileset>; switches: Record<string, string>; story: StoryPack }> {
  const story: StoryPack = { objects: {}, events: {}, switches: {}, variables: {}, on: [], badges: [] }
  const switches: Record<string, string> = {}
  const maps: Record<string, GameMap> = {}, tilesets: Record<string, Tileset> = {}
  const { read, bytes, note } = t
  const json = async (p: string) => { try { return JSON.parse(await read(p)) } catch { return null } }
  const layouts = new Map<string, any>(((await json('data/layouts/layouts.json'))?.layouts ?? []).filter((l: any) => l?.id).map((l: any) => [l.id, l]))
  const ups = new Map<string, { map: string; at?: { x: number; y: number } }[]>()
  if (!layouts.size) return { maps, tilesets, switches, story }

  /* Tile pictures */
  const symbols = new Map<string, string[]>()
  for (const f of ['src/data/tilesets/graphics.h', 'src/data/tilesets/metatiles.h', 'src/graphics.c']) for (const m of clean(await read(f)).matchAll(/\b(g\w+)(?:\s*\[[^\]]*\])+\s*=\s*([^;]*);/g)) symbols.set(m[1], [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]).filter((x) => x.includes('/')))
  const headers = new Map([...clean(await read('src/data/tilesets/headers.h')).matchAll(/struct Tileset (\w+)\s*=\s*\{([^}]*)\}/g)].map((m) => [m[1], new Map([...m[2].matchAll(/\.(\w+)\s*=\s*(\w+)/g)].map((x) => [x[1], x[2]]))]))
  const behaviours = new Map<number, string>()
  for (const [k, v] of enumValues(t.cpp, t.cpp.run(await read('include/constants/metatile_behaviors.h')))) if (k.startsWith('MB_') && !behaviours.has(v)) behaviours.set(v, k.slice(3))
  const halves = new Map<string, Half | null>()
  const tilesOf = (pic: Uint8Array): Uint8Array | null => {
    const px = pixelsOf(pic)
    if (!px) return null
    const tiles = new Uint8Array(px.px.length), n = (px.w * px.h) / 64, across = px.w / 8
    for (let i = 0; i < n; i++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) tiles[i * 64 + y * 8 + x] = px.px[(Math.floor(i / across) * 8 + y) * px.w + (i % across) * 8 + x]
    return tiles
  }
  const moves = await sourceMoves(clean(await read('src/tileset_anims.c')), async (path) => { const b = await bytes(path); return b && tilesOf(b) })
  const half = async (name: string, wide: boolean): Promise<Half | null> => {
    if (halves.has(name)) return halves.get(name)!
    const h = headers.get(name), file = (k: string) => symbols.get(h?.get(k) ?? '')?.[0] ?? ''
    const [pic, meta, attr] = [await bytes(file('tiles').replace(/\.4bpp.*$/, '.png')), await bytes(file('metatiles')), await bytes(file('metatileAttributes'))]
    const init = h?.get('callback')
    let out: Half | null = null
    const tiles = pic && tilesOf(pic)
    if (tiles && meta && attr) {
      const a = u16(attr)
      const pals: number[][][] = []
      for (const p of symbols.get(h?.get('palettes') ?? '') ?? []) pals.push(readPal(await read(p.replace(/\.gbapal.*$/, '.pal'))))
      // FireRed keeps 4 bytes per tile, Emerald 2; both end up as [behaviour, layering].
      out = { tiles, meta: u16(meta), pals, attr: wide ? Uint32Array.from({ length: a.length >> 1 }, (_, i) => (a[i * 2] & 0x1ff) | (((a[i * 2 + 1] >> 13) & 3) << 16)) : Uint32Array.from(a, (v) => (v & 0xff) | ((v >> 12) << 16)), moves: init && init !== 'NULL' ? await moves(init, wide ? 640 : 512) : [] }
    } else note('Tiles that couldn’t be read', name.replace('gTileset_', ''))
    halves.set(name, out)
    return out
  }

  if (t.furnish) { const [a, b] = [await half('gTileset_SecretBase', false), await half('gTileset_SecretBaseRedCave', false)]; if (a && b) t.furnish(a, b) }
  const sheets = new TileSheets(behaviours)
  const pairs = new Map<string, Pair | null>()
  const pair = async (l: any): Promise<Pair | null> => {
    const key = `${l.primary_tileset}+${l.secondary_tileset}`
    if (!pairs.has(key)) {
      const wide = l.layout_version === 'frlg', a = await half(l.primary_tileset, wide), b = await half(l.secondary_tileset, wide), short = (s: string) => s.replace('gTileset_', '')
      const one = `ex-${toID(short(l.primary_tileset))}`
      pairs.set(key, a && b ? sheets.pair(a, b, [one, `${one}-${toID(short(l.secondary_tileset))}`], [words(short(l.primary_tileset)), words(short(l.secondary_tileset))], wide) : null)
    }
    return pairs.get(key)!
  }

  /* What's known at the start of the story */
  const hidden = new Set([...(await read('data/scripts/new_game.inc')).matchAll(/^\s*setflag\s+(\w+)/gm)].map((m) => m[1]))
  const trees = new Map([...(await read('data/scripts/new_game.inc')).matchAll(/^\s*setberrytree\s+(\w+)\s*,\s*(?:BERRY_ID_|ITEM_TO_BERRY\(ITEM_)(\w+?)(?:_BERRY\))?\s*,/gm)].map((m) => [m[1], m[2]]))
  // Some scenes borrow lines from another place, so everyone's are kept to hand.
  const everywhere = new Scripts(t, hidden), shared = new Scripts(t, hidden, everywhere)
  for (const f of [...t.have].filter((f) => /^data\/maps\/[^/]+\/scripts\.inc$/.test(f)).sort()) everywhere.add(await read(f))
  for (const f of [...t.have].filter((f) => /^data\/(text|scripts)\/[^/]*\.inc$/.test(f) || f === 'data/event_scripts.s').sort()) shared.add(await read(f))

  const wild = new Map<string, any>()
  const group = (await json('src/data/wild_encounters.json'))?.wild_encounter_groups?.find((g: any) => g.for_maps)
  const field = (type: string) => group?.fields?.find((f: any) => f.type === type)
  for (const e of group?.encounters ?? []) if (e.map && !wild.has(e.map)) wild.set(e.map, e)

  /* First pass: the ground */
  // Floors of the Pyramid are put together from pieces that aren't places of their own.
  const parts = new Map([...layouts.values()].flatMap((l) => { const n = /^LAYOUT_BATTLE_PYRAMID_SQUARE(\d+)$/.exec(l.id)?.[1]; return n ? [[`BattlePyramidSquare${n}`, { id: `MAP_BATTLE_PYRAMID_SQUARE${n}`, layout: l.id, map_type: 'MAP_TYPE_INDOOR' }] as [string, any]] : [] }))
  const names = [...new Set([...parts.keys(), ...t.have].map((f) => (parts.has(f) ? f : /^data\/maps\/([^/]+)\/map\.json$/.exec(f)?.[1])).filter((x): x is string => !!x))].sort()
  const raw = new Map<string, Raw>()
  let n = 0
  for (const name of names) {
    if (++n % 20 === 0) await t.tick((n / names.length) * 0.5)
    const j = parts.get(name) ?? (await json(`data/maps/${name}/map.json`)), l = layouts.get(j?.layout)
    // Rooms for playing over a cable, which games here don't do.
    if (!j || !l || /^(UnionRoom|TradeCenter|RecordCorner|BattleColosseum)/.test(name)) continue
    const p = await pair(l), b = await bytes(l.blockdata_filepath), w = Number(l.width), h = Number(l.height)
    if (!p || !b || b.length < w * h * 2) { note('Maps that couldn’t be read', words(name)); continue }
    // Some places change their whole ground as the story goes on.
    const forms: Raw['forms'] = []
    for (const key of new Set([...(await read(`data/maps/${name}/scripts.inc`)).matchAll(/^\s*setmaplayoutindex\s+(\w+)/gm)].map((x) => x[1]))) {
      const o = layouts.get(key), q = key !== j.layout && o ? await pair(o) : null, g = q && (await bytes(o.blockdata_filepath))
      if (key === j.layout) continue
      if (q !== p || !g || Number(o.width) !== w || Number(o.height) !== h) { note('Other looks of maps that couldn’t be read', words(name)); continue }
      forms.push({ key, id: key.replace(/^LAYOUT_/, '').toLowerCase().replace(/_/g, '-'), name: words(key.replace(/^LAYOUT_/, '')), grid: u16(g) })
    }
    raw.set(j.id, { j, name, id: mapId(name), p, grid: u16(b), w, h, forms })
  }
  for (const { grid, p, forms } of raw.values()) for (const g of [grid, ...forms.map((f) => f.grid)]) for (const v of g) sheets.vote(p, v & 0x3ff, (v & 0xc00) !== 0)
  sheets.settle()

  /* Second pass: everything else */
  const gates = await read('src/rotating_gate.c')
  const told = await storyteller({ t, story, shared, raw, sheets, hidden })
  n = 0
  for (const { j, name, id, p, grid, w, h, forms } of raw.values()) {
    if (++n % 20 === 0) await t.tick(0.5 + (n / raw.size) * 0.4)
    const indoor = j.map_type === 'MAP_TYPE_INDOOR' || j.map_type === 'MAP_TYPE_SECRET_BASE'
    const m: GameMap = { ...emptyMap(id, words(name), w, h, p.ids[0]), tilesets: p.ids, indoor, backdrop: indoor ? 'indoor' : j.map_type === 'MAP_TYPE_UNDERGROUND' ? 'cave' : 'field', music: t.song(j.music ?? ''), ...skyOf(j.weather ?? '', !!j.requires_flash), objects: [], connections: {} }
    const scene = t.scene?.(j.battle_scene)
    if (scene) m.scene = scene
    const does = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? '' : (p.look(grid[y * w + x] & 0x3ff)?.does ?? ''))
    layGround(m, p, grid, sheets)
    if (forms.length) m.forms = formsOf(m, p, forms, sheets)
    const edge = await bytes(layouts.get(j.layout).border_filepath), be = edge && edge.length > 1 ? p.look(u16(edge)[0] & 0x3ff) : null
    m.border = be ? cell(be.slot, be.ground) : 0

    const s = new Scripts(t, hidden, shared)
    s.add(await read(`data/maps/${name}/scripts.inc`))
    const put = (o: Omit<MapObject, 'id' | 'showIf'> & Record<string, unknown>, k: number) => { if (o.x >= 0 && o.y >= 0 && o.x < m.w && o.y < m.h) m.objects.push({ id: `${o.kind}${k + 1}`, showIf: null, ...o } as MapObject) }
    const opening = new Map<string, string[]>()
    const openers = (lines: string[], seen: Set<string>) => {
      for (const l of lines) {
        const m = /^\s*setmetatile\s+(\d+)\s*,\s*(\d+)\s*,\s*(\w+)/.exec(l), to = /^\s*(?:call|goto)(?:_if\w*)?\s.*?(\w+)\s*$/.exec(l)?.[1]
        if (m) opening.set(`${m[1]},${m[2]}`, [...(opening.get(`${m[1]},${m[2]}`) ?? []), m[3]])
        // Rooms alike share the script that opens them.
        if (to && !to.startsWith(name) && !seen.has(to) && seen.size < 40) { const f = s.find(to); if (f) { seen.add(to); const rest = f[0].slice(f[1]), end = rest.findIndex((x) => /^\s*(end|return)\s*$/.test(x)); openers(rest.slice(0, end < 0 ? 60 : end), seen) } }
      }
    }
    openers((await read(`data/maps/${name}/scripts.inc`)).split('\n'), new Set())
    ;(j.warp_events || []).forEach((e: any, k: number) => {
      const usual = does(e.x, e.y), later = opens(usual) || exitOf(usual) ? undefined : forms.find((f) => { const d = e.x >= 0 && e.y >= 0 && e.x < w && e.y < h ? (p.look(f.grid[e.y * w + e.x] & 0x3ff)?.does ?? '') : ''; return opens(d) || exitOf(d) })
      // A scene may open the way in; until then it's a wall.
      const opened = later || opens(usual) || exitOf(usual) ? '' : (opening.get(`${e.x},${e.y}`) ?? []).map((c) => p.look((told.number(c) ?? -1) & 0x3ff)?.does ?? '').find((d) => opens(d) || exitOf(d))
      const b = later ? p.look(later.grid[e.y * w + e.x] & 0x3ff)!.does : opened || usual, exit = exitOf(b)
      if (!exit && !opens(b)) return // only somewhere to arrive
      const to = raw.get(e.dest_map), at = to?.j.warp_events?.[Number(e.dest_warp_id)]
      let go: { map: string; x: number; y: number; dir: Dir } | null = null
      if (to && at) { const there = exitOf(to.p.look(to.grid[at.y * to.w + at.x] & 0x3ff)?.does ?? ''); go = { map: to.id, x: at.x, y: at.y, dir: there ? BACK[there] : 'down' } }
      if (!go && /UNION_ROOM|TRADE_CENTER|RECORD_CORNER|COLOSSEUM/.test(e.dest_map)) return
      put({ kind: 'door', name: exit ? 'Exit' : 'Door', x: e.x, y: e.y, to: go, ...(opened ? { shut: true } : {}), ...(later ? { showIf: { kind: 'form', id: later.id } } : {}), ...(exit ? { exit } : {}), ...(b === 'MOSSDEEP_GYM_WARP' && to?.id === id ? { keep: true } : {}) }, k)
    })
    const item = (c: string) => (/^ITEM_/.test(c ?? '') && c !== 'ITEM_NONE' ? t.item(c) : '')
    ;(j.object_events || []).forEach((o: any, k: number) => {
      if (o.type === 'clone' || !o.graphics_id || hidden.has(o.flag)) return
      if (/ITEM_BALL/.test(o.graphics_id)) { const it = item(o.trainer_sight_or_berry_tree_id) || item(/^\s*finditem\s+(\w+)/m.exec(s.lines(o.script))?.[1] ?? ''); if (it) put({ kind: 'item', name: 'Item', x: o.x, y: o.y, item: it, qty: 1 }, k); return }
      // Nobody to see, but something still happens when you press the button here.
      if (/_INVISIBLE$/.test(o.movement_type ?? '')) { const r = s.play(o.script); if (r.blocks.length && !r.fight) put({ kind: 'sign', name: 'Hidden event', x: o.x, y: o.y, script: r.blocks }, k); return }
      if (/_BERRY_TREE$/.test(o.graphics_id)) {
        const berry = trees.get(o.trainer_sight_or_berry_tree_id), sprite = berry && t.tree(berry), it = berry && item(`ITEM_${berry}_BERRY`)
        put({ kind: 'character', name: 'Berry patch', x: o.x, y: o.y, sprite: sprite || [...trees.values()].map(t.tree).find(Boolean) || '', dir: 'down', movement: 'still', trainer: null, script: [], patch: { item: sprite && it ? it : '' } }, k)
        return
      }
      if (/_VAR_/.test(o.graphics_id)) o = { ...o, graphics_id: STAND_INS.find(([k]) => k.test(o.script ?? ''))?.[1] ?? o.graphics_id }
      const sprite = t.character(o.graphics_id)
      const block = /CUTTABLE_TREE/.test(o.graphics_id) ? 'cut' : /BREAKABLE_ROCK/.test(o.graphics_id) ? 'rocksmash' : /PUSHABLE_BOULDER/.test(o.graphics_id) ? 'strength' : null
      if (block && sprite) { put({ kind: 'character', name: { cut: 'Small tree', rocksmash: 'Cracked rock', strength: 'Boulder' }[block], x: o.x, y: o.y, sprite, dir: 'down', movement: 'still', script: [], trainer: null, obstacle: block }, k); return }
      if (!sprite) { note('Things on maps without a matching character', words(o.graphics_id.replace(/OBJ_EVENT_GFX_/, '').toLowerCase())); return }
      const help = helper(o.script, t), r = help ? { blocks: help, set: [], fight: undefined } : s.play(o.script), mv = String(o.movement_type ?? '')
      const dir = (/FACE_(UP|DOWN|LEFT|RIGHT)|WALK_(?:SEQUENCE_)?(UP|DOWN|LEFT|RIGHT)/.exec(mv)?.slice(1).find(Boolean) ?? 'DOWN').toLowerCase() as Dir
      const fight = r.fight && t.trainers[`ex-${toID(r.fight.id.replace('TRAINER_', ''))}`]
      if (fight && r.fight) {
        if (r.fight.before) fight.before = r.fight.before
        if (r.fight.defeat) fight.defeat = r.fight.defeat
        const after = r.blocks.find((b) => b.t === 'say')
        if (after?.t === 'say') fight.after = after.text
      }
      put({ kind: 'character', name: fight ? fight.name : words(String(o.script ?? '').replace(/^.*EventScript_/, '')).replace(/^0x0$/, '') || 'Person', x: o.x, y: o.y, sprite, dir,
        movement: /WANDER|WALK_/.test(mv) ? 'wander' : /LOOK_AROUND|ROTATE|FACE_\w+_AND_/.test(mv) ? 'look' : 'still', script: fight ? [] : once(r.blocks, () => s.play(o.script, r.set).blocks, `${id}-gift${k + 1}`, words(String(o.script ?? '').replace(/^.*EventScript_/, '')) || 'someone', switches),
        trainer: fight ? { id: fight.id, sight: o.trainer_type === 'TRAINER_TYPE_NONE' ? 0 : Math.max(0, Math.min(9, Number(o.trainer_sight_or_berry_tree_id) || 0)) } : null }, k)
      const placed = m.objects[m.objects.length - 1]
      if (placed?.id === `character${k + 1}`) ORIGIN.set(placed, String(o.script ?? ''))
    })
    ;(j.bg_events || []).forEach((e: any, k: number) => {
      if (e.type === 'hidden_item') { const it = item(e.item); if (it) put({ kind: 'item', name: 'Hidden item', x: e.x, y: e.y, item: it, qty: Number(e.quantity) || 1, hidden: true }, 500 + k); return }
      if (e.type !== 'sign') return
      const { blocks } = s.play(e.script)
      if (blocks.length) put({ kind: 'sign', name: 'Sign', x: e.x, y: e.y, script: blocks }, k)
    })
    for (let i = 0; i < w * h; i++) if (does(i % w, Math.floor(i / w)) === 'SECRET_BASE_PC') put({ kind: 'sign', name: 'Decorating computer', x: i % w, y: Math.floor(i / w), script: [{ t: 'decorate' }] }, 700 + i)
    for (let i = 0; i < w * h; i++) if (does(i % w, Math.floor(i / w)) === 'TELEVISION') put({ kind: 'sign', name: 'Television', x: i % w, y: Math.floor(i / w), script: [{ t: 'tv' }] }, 900 + i)
    for (let i = 0; i < w * h; i++) if (does(i % w, Math.floor(i / w)) === 'PC') put({ kind: 'sign', name: 'Storage computer', x: i % w, y: Math.floor(i / w), script: [{ t: 'say', text: '{player} switched on the computer.' }, { t: 'storage' }] }, 700 + i)
    for (const c of j.connections || []) { const to = raw.get(c.map), side = EDGES[c.direction]; if (to && side) m.connections = joinUp([...joins(m), { edge: side, map: to.id, offset: Number(c.offset) }]); if (to && c.direction === 'dive') m.dive = { map: to.id }; if (to && c.direction === 'emerge') m.surface = { map: to.id } }
    for (const [, how, where, x, y] of (await read(`data/maps/${name}/scripts.inc`)).matchAll(/^\s*set(dive|hole)warp\s+(\w+)(?:\s*,\s*(\d+)\s*,\s*(\d+))?/gm)) {
      const to = raw.get(where), under = j.map_type === 'MAP_TYPE_UNDERWATER', k = how === 'hole' ? 'hole' : under ? 'surface' : 'dive'
      if (to && k === 'surface') ups.set(m.id, [...(ups.get(m.id) ?? []), { map: to.id, ...(x ? { at: { x: Number(x), y: Number(y) } } : {}) }])
      if (to) m[k] ??= { map: to.id, ...(x ? { at: { x: Number(x), y: Number(y) } } : {}) }
    }
    const said = await read(`data/maps/${name}/scripts.inc`), falls = raw.get(/^\s*warphole\s+(MAP_\w+)/m.exec(said)?.[1] ?? '')
    if (/STEP_CB_(SOOTOPOLIS_ICE|ICEFALL_CAVE)/.test(said)) { if (falls) m.hole ??= { map: falls.id }; if (/VAR_ICE_STEP_COUNT\s*,\s*[2-9]/.test(said)) m.cracks = 'ex-ice-step-count' }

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
    if (all?.water_mons) { if (j.map_type === 'MAP_TYPE_UNDERWATER') m.encounters = table('water_mons'); else m.water = table('water_mons') }
    const rods = field('fishing_mons')?.groups
    if (all?.fishing_mons && rods) m.fishing = (['old_rod', 'good_rod', 'super_rod'] as const).flatMap((r, i) => table('fishing_mons', rods[r] ?? []).list.map((e) => ({ ...e, rod: (i + 1) as 1 | 2 | 3 })))
    maps[id] = m
    m.objects.push(...gatesOf(gates, name))
    told.map(raw.get(j.id)!, m, s)
  }
  await told.finish()
  unstick(story.events)

  Object.assign(tilesets, sheets.finish(t.files, (id) => `expansion/tilesets/${id.slice(3)}.png`))
  // A few maps have nothing in one of their two halves.
  for (const m of Object.values(maps)) if (m.tilesets.some((x) => !tilesets[x])) { note('Maps that couldn’t be read', m.name); delete maps[m.id] }
  for (const k of Object.keys(story.objects)) if (!maps[k]) delete story.objects[k]
  waysUp(maps, ups)
  return { maps, tilesets, switches, story }
}

/* --------------------------------------------------------------- story */

/** Whoever looks after Pokémon does it with the engine's own nursery. */
/** A map's other looks, kept as what differs from its usual one. */
export function formsOf(m: GameMap, p: Pair, forms: Raw['forms'], sheets: TileSheets): MapForm[] {
  const { w, h } = m
  return forms.map((f) => {
    const o = emptyMap(m.id, '', w, h, p.ids[0]), cells: MapForm['cells'] = []
    layGround(o, p, f.grid, sheets)
    const of = (q: GameMap, i: number) => [q.layers.ground[i], q.layers.detail[i], q.layers.over[i], q.solid[i]] as const
    for (let i = 0; i < w * h; i++) if (of(o, i).join() !== of(m, i).join()) cells.push([i % w, Math.floor(i / w), ...of(o, i)])
    return { id: f.id, name: f.name, cells }
  })
}

/** People whose job is a screen of its own in the original, by the name of their script. */
function helper(label: string, t: MapTools): Block[] | null {
  const offer = (text: string, ...yes: Block[]): Block[] => [{ t: 'ask', text, yes, no: [{ t: 'say', text: 'Come back any time!' }] }]
  if (/EventScript_Day_?[Cc]are(Man|Woman|Lady)$/.test(label)) return [{ t: 'nursery' }]
  if (/_MoveRelearner$/.test(label)) return offer('I can help Pokémon remember moves they have forgotten, for one Heart Scale. Shall I?', { t: 'moves', how: 'remember', cost: t.item('ITEM_HEART_SCALE') })
  if (/_MoveDeleter$/.test(label)) return offer('I can make a Pokémon forget a move. Shall I?', { t: 'moves', how: 'forget' })
  if (/_NameRater$/.test(label)) return offer('I know all about names. Would you like to change a nickname?', { t: 'moves', how: 'rename' })
  if (/BerryBlender_EventScript_Blender\d/.test(label)) return offer('Shall we blend a berry? Pokémon that like what we make do better in contests.', { t: 'blend' })
  const hung: Block[] = [{ t: 'var', id: 'ex-museum-paintings', op: 'add', value: 1 }, { t: 'if', cond: { kind: 'var', id: 'ex-museum-paintings', op: '<=', value: 5 }, then: [{ t: 'say', text: 'What a champion! We had a portrait painted, and it hangs in the Lilycove Museum now.' }], else: [] }]
  if (/_ContestReceptionist$/.test(label)) return [{ t: 'choose', text: 'Welcome to the Pokémon contests! Which rank would you like to enter?', options: [...['Normal', 'Super', 'Hyper', 'Master'].map((n, k) => ({ label: n, then: [{ t: 'contest', kind: '', rank: (k + 1) as 1, then: [{ t: 'say', text: 'Congratulations! What a wonderful show.' }, ...(k === 3 ? hung : [])], else: [{ t: 'say', text: 'We hope to see you again!' }] } as Block] })), { label: 'Not now', then: [] }] }]
  return null
}
/** What the lady in the Pokémon Center asks for, and asks. */
function ladyOf(src: string, item: (c: string) => string): Lady | null {
  const lists = new Map([...src.matchAll(/\b(s\w+)\[\w*\]\s*=\s*\{([^{}]*)\}/g)].map((m) => [m[1], m[2].split(',').map((x) => x.trim()).filter(Boolean)]))
  const favors = [...src.matchAll(/\.request\s*=\s*COMPOUND_STRING\("([^"]*)"\)\s*,\s*\.acceptedItems\s*=\s*(\w+)\s*,\s*\.prize\s*=\s*(\w+)/g)].map((m) => ({ word: m[1], likes: (lists.get(m[2]) ?? []).filter((x) => x !== 'ITEM_NONE').map(item).filter(Boolean), prize: item(m[3]) })).filter((f) => f.likes.length && f.prize)
  const plain = (w: string) => sentence(w).replace(/\.$/, '')
  const quizzes = [...src.matchAll(/\.question\s*=\s*(\w+)\s*,\s*\.answer\s*=\s*(\w+)\s*,\s*\.prize\s*=\s*(\w+)/g)].flatMap((m) => {
    const words = lists.get(m[1]) ?? [], end = words.indexOf('EC_WORD_QUES'), prize = item(m[3]), options = words.slice(end + 1).filter((w) => w !== 'EC_EMPTY_WORD').map(plain)
    return end > 0 && prize && options.includes(plain(m[2])) ? [{ ask: sentence(words.slice(0, end + 1).join(' ')), options, answer: plain(m[2]), prize }] : []
  })
  return favors.length && quizzes.length ? { favors, quizzes } : null
}
/** Rooms anyone can call their own: one at a time, as in the original. */
function baseDoor(n: number, to: { map: string; x: number; y: number; dir: Dir }, back: number): Block[] {
  const go: Block[] = [{ t: 'var', id: 'ex-way-out', op: 'set', value: back }, { t: 'warp', ...to }]
  return [{ t: 'if', cond: { kind: 'var', id: 'ex-secret-base', op: '=', value: n }, then: go, else: [{ t: 'ask', text: 'There is room for a secret base here. Make this your base?', yes: [{ t: 'var', id: 'ex-secret-base', op: 'set', value: n }, { t: 'say', text: 'This is your secret base now! Use the computer inside to decorate it.' }, ...go], no: [] }] }]
}

export type Raw = { j: any; name: string; id: string; p: Pair; grid: Uint16Array; w: number; h: number; forms: { key: string; id: string; name: string; grid: Uint16Array }[] }
/** Reads the story of each map with the same eyes as the maps themselves; see story.ts for the scripts. */
/** Where a story's scripts are read from: source files, or a ROM. */
export interface Lines { equ?(name: string): number | undefined; find(label: string): [string[], number] | undefined; text(label: string, sign?: boolean, fill?: (slot: string) => string): string; has(line: string): boolean; said(what: RegExp): string }
/** What a ROM knows by itself that source files would say in words. */
export interface Given {
  values: Map<string, number>
  menus: Map<string, string[]>
  trades: Map<string, { want: string; species: string; nickname: string; words: [string, string] }>
  /** The choice of a first Pokémon, with what each is called. */
  firsts: { species: string; name: string }[]
  foe: { species: string; level: number } | null
  boy: string; girl: string
  rivals: [string, string]
  trainer(c: string): string
  /** A readable name for a script. */
  label(l: string, map: string): string
  /** What an item, Pokémon or move is called, for a command that writes it into a sentence. */
  called(op: string, n: string): string
  helper(label: string): Block[] | null
  /** Maps whose events the original runs from its own code. */
  skip(map: string): boolean
  safari: { balls: number; steps: number }
  puzzles: Puzzles
  clearing?: { map: string; steps: Record<string, [string, number]> }
  trips: Record<string, [string, string, string][]>
  start: { map: string; x: number; y: number } | null
  rests: Map<string, [map: string, x: string, y: string]>
  lady: Lady | null
  /** What each badge is called, where a menu lists them. */
  medals: string[]
  /** Where the ferry calls. */
  ferry: [map: string, x: string, y: string][]
}
export async function storyteller({ t, story, shared, raw, sheets, hidden, given }: { t: MapTools; story: StoryPack; shared: Lines; raw: Map<string, Raw>; sheets: TileSheets; hidden: Set<string>; given?: Given }) {
  const { read, note } = t
  /* Constants */
  const cpp = new Cpp(), values = new Map<string, number>()
  cpp.macros = new Map(t.cpp.macros)
  for (const f of ['global', 'flags', 'vars', 'event_objects', 'metatile_labels', 'battle', 'party_menu', 'pokemon', 'field_weather', 'weather', 'trainers', 'script_menu', 'event_object_movement', 'daycare', 'battle_frontier', 'field_specials', 'seagallop', 'pokemon_size_record', 'easy_chat', 'tv']) enumValues(cpp, cpp.run(await read(`include/constants/${f}.h`)), values)
  for (const [k, v] of [['TRUE', 1], ['FALSE', 0], ['YES', 1], ['NO', 0], ['MALE', 0], ['FEMALE', 1]] as const) if (!values.has(k)) values.set(k, v)
  for (const [k, v] of given?.values ?? []) values.set(k, v)
  const number = (x: string): number | null => (/^-?(\d+|0x[0-9a-f]+)$/i.test(x) ? Number(x) : values.has(x) ? values.get(x)! : cpp.macros.has(x) ? cpp.number([x]) : null)
  const rests = given?.rests ?? new Map<string, [string, string, string]>()
  if (!given) try { for (const h of JSON.parse((await read('src/data/heal_locations.json')) || '{}').heal_locations ?? []) rests.set(String(h.id), [String(h.map), String(h.x), String(h.y)]) } catch { note('Files that couldn’t be read', 'heal_locations.json') }
  const ferry = given?.ferry ?? [...clean(await read('src/seagallop.c')).matchAll(/\[SEAGALLOP_\w+\]\s*=\s*\{\s*MAP_GROUP\((MAP_\w+)\)[^}]*?,\s*(\w+)\s*,\s*(\w+)\s*\}/g)].map((m): [string, string, string] => [m[1], m[2], m[3]])
  /* Menus */
  const safaris = new Map([...(await read('src/data/safaris.h')).matchAll(/\[(SAFARI_EVENT_\w+)\]\s*=\s*\{([\s\S]*?)\n {4}\}/g)].flatMap(([, k, b]) => {
    const n = (f: string) => Number(new RegExp(`\\.${f}\\s*=\\s*(\\d+)`).exec(b)?.[1] ?? 0), map = /MAP_NUM\((\w+)\)/.exec(b)?.[1]
    return map ? [[k, { balls: n('startingBalls'), steps: n('startingSteps'), map, warp: String(n('warpId')) }] as const] : []
  }))
  const menus = new Map<string, string[]>(given?.menus), src = clean(await read('src/data/script_menu.h')), strings = new Map([...clean(await read('src/strings.c')).matchAll(/\b(gText_\w+)\[\]\s*=\s*_\("([^"]*)"\)/g)].map((m) => [m[1], m[2]]))
  const lists = new Map([...src.matchAll(/MenuAction (\w+)\[\]\s*=\s*\{([\s\S]*?)\};/g)].map((m) => [m[1], [...m[2].matchAll(/\{\s*(?:COMPOUND_STRING\("([^"]*)"\)|(\w+))/g)].map((x) => (x[1] ?? strings.get(x[2]) ?? '').replace(/\{[^}]*\}/g, '').replace(/\\./g, ' ').trim() || '…')]))
  for (const m of src.matchAll(/\[(MULTI_\w+)\]\s*=\s*MULTICHOICE\((\w+)\)/g)) if (lists.has(m[2])) menus.set(m[1], lists.get(m[2])!)
  const scrolls = /sScrollableMultichoiceOptions\[\]\[\w+\]\s*=\s*\{([\s\S]*?)\n\};/.exec(clean(await read('src/field_specials.c')))?.[1] ?? ''
  for (const m of scrolls.matchAll(/\[(SCROLL_MULTI_\w+)\]\s*=\s*\{([\s\S]*?)\n\s*\}/g)) { const n = number(m[1]), l = [...m[2].matchAll(/COMPOUND_STRING\("([^"]*)"\)|\b(gText_\w+)/g)].map((x) => (x[1] ?? strings.get(x[2]) ?? '').replace(/\{[^}]*\}/g, '').trim() || '…'); if (n && l.length) menus.set(`scroll-${n}`, l) }
  const pretty = (c: string) => c.replace('SPECIES_', '').split('_').map((x) => x[0] + x.slice(1).toLowerCase()).join(' ')
  const trades = given?.trades ?? new Map([...(await read('src/data/trade.h')).matchAll(/\[(INGAME_TRADE_\w+)\]\s*=\s*\{([\s\S]*?)\n {4}\}/g)].flatMap(([, k, b]) => {
    const f = (n: string) => new RegExp(`\\.${n}\\s*=\\s*(\\w+)`).exec(b)?.[1] ?? '', want = t.species(f('requestedSpecies')), species = t.species(f('species'))
    return want && species ? [[k, { want, species, nickname: /nickname\s*=\s*_\("([^"]*)"\)/.exec(b)?.[1] ?? '', words: [pretty(f('requestedSpecies')), pretty(f('species'))] as [string, string] }] as const] : []
  }))
  const boy = given?.boy ?? t.character('OBJ_EVENT_GFX_BRENDAN_NORMAL'), girl = given?.girl ?? t.character('OBJ_EVENT_GFX_MAY_NORMAL')
  const ways: { map: string; x: number; y: number; dir: Dir }[] = [], badges = new Map<string, Badge>(), left = new Map<string, number>()
  const temp = (name: string) => { const n = number(name); return n !== null && (/^FLAG/.test(name) ? n > 0 && n < 0x20 : n >= 0x4000 && n < 0x4010) }
  const lost = new Map<string, string>(), bases = clean(await read('src/secret_base.c')), baseIds = new Map<string, number>()

  // Scenes that cross map edges, such as a boat trip, name people on the maps they pass through.
  const owners = new Map<string, Raw>()
  for (const r of raw.values()) for (const o of r.j.object_events ?? []) if (/^LOCALID/.test(o.local_id ?? '') && !owners.has(o.local_id)) owners.set(o.local_id, r)
  const outdoors = (r: Raw) => (r.j.connections ?? []).length > 0

  const fields = clean(await read('src/field_specials.c'))
  const soonCalls = [...clean(await read('src/field_control_avatar.c')).matchAll(/if \((ShouldDo\w+Call)\(\) == TRUE\)\s*\{\s*ScriptContext_SetupScript\((\w+)\)/g)].map((m) => [m[1], m[2]])
  const puzzles = given?.puzzles ?? puzzlesOf(fields, '', number)
  /** The one place where breaking rocks is part of the story. */
  const tunnel = /\bu8 TryUpdate\w+State\(void\)\s*\{([\s\S]*?)\n\}/.exec(fields)?.[1] ?? ''
  const clearing = { map: /MAP_NUM\(MAP_(\w+)\)/.exec(tunnel)?.[1] ?? '-', steps: new Map([...tunnel.matchAll(/FlagGet\((\w+)\)\)\s*\{\s*VarSet\((\w+),\s*(\d+)\)/g)].map((m) => [m[1], [m[2], Number(m[3])] as [string, number]])) }

  // Things a story only ever tells apart, such as which Pokémon was picked, get numbers of their own.
  const picked = new Map<string, number>()
  const place = (r: Raw, s: Lines): StoryPlace => {
    const known = (x: string): number | null => {
      const n = number(x) ?? s.equ?.(x)
      if (n !== null && n !== undefined) return n
      if (/^LOCALID_/.test(x)) { const k = (r.j.object_events ?? []).findIndex((o: any) => o.local_id === x); return k < 0 ? null : k + 1 }
      if (!/^(SPECIES|ITEM|MOVE)_[A-Z]/.test(x)) return null
      if (!picked.has(x)) picked.set(x, /_NONE$/.test(x) ? 0 : 5000 + picked.size)
      return picked.get(x)!
    }
    const kanto = /_Frlg$/.test(r.name)
    const at = (id: string): number => { const n = number(id), l = r.j.object_events ?? []; const k = l.findIndex((o: any) => o.local_id === id); return k >= 0 ? k : n && n <= l.length ? n - 1 : -1 }
    const events = story.events, seen = new Map<string, string>()
    const here: StoryPlace = {
      events, switches: story.switches, numbers: story.variables, boy,
      find: (l) => s.find(l), text: (l, fill) => s.text(l, false, fill ?? (() => '')).replace(/(\{size[^}]*\}) inches/g, '$1'), number: known, species: t.species, item: t.item, move: t.move, spelled: t.spelled, tutor: t.tutor,
      natures, kanto,
      trade: (c) => trades.get(c) ?? null,
      get ferry() { return ferry.map(([m, x, y]) => ({ name: (given ? String(raw.get(m)?.j.title ?? '') : m.replace(/^MAP_/, '').split('_').map((w) => w[0] + w.slice(1).toLowerCase()).join(' ')).replace(/ (Harbor|\d+)$/, ''), to: here.warp(m, x, y) })) },
      bins: (one, two) => {
        const id = 'ex-hide-in-bins', pick = (l: number[]): Block[] => (l.length < 2 ? [{ t: 'var', id: two, op: 'set', value: l[0] }] : [{ t: 'random', percent: Math.round(100 / l.length), then: pick(l.slice(0, 1)), else: pick(l.slice(1)) }])
        const near = (n: number) => [n % 5 ? n + 1 : 0, n % 5 === 1 ? 0 : n - 1, n - 5, n + 5].filter((x) => x > 0 && x <= 15)
        const from = (n: number): Block[] => (n > 15 ? [] : [{ t: 'if', cond: { kind: 'var', id: one, op: '=', value: n }, then: pick(near(n)), else: from(n + 1) }])
        events[id] ??= { id, name: 'Hide switches in the bins', script: [{ t: 'var', id: one, op: 'random', value: 15 }, { t: 'var', id: one, op: 'add', value: 1 }, ...from(1)] }
        return id
      },
      ...(given ? { bare: true, called: given.called, label: (l: string) => given.label(l, r.j.title) } : {}),
      trainer: given ? given.trainer : (c) => { const k = `ex-${toID(c.replace(/^TRAINER_/, ''))}`; return /^(TRAINER|PARTNER)_/.test(c) && t.trainers[k] ? k : '' },
      sound: (c) => t.song(c),
      who: (id) => {
        if (id === 'VAR_LAST_TALKED') return 'self'
        if (/^(LOCALID|OBJ_EVENT_ID)_PLAYER$/.test(id) || id === '255') return 'player'
        if (/^(LOCALID|OBJ_EVENT_ID)_CAMERA$/.test(id) || id === '127') return 'camera'
        const far = owners.get(id)
        if (far && far !== r && outdoors(far) && outdoors(r) && !r.j.object_events?.some((o: any) => o.local_id === id)) return `${far.id}/character${far.j.object_events.findIndex((o: any) => o.local_id === id) + 1}`
        // In a ROM, someone on another map is spelled out with the map they are on.
        const [on, n] = id.split('/'), away = n ? raw.get(on) : undefined
        if (n && !away) return ''
        if (away && away !== r) return n === '255' ? 'player' : outdoors(away) && outdoors(r) && away.j.object_events?.[Number(n) - 1] ? `${away.id}/character${n}` : ''
        const k = at(n ?? id)
        return k < 0 ? '' : `character${k + 1}`
      },
      flagOf: (w) => { const [m, k] = w.includes('/') ? w.split('/') : ['', w], from = m ? [...raw.values()].find((q) => q.id === m) : r, f = from?.j.object_events?.[Number(k.replace('character', '')) - 1]?.flag; return /^FLAG_/.test(f ?? '') ? f : '' },
      // A way through is a way through, however the original marks it.
      tile: (name, shut) => { const n = number(name), l = n === null ? null : r.p.look(n & 0x3ff), solid = shut && !(l && (opens(l.does) || exitOf(l.does))); return l ? [cell(l.slot, l.ground), 0, l.over >= 0 ? cell(l.slot, l.over) : 0, sheets.mark(r.p, l, solid)] : null },
      warp: (map, a, b) => {
        const to = raw.get(map)
        if (!to) return null
        const w = b === undefined ? to.j.warp_events?.[number(a) ?? 0] : { x: number(a), y: number(b) }
        if (!w || w.x === null || w.y === null) return null
        const x = w.x < 0 || w.x >= to.w ? to.w >> 1 : w.x, y = w.y < 0 || w.y >= to.h ? to.h >> 1 : w.y, exit = exitOf(to.p.look(to.grid[y * to.w + x] & 0x3ff)?.does ?? '')
        return { map: to.id, x, y, dir: exit ? BACK[exit] : 'down' }
      },
      rest: (id) => { const to = rests.get(id); return to ? here.warp(to[0], to[1], to[2]) : null },
      routine: (name, arg) => {
        // Code of the shape "if (0x8004) go here; else go there".
        const trips = given ? (given.trips[name] ?? []).map((x) => ['', ...x]) : /^\w+Warp$/.test(name) ? [...(new RegExp(`\\b${name}\\(void\\)\\s*\\{([\\s\\S]*?)\\n\\}`).exec(fields)?.[1] ?? '').matchAll(/SetWarpDestination\(MAP_GROUP\((\w+)\)[^;]*?WARP_ID_NONE,\s*(\d+),\s*(\d+)\)/g)] : [], trip = trips[trips.length > 1 && arg === 0 ? 1 : 0], to = trip && here.warp(trip[1], trip[2], trip[3])
        if (to) return [{ t: 'warp', ...to }]
        return groundRoutine(puzzles, name, arg, { map: given ? r.j.puzzle : r.name, w: r.w, h: r.h, at: (x, y) => { const v = r.grid[y * r.w + x]; return { id: v & 0x3ff, solid: !!((v >> 10) & 3) } }, tile: (id, solid) => here.tile(String(id), solid) })
      },
      safari: (id) => {
        // The way out is by the counter where you paid.
        if (given) { const d = r.j.warp_events?.[0]; return { ...given.safari, exit: d ? { map: r.id, x: d.x, y: Math.max(0, d.y - 1), dir: 'up' } : null } } const z = safaris.get(id) ?? safaris.values().next().value; return z ? { balls: z.balls, steps: z.steps, exit: here.warp(z.map, z.warp) } : null },
      choices: (id) => menus.get(id) ?? [],
      badge: (f) => {
        const n = /^FLAG_BADGE0(\d)_GET$/.exec(f)?.[1]
        if (!n) return ''
        if (!seen.has(n)) { const id = `ex-${kanto ? 'kanto-' : ''}badge-${n}`; seen.set(n, id); if (!badges.has(id)) badges.set(id, { id, name: '', icon: '' }) }
        const b = badges.get(seen.get(n)!)!, known = !b.name && s.has(`setflag ${f}`) ? s.said(/received the\s+([A-Z]+?) ?BADGE/) : ''
        if (known) b.name = `${known[0]}${known.slice(1).toLowerCase()} Badge`
        return b.id
      },
      form: (l) => (l === r.j.layout ? '' : (r.forms.find((f) => f.key === l)?.id ?? null)),
      sky: (w) => SKIES[w.replace(/^WEATHER_/, '')] ?? '',
      left: (what) => { left.set(what, (left.get(what) ?? 0) + 1) },
      loses: (k, text) => { if (text) lost.set(k, text) },
      later: (to) => { const k = ways.findIndex((x) => x.map === to.map && x.x === to.x && x.y === to.y); return k >= 0 ? k + 1 : ways.push(to) },
    }
    return here
  }

  /* Choosing a first Pokémon is a screen of its own in the original. */
  const c2 = new Cpp()
  c2.macros = new Map(t.cpp.macros)
  const starters = /sStarterMon\[[^\]]*\]\s*=\s*\{([^}]*)\}/.exec(clean(await read('src/starter_choose.c')))?.[1].split(',').map((x) => x.trim()).filter(Boolean) ?? []
  c2.run(await read('src/starter_choose.c'))
  const firsts = starters.map((x) => t.species(c2.name(c2.expand([x])))).filter(Boolean), foe = /CreateWildMon\((SPECIES_\w+),\s*(\d+)\)/.exec(clean(await read('src/battle_controllers.c'))), help = strings.get('gText_BirchInTrouble')?.replace(/\\n/g, ' ')
  const picks = given?.firsts ?? firsts.map((species, k) => ({ species, name: title(starters[k], c2) })), wildOne = given ? given.foe : foe && t.species(foe[1]) ? { species: t.species(foe[1]), level: Number(foe[2]) } : null
  if (picks.length) story.events['ex-choose-starter'] = { id: 'ex-choose-starter', name: 'Choose the first Pokémon', script: [
    { t: 'choose', text: help || 'Which Pokémon will you choose?', options: picks.map((x, k) => ({ label: x.name, then: [{ t: 'var', id: 'ex-starter-mon', op: 'set', value: k }, { t: 'givePokemon', species: x.species, level: 5 }] })) },
    ...(wildOne ? [{ t: 'wildBattle', ...wildOne, canLose: true } as Block] : [])] }
  if (picks.length) story.variables['ex-starter-mon'] = 'Starter mon'

  /* A few people's tastes are lists of their own */
  const natures: Record<string, string> = given ? {} : Object.fromEntries([...clean(await read('src/pokemon.c')).matchAll(/\[NATURE_(\w+)\]\s*=\s*\{([\s\S]*?)\n\s*\},/g)].map((m) => [m[1].toLowerCase(), /natureGirlMessage\s*=\s*(\w+)/.exec(m[2])?.[1] ?? '']).filter(([, l]) => l))
  const lady = given ? given.lady : ladyOf(clean(await read('src/data/lilycove_lady.h')), t.item)

  const map = (r: Raw, m: GameMap, s: Lines) => {
    // Challenges that the original runs from its own code stay as they are.
    if (/^(BattleFrontier_\w*(Room|Corridor|Lobby|Floor|Top)|\w+BattleTent(Lobby|Corridor|BattleRoom)|TrainerHill|TrainerTower|SevenIsland_TrainerTower|ContestHall|LinkContest|LilycoveCity_ContestHall)/.test(r.name)) return
    if (given?.skip(r.id)) return
    const { j } = r, p = place(r, s), out: MapObject[] = [], play = (l: string) => (given ? given.helper(l) : helper(l, t)) ?? people(l, p, lady) ?? new Story(p).event(l), inside = (o: { x: number; y: number }) => o.x >= 0 && o.y >= 0 && o.x < m.w && o.y < m.h
    const here = (flag: string): Condition | null => (/^FLAG_/.test(flag ?? '') ? { kind: 'switch', id: new Story(p).flag(flag), value: false } : null)
    const byId = new Map(m.objects.map((o) => [o.id, o]))
    // Doors, things lying about and wild grass are the same either way.
    out.push(...m.objects.filter((o) => o.kind === 'door' || (o.kind === 'item' && o.hidden) || o.kind === 'gate' || /^(Storage|Decorating) computer$/.test(o.name) || o.name === 'Television'))
    // Somewhere with a moving way out opens again where you came in, until something there says otherwise.
    ;(j.warp_events ?? []).forEach((e: any, k: number) => {
      const i = out.findIndex((o) => o.kind === 'door' && o.id === `door${k + 1}`), d = out[i], to = raw.get(e.dest_map)?.j.warp_events?.[number(String(e.dest_warp_id)) ?? -1], back = d && to?.dest_map === 'MAP_DYNAMIC' ? p.warp(j.id, String(k)) : null
      if (back && d.kind === 'door') out[i] = { ...d, sets: { id: new Story(p).number('VAR_WAY_OUT'), value: p.later(back) } }
    })
    // A few calls come some steps after a scene, which the original counts in code.
    for (const [ask, label] of given ? [] : soonCalls) if (label.startsWith(`${r.name}_`)) {
      const body = new RegExp(`\\b${ask}\\(void\\)\\s*\\{([\\s\\S]*?)\\n\\}`).exec(fields)?.[1] ?? '', f = /FlagGet\((FLAG_\w+)\)/.exec(body)?.[1], n = Number(/<\s*(\d+)/.exec(body)?.[1] ?? 0), script = f && n ? play(label) : []
      if (f && script.length) { const id = `ex-call-${toID(ask.replace(/^ShouldDo|Call$/g, ''))}`; story.events[id] = { id, name: `Call: ${words(ask.replace(/^ShouldDo|Call$/g, ''))}`, script, phone: { when: { kind: 'switch', id: new Story(p).flag(f), value: true }, soon: n } } }
    }
    const varies: [CharacterObject, string][] = []
    ;(j.bg_events ?? []).forEach((e: any, k: number) => {
      const base = /^SECRET_BASE_(\w+?)_\d+$/.exec(e.secret_base_id ?? '')?.[1], room = e.base ? raw.get(e.base.map) : base && raw.get(`MAP_SECRET_BASE_${base}`)
      if (e.type !== 'secret_base' || !room || !inside(e)) return
      const at = e.base ? ['', e.base.x, e.base.y] : new RegExp(`\\[SECRET_BASE_${base}\\]\\s*=\\s*MAP_NUM\\(\\w+\\),\\s*\\d+,\\s*(\\d+),\\s*(\\d+)`).exec(bases), n = baseIds.get(e.secret_base_id) ?? baseIds.size + 1
      if (!at) return
      baseIds.set(e.secret_base_id, n)
      story.variables['ex-secret-base'] = 'Secret base'
      out.push({ kind: 'sign', id: `sign${900 + k}`, name: 'Room for a secret base', x: e.x, y: e.y, script: baseDoor(n, { map: room.id, x: Number(at[1]), y: Number(at[2]), dir: 'up' }, p.later({ map: r.id, x: e.x, y: Math.min(m.h - 1, e.y + 1), dir: 'down' })), showIf: null })
    })
    ;(j.object_events ?? []).forEach((o: any, k: number) => {
      if (o.type === 'clone' || !o.graphics_id || !inside(o)) return
      const plain = byId.get(`character${k + 1}`) ?? byId.get(`item${k + 1}`), showIf = here(o.flag)
      if (plain?.kind === 'item') { out.push(showIf?.id ? { ...plain, sets: showIf.id, ...(/FLAG_HIDE/.test(o.flag) ? { showIf } : {}) } : plain); return }
      if (plain?.kind === 'character' && (plain.obstacle || /_BERRY_TREE$/.test(o.graphics_id))) {
        if (!plain.obstacle || !/^FLAG_HIDE/.test(o.flag ?? '')) { out.push(plain); return }
        // Gone for good once cleared, and it may move the story on.
        const next = given ? (given.clearing?.map === r.j.id ? given.clearing!.steps[o.flag] : undefined) : clearing.map.replace(/_/g, '') === r.name.replace(/_/g, '').toUpperCase() ? clearing.steps.get(o.flag) : undefined
        const below = /^FLAG_/.test(o.trainer_type) && plain.obstacle === 'strength' ? o.trainer_type : ''
        out.push({ ...plain, showIf, script: plain.obstacle === 'strength' ? (below ? [{ t: 'switch', id: new Story(p).flag(o.flag), on: true }, { t: 'switch', id: new Story(p).flag(below), on: false }] : []) : [{ t: 'switch', id: new Story(p).flag(o.flag), on: true }, ...(next ? [{ t: 'var', id: new Story(p).number(next[0]), op: 'set', value: next[1] } as Block] : [])] })
        return
      }
      const script = s.find(o.script) ? play(o.script) : []
      if (/_INVISIBLE$/.test(o.movement_type ?? '')) { if (script.length) out.push({ kind: 'sign', id: `character${k + 1}`, name: 'Hidden event', x: o.x, y: o.y, script, showIf }); return }
      const as = STAND_INS.find(([k]) => k.test(o.script ?? ''))?.[1], vary = as ? undefined : /^OBJ_EVENT_GFX_VAR_(\w)$/.exec(o.graphics_id)?.[1], sprite = vary ? '' : t.character(as ?? o.graphics_id)
      if (!vary && !sprite) { if (script.length) out.push({ kind: 'sign', id: `character${k + 1}`, name: given ? 'Hidden event' : words(String(o.script).replace(/^.*EventScript_/, '')), x: o.x, y: o.y, script, showIf }); return }
      const mv = String(o.movement_type ?? ''), dir = (/FACE_(UP|DOWN|LEFT|RIGHT)|WALK_(?:SEQUENCE_)?(UP|DOWN|LEFT|RIGHT)/.exec(mv)?.slice(1).find(Boolean) ?? 'DOWN').toLowerCase() as Dir
      const seen = o.trainer_type !== 'TRAINER_TYPE_NONE' ? Math.max(0, Math.min(9, Number(o.trainer_sight_or_berry_tree_id) || 0)) : 0
      const fights = [...walkBlocks(script)].filter((b) => b.t === 'trainerBattle'), foe = seen && fights[0]?.t === 'trainerBattle' ? fights[0].trainer : ''
      const c: CharacterObject = { kind: 'character', id: `character${k + 1}`, name: foe ? t.trainers[foe].name : given ? o.title : (s.find(o.script) && !/^0x0$/.test(o.script) ? words(String(o.script).replace(/^.*EventScript_/, '')) : words(o.graphics_id.replace(/^OBJ_EVENT_GFX_/, '').replace(/^VAR_.*/, '').toLowerCase()).replace(/\b[a-z]/g, (x: string) => x.toUpperCase())) || 'Person', x: o.x, y: o.y, sprite, dir, movement: /WANDER|WALK_/.test(mv) ? 'wander' : /LOOK_AROUND|ROTATE|FACE_\w+_AND_/.test(mv) ? 'look' : 'still', script, trainer: null, showIf }
      if (foe) {
        // Challenges on sight: the battle is theirs, and only what follows a win stays in the script.
        const top = script.find((b) => b.t === 'if' && b.cond.kind === 'beaten' && b.cond.id === foe)
        const lose = top?.t === 'if' ? (top.cond.value === false ? top.then : top.else) : [], said = top?.t === 'if' ? (top.cond.value === false ? top.else : top.then) : []
        const i = lose.findIndex((b) => b.t === 'trainerBattle'), intro = lose[i - 1], after = said.find((b) => b.t === 'say')
        c.trainer = { id: foe, sight: seen }
        c.script = i >= 0 ? lose.slice(i + 1) : []
        if (intro?.t === 'say') t.trainers[foe].before = intro.text
        if (after?.t === 'say') t.trainers[foe].after = after.text
      }
      if (vary) varies.push([c, vary])
      out.push(c)
    })
    ;(j.bg_events ?? []).forEach((e: any, k: number) => { if (e.type !== 'sign' || !inside(e) || !s.find(e.script)) return; const script = play(e.script); if (script.length) out.push({ kind: 'sign', id: `sign${k + 1}`, name: 'Sign', x: e.x, y: e.y, script, showIf: null }) })

    /* Places that notice you, joined up where they do the same thing */
    const spots: { x: number; y: number; w: number; h: number; script: string; var: string; value: string }[] = []
    for (const e of j.coord_events ?? []) if (e.type === 'trigger' && inside(e) && s.find(e.script)) spots.push({ x: e.x, y: e.y, w: 1, h: 1, script: e.script, var: e.var, value: String(e.var_value) })
    // The weather changing as you pass comes last: only the first thing on a spot happens.
    for (const e of j.coord_events ?? []) if (e.type === 'weather' && inside(e)) spots.push({ x: e.x, y: e.y, w: 1, h: 1, script: '', var: e.weather, value: '' })
    for (const along of [true, false]) for (let i = 0; i < spots.length; i++) for (let k = i + 1; k < spots.length; k++) {
      const [a, b] = [spots[i], spots[k]]
      if (a.script !== b.script || a.var !== b.var || a.value !== b.value) continue
      if (along ? a.y === b.y && a.h === b.h && (b.x === a.x + a.w || a.x === b.x + b.w) : a.x === b.x && a.w === b.w && (b.y === a.y + a.h || a.y === b.y + b.h)) {
        if (along) { a.x = Math.min(a.x, b.x); a.w += b.w } else { a.y = Math.min(a.y, b.y); a.h += b.h }
        spots.splice(k, 1); k = i
      }
    }
    const is = (v: string, n: string): Condition | null => (/^VAR_/.test(v) ? { kind: 'var', id: new Story(p).number(v), op: '=', value: number(n) ?? 0 } : /^FLAG_/.test(v) ? { kind: 'switch', id: new Story(p).flag(v), value: Number(n) !== 0 } : null)
    const label = (l: string) => given ? given.label(l, r.j.title) : words(l.replace(/^.*EventScript_|^.*_(?=On[A-Z])/, ''))
    const event = (id: string, name: string, when: 'step' | 'arrive' | 'before' | 'push', script: Block[], showIf: Condition | null, at = { x: 0, y: 0, w: 1, h: 1 }) => { if (script.length) out.push({ kind: 'trigger', id, name, ...at, once: false, when, script, showIf }) }
    const pressed = (e: { x: number; y: number }) => r.p.look(r.grid[e.y * r.w + e.x] & 0x3ff)?.does === 'STRENGTH_BUTTON'
    spots.forEach((e, k) => event(`step${k + 1}`, e.script ? label(e.script) : 'Weather change', pressed(e) ? 'push' : 'step', e.script ? play(e.script) : [{ t: 'weather', kind: SKIES[e.var.replace(/^(COORD_EVENT_)?WEATHER_/, '')] ?? '' }], e.script && !pressed(e) ? is(e.var, e.value) : null, { x: e.x, y: e.y, w: e.w, h: e.h }))

    /* What the map does by itself */
    const head = s.find(`${r.name}_MapScripts`), before: MapObject[] = []
    if (head) for (const [kind, when] of [['ON_TRANSITION', 'before'], ['ON_LOAD', 'before'], ['ON_RESUME', 'before'], ['ON_WARP_INTO_MAP_TABLE', 'before'], ['ON_FRAME_TABLE', 'arrive']] as const) {
      const l = head[0].slice(head[1]).find((x, i, all) => x.startsWith(`map_script MAP_SCRIPT_${kind},`) && !all.slice(0, i).some((y) => /^\w+::?$/.test(y)))?.split(',')[1].trim()
      if (!l) continue
      if (!kind.endsWith('TABLE')) { event(kind.toLowerCase().replace(/_/g, '-'), label(l), when, play(l), null); continue }
      const table = s.find(l)
      for (let i = table?.[1] ?? 0, k = 1; table && i < table[0].length && !/^\.2byte|::?$/.test(table[0][i]); i++) {
        const row = /^map_script_2\s+(\w+)\s*,\s*(\w+)\s*,\s*(\w+)/.exec(table[0][i])
        if (row) event(`${when === 'arrive' ? 'scene' : 'enter'}${k++}`, label(row[3]), when, play(row[3]), is(row[1], row[2]))
      }
    }

    /* Things that only last a visit start again each time */
    const used = JSON.stringify(out), clear: Block[] = []
    for (const [k, , ] of Object.entries(story.switches)) if (forgets.has(k) && used.includes(`"${k}"`)) clear.push({ t: 'switch', id: k, on: false })
    for (const k of Object.keys(story.variables)) if (forgets.has(k) && used.includes(`"${k}"`)) clear.push({ t: 'var', id: k, op: 'set', value: 0 })
    if (r.forms.length) clear.push({ t: 'form', id: '' })
    if (clear.length) before.push({ kind: 'trigger', id: 'fresh', name: 'Start afresh', x: 0, y: 0, w: 1, h: 1, once: false, when: 'before', script: clear, showIf: null })

    /* Who they are can depend on the player */
    for (const [c, v] of varies) {
      const k = `ex-obj-gfx-id-${v.toLowerCase()}`, found = new Map<number, string>()
      const scan = (l: Block[], deep = 0) => { for (const b of walkBlocks(l)) { if (b.t === 'var' && b.id === k && b.op === 'set') { const sprite = gfx.get(b.value); if (sprite) found.set(b.value, sprite) } if (b.t === 'shared' && deep < 3) scan(story.events[b.id]?.script ?? [], deep + 1) } }
      for (const o of out) if ('script' in o) scan(o.script)
      const list = [...found]
      c.sprite = list[0]?.[1] ?? ''
      if (list.length > 1) c.looks = list.map(([value, sprite]) => ({ when: { kind: 'var', id: k, op: '=', value }, sprite }))
    }
    story.objects[r.id] = [...before, ...out.filter((o) => o.kind !== 'character' || o.sprite)]
    // The way back out of somewhere that moves.
    ;(j.warp_events ?? []).forEach((e: any, k: number) => { if (e.dest_map === 'MAP_DYNAMIC' && inside(e)) { story.objects[r.id] = story.objects[r.id].filter((o) => o.id !== `door${k + 1}`); story.objects[r.id].push({ kind: 'trigger', id: `out${k + 1}`, name: 'Way out', x: e.x, y: e.y, w: 1, h: 1, once: false, script: [{ t: 'shared', id: 'ex-way-out' }], showIf: null }) } })
  }

  /* Names that stand for something only kept for a visit */
  const forgets = new Set<string>()
  for (const k of [...cpp.macros.keys(), ...values.keys()]) if (/^(FLAG|VAR)_/.test(k) && temp(k)) forgets.add(`ex-${k.toLowerCase().replace(/^(flag|var)_/, '').replace(/_/g, '-')}`)
  const gfx = new Map<number, string>()
  for (const k of [...values.keys(), ...cpp.macros.keys()]) if (/^OBJ_EVENT_GFX_(?!VAR_)/.test(k)) { const n = number(k), c = n === null || gfx.has(n) ? '' : t.character(k); if (c) gfx.set(n!, c) }

  const finish = async () => {
    openRuins(story)
    // Picking something up only matters to the story where something else asks about it.
    const told = new Set<string>(), sees = (c: Condition | null | undefined) => { for (let x = c; x; x = null) { if (x.kind === 'switch') told.add(x.id); x.and?.forEach(sees) } }
    const reads = (l: Block[]) => { for (const b of walkBlocks(l)) { if (b.t === 'switch') told.add(b.id); if (b.t === 'if') sees(b.cond) } }
    for (const l of Object.values(story.objects)) for (const o of l) { if ('script' in o) reads(o.script); if (o.kind !== 'item') sees(o.showIf); if (o.kind === 'character') o.looks?.forEach((x) => sees(x.when)) }
    for (const e of Object.values(story.events)) reads(e.script)
    for (const f of hidden) told.add(`ex-${f.toLowerCase().replace(/^flag_/, '').replace(/_/g, '-')}`)
    for (const l of Object.values(story.objects)) for (const o of l) if (o.kind === 'item' && o.sets && !told.has(o.sets)) { delete story.switches[o.sets]; if (o.showIf?.kind === 'switch' && o.showIf.id === o.sets) o.showIf = null; delete o.sets }
    if (!given) await phoneBook(story, read, (l) => shared.text(l, false, () => ''), { May: boy, Brendan: girl })
    for (const [k, text] of lost) if (/^I lost!$/.test(t.trainers[k].defeat)) t.trainers[k].defeat = text
    const name = (f: string) => `ex-${f.toLowerCase().replace(/^flag_/, '').replace(/_/g, '-')}`
    for (const f of hidden) if (story.switches[name(f)]) story.on.push(name(f))
    if (ways.length) story.events['ex-way-out'] = { id: 'ex-way-out', name: 'Way out', script: ways.map((to, k) => ({ t: 'if', cond: { kind: 'var', id: 'ex-way-out', op: '=', value: k + 1 }, then: [{ t: 'warp', ...to }, { t: 'end' }], else: [] })) }
    for (const b of badges.values()) { const n = Number(b.id.slice(-1)); b.name ||= given?.medals[n - 1] ?? `Badge ${n}`; b.icon = (await t.badge?.(n, b.id.includes('kanto'))) ?? ''; story.badges.push(b) }
    if (story.switches['ex-sys-pokedex-get']) story.dexAfter = 'ex-sys-pokedex-get'
    if (story.switches['ex-sys-b-dash']) story.runAfter = 'ex-sys-b-dash'
    /* The opening: who you are, then the first place */
    const first = raw.get(given ? (given.start?.map ?? '') : 'MAP_INSIDE_OF_TRUCK'), birch = (k: string): Block[] => { const text = shared.text(`gText_Birch_${k}`, false, () => ''); return text && !given ? [{ t: 'say', text }] : [] }
    if (first && boy && girl && (given || birch('Welcome').length)) {
      const ask = birch('BoyOrGirl')[0], who = (sprite: string, rival: string): Block[] => [{ t: 'look', sprite }, { t: 'word', id: 'ex-rival', text: rival }], named = (k: string) => (strings.get(`gText_ExpandedPlaceholder_${k}`) ?? k).toLowerCase().replace(/^./, (x) => x.toUpperCase())
      story.events['ex-opening'] = { id: 'ex-opening', name: 'The opening', script: tidy([...birch('Welcome'), ...birch('Pokemon'), ...birch('MainSpeech'), ...birch('AndYouAre'),
        { t: 'choose', text: ask?.t === 'say' ? ask.text : 'Who are you?', options: [{ label: 'Boy', then: who(boy, given?.rivals[0] ?? named('May')) }, { label: 'Girl', then: who(girl, given?.rivals[1] ?? named('Brendan')) }] },
        { t: 'typeText', id: '', text: (!given && shared.text('gText_Birch_WhatsYourName')) || "What's your name?", suggest: '' }, ...birch('YourePlayer'), ...birch('AreYouReady')]) }
      story.start = { map: first.id, x: given?.start?.x ?? first.w >> 1, y: given?.start?.y ?? first.h >> 1, dir: 'down', sprite: boy, money: 3000, intro: 'ex-opening' }
    }
    for (const [k] of [...left].sort((a, b) => b[1] - a[1])) note('Parts of the original story left out', k)
  }
  return { map, finish, number }
}
/** Who can be called, and what they say as the story goes on. */
async function phoneBook(story: StoryPack, read: (p: string) => Promise<string>, text: (label: string) => string, only: Record<string, string>) {
  const src = clean(await read('src/pokenav_match_call_data.c')), flag = (f: string) => `ex-${f.toLowerCase().replace(/^flag_/, '').replace(/_/g, '-')}`, known = (f: string) => /^FLAG_/.test(f) && !!story.switches[flag(f)]
  const tables = new Map([...src.matchAll(/match_call_text_data_t (\w+)\[\]\s*=\s*\{([\s\S]*?)\n\};/g)].map((m) => [m[1], m[2]]))
  for (const [, id, body] of src.matchAll(/\bs(\w+)MatchCallHeader\s*=\s*\{([\s\S]*?)\n\};/g)) {
    const field = (k: string) => new RegExp(`\\.${k}\\s*=\\s*(?:COMPOUND_STRING\\("([^"]*)"\\)|(\\w+))`).exec(body), own = field('flag')?.[2] ?? '', when = own === '0xFFFF' ? 'FLAG_SYS_POKENAV_GET' : own
    if (!known(when)) continue
    const rows = [...(/\.textData\s*=\s*\(/.test(body) ? body : (tables.get(field('textData')?.[2] ?? '') ?? '')).matchAll(/\{\s*(MatchCall_Text_\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*\}/g)].map((m) => [m[1], m[2]])
    const lines: [string, string][] = []
    // The rest of a list is about battles over again, which work in their own way here.
    for (const [label, f] of rows) { if (f === 'REMATCH_CALL_START') { const say = !lines.length && text(label); if (say) lines.push([say, 'ALWAYS_AVAILABLE']); break } const say = text(label); if (say && (f === 'ALWAYS_AVAILABLE' || f === own || known(f))) lines.push([say, f === own ? 'ALWAYS_AVAILABLE' : f]) }
    const name = (field('name')?.[1] ?? '') || words(id)
    addCall(story, toID(id), name, field('desc')?.[1] ?? '', flag(when), lines.map(([l, f]) => [l, f === 'ALWAYS_AVAILABLE' ? '' : flag(f)]), only[id])
  }
}
/** Someone to ring: the last thing that has come true decides what they say. */
export function addCall(story: Pick<StoryPack, 'events'>, id: string, name: string, about: string, when: string, lines: [text: string, flag: string][], look?: string) {
  if (!lines.length) return
  const script = lines.reduce<Block[]>((before, [text, f]) => (!f ? [{ t: 'say', text }] : [{ t: 'if', cond: { kind: 'switch', id: f, value: true }, then: [{ t: 'say', text }], else: before }]), [])
  const nice = (s: string) => s.replace(/\{PKMN\}/g, 'Pokémon').replace(/_/g, ' ').toLowerCase().replace(/(^|[\s.])([a-zé])/g, (_, a, b) => a + b.toUpperCase()), key = `ex-phone-${id}`
  story.events[key] = { id: key, name: nice(name), script, phone: { ...(about ? { about: nice(about) } : {}), when: { kind: 'switch', id: when, value: true, ...(look ? { and: [{ kind: 'look', id: look, value: true }] } : {}) }, rings: true } }
}
const title = (x: string, c: Cpp) => { const s = c.name(c.expand([x])).replace('SPECIES_', '').toLowerCase(); return s.replace(/^./, (y) => y.toUpperCase()) }

/** Walls that open once you do what's written on them; the originals watch for it in code. */
const WALLS: Record<string, [move: string, name: string]> = {
  'ex-sys-braille-dig': ['dig', 'Dig'], 'ex-sys-regirock-puzzle-completed': ['rocksmash', 'Rock Smash'], 'ex-sys-registeel-puzzle-completed': ['flash', 'Flash'],
  'ex-sys-braille-strength': ['strength', 'Strength'], 'ex-sys-braille-fly': ['fly', 'Fly'], 'ex-sys-braille-wait': ['', ''], 'ex-sys-braille-regice-completed': ['', ''],
}
/** The corners of a lap around the small ruin, close to its wall. */
const LAP = [[12, 22], [13, 25], [8, 29], [3, 25]]
function openRuins(story: StoryPack) {
  for (const [map, list] of Object.entries(story.objects)) for (const o of [...list]) {
    if (o.kind !== 'sign') continue
    const find = (l: Block[]): Extract<Block, { t: 'if' }> | undefined => { for (const b of l) if (b.t === 'if' && b.cond.kind === 'switch' && WALLS[b.cond.id] && b.cond.value !== false && b.then.some((x) => x.t === 'say')) return b; return undefined }
    const wall = find(o.script)
    if (!wall) continue
    const [move, name] = WALLS[wall.cond.id], done = wall.cond.id
    // Coming in again is what shows the way through.
    const open: Block[] = [{ t: 'switch', id: done, on: true }, { t: 'shake', ms: 700 }, { t: 'fade', to: 'black', ms: 200 }, { t: 'warp', map, x: o.x, y: o.y + 1, dir: 'up' }]
    if (move) { wall.else.push({ t: 'if', cond: { kind: 'knows', id: move, value: true }, then: [{ t: 'ask', text: `Use ${name} here?`, yes: open, no: [] }], else: [] }); continue }
    const laps = LAP.map((_, k) => `ex-lap-${k + 1}`)
    laps.forEach((id, k) => {
      story.switches[id] = `Ran past corner ${k + 1}`
      list.push({ kind: 'trigger', id: `lap${k + 1}`, name: `Corner ${k + 1}`, x: LAP[k][0], y: LAP[k][1], w: 1, h: 1, once: false, when: 'step', script: [{ t: 'switch', id, on: true }], showIf: { kind: 'switch', id: done, value: false } })
    })
    wall.else.push({ t: 'if', cond: { kind: 'switch', id: laps[0], value: true, and: laps.slice(1).map((id) => ({ kind: 'switch' as const, id, value: true })) }, then: open, else: [] })
    list.unshift({ kind: 'trigger', id: 'lap', name: 'Forget the lap', x: 0, y: 0, w: 1, h: 1, once: false, when: 'before', script: laps.map((id) => ({ t: 'switch' as const, id, on: false })), showIf: null })
  }
}
/** Some places under water have two ways up: the spot below another room, and everywhere else. */
export function waysUp(maps: Record<string, GameMap>, ups: Map<string, { map: string; at?: { x: number; y: number } }[]>) {
  for (const [id, list] of ups) {
    const m = maps[id], back = (b: { map: string }) => { const d = maps[b.map]?.dive; return d?.map === id && d.at ? d.at : null }, rest = list.filter((b) => !back(b)), some = list.filter(back)
    if (m && list.length > 1 && rest.length && some.length) m.surface = { ...rest[0], also: some.map((b) => ({ ...back(b)!, ...b })) }
  }
}
