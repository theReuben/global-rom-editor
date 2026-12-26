/** Moves things between asset packs and projects. Pure data, no UI or storage. */
import { FIRST_WORDS } from './extras'
import { conditions, joins, joinUp, walkBlocks, wildLists, type Condition, type Assets, type Block, type GameMap, type Moment, type Project, type SharedEvent } from '../engine/project'
import type { Pack, PackFiles } from './pack'

export const KINDS = ['species', 'characters', 'trainers', 'items', 'moves', 'abilities', 'tilesets', 'audio', 'art', 'clips', 'maps', 'events'] as const
export type Kind = (typeof KINDS)[number]
export type Picks = Partial<Record<Kind, Iterable<string>>>
type Table = Record<string, any>
export const table = (p: Pack | Project, k: Kind): Table => ((p as any)[k] ?? {}) as Table

/** Order-independent short fingerprint of an entry (FNV-1a, 53 bits). */
export function mark(o: unknown): string {
  const s = JSON.stringify(o, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : v))
  let a = 0x811c9dc5, b = 0x1000193
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13) }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

/** Files live in a folder named for the exact content, so undoing an update finds the old ones. */
const folder = (p: Pack) => `packs/${p.id}-${p.hash.slice(0, 8)}/`
/** The entry as it appears in a project: file paths moved into the pack's folder. */
function placed<T>(o: T, pack: Pack, files: PackFiles, used: Map<string, string>): T {
  const walk = (v: any): any => {
    if (typeof v === 'string') { if (!files.has(v)) return v; used.set(folder(pack) + v, v); return folder(pack) + v }
    if (Array.isArray(v)) return v.map(walk)
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v
  }
  return walk(o)
}

/** Everything a script or a condition points at. */
/** The whole of a story's first region: every map but the other one's and the leftovers nobody can reach. */
export const mainland = (pack: Pack) => (pack.story?.start ? Object.values(pack.maps ?? {}).filter((m) => !m.id.endsWith('frlg') && !/\b(unused|secret base)\b/i.test(m.name)).map((m) => m.id) : [])
/** Maps in the order someone setting out from here would come across them. */
export function byJourney(p: Project, from: string): string[] {
  const seen = new Set([from])
  const leads = (m: GameMap): string[] => {
    const all = m.objects.flatMap((o) => ('script' in o ? [...walkBlocks(o.script)] : [])), sets = new Map(all.flatMap((b) => (b.t === 'var' && b.op === 'set' ? [[b.id, b.value] as const] : [])))
    // Ways out that depend on where you came from: only the one this place asks for.
    const out = (l: Iterable<Block>, deep = 0): string[] => [...l].flatMap((b) => (b.t === 'warp' ? [b.map] : b.t === 'if' && deep && b.cond.kind === 'var' && sets.get(b.cond.id) === b.cond.value ? out(walkBlocks(b.then), 0) : b.t === 'shared' && !deep ? out((p.events?.[b.id]?.script ?? []).flatMap(chain), 1) : []))
    return out(all)
  }
  const chain = (b: Block): Block[] => (b.t === 'if' ? [b, ...b.else.flatMap(chain)] : [])
  const queue = [from]
  // Rooms come straight after the place they belong to, however deep; everywhere else waits its turn.
  const enter = (id: string) => {
    const m = p.maps[id]
    if (!m) return
    for (const x of [...joins(m).map((c) => c.map), ...m.objects.flatMap((o) => (o.kind === 'door' ? [o.to?.map] : [])), ...leads(m)]) {
      if (!x || !p.maps[x] || seen.has(x)) continue
      if (p.maps[x].indoor) { seen.add(x); enter(x) } else if (!queue.includes(x)) queue.push(x)
    }
  }
  for (const id of queue) { seen.add(id); enter(id) }
  return [...[...seen].filter((id) => p.maps[id]), ...p.mapOrder.filter((id) => !seen.has(id))]
}

export function* wants(script: Block[]): Generator<[Kind, string | undefined]> {
  for (const b of walkBlocks(script)) switch (b.t) {
    case 'shop': for (const i of b.items) yield ['items', i]; break
    case 'giveItem': for (const i of b.any ?? [b.item]) yield ['items', i]; break
    case 'takeItem': yield ['items', b.item]; break
    case 'offer': for (const i of b.likes) yield ['items', i]; break
    case 'moves': yield ['items', b.cost]; break
    case 'teach': yield ['moves', b.move]; break
    case 'trade': yield ['species', b.want]; yield ['species', b.species]; break
    case 'takePokemon': case 'picture': case 'givePokemon': case 'cry': case 'roam': case 'seen': yield ['species', b.species]; break
    case 'wildBattle': yield ['species', b.species]; yield ['species', b.second]; yield ['species', b.demo?.species]; break
    case 'series': for (const t of [...b.trainers, ...(b.bosses ?? []).map((x) => x.trainer)]) yield ['trainers', t]; for (const m of b.pieces ?? []) yield ['maps', m]; break
    case 'trainerBattle': yield ['trainers', b.trainer]; yield ['trainers', b.second]; yield ['trainers', b.partner]; break
    case 'beat': yield ['trainers', b.trainer]; break
    case 'music': case 'sound': yield ['audio', b.id]; break
    case 'look': yield ['characters', b.sprite]; break
    case 'shared': yield ['events', b.id]; break
    case 'if': yield* asks(b.cond); break
  }
}
function* asks(c: Condition | null | undefined): Generator<[Kind, string | undefined]> { for (const x of conditions(c)) if (x.kind === 'item') yield ['items', x.id]; else if (x.kind === 'beaten') yield ['trainers', x.id]; else if (x.kind === 'species' || x.kind === 'first' || x.kind === 'last') yield ['species', x.id]; else if (x.kind === 'knows') yield ['moves', x.id] }
const scripts = (m: GameMap): Block[][] => m.objects.flatMap((o) => ('script' in o ? [o.script] : []))

/** The pack with its maps as the original story has them. */
export function told(pack: Pack): Pack {
  const { story } = pack
  if (!story) return pack
  const maps = Object.fromEntries(Object.entries(pack.maps ?? {}).map(([k, m]) => [k, story.objects[k] ? { ...m, objects: story.objects[k] } : m]))
  return { ...pack, maps, events: story.events, switches: { ...pack.switches, ...story.switches } }
}
/** Names and starting points for what these maps and events rely on. */
function settle(p: Project, pack: Pack, files: PackFiles, used: Map<string, string>, maps: Iterable<GameMap>, events: Iterable<SharedEvent>) {
  const sw = new Set<string>(), vars = new Set<string>(), badges = new Set<string>(), words = new Set<string>()
  const look = (c: Condition | null | undefined) => { for (const x of conditions(c)) { if (x.than) vars.add(x.than); (x.kind === 'switch' ? sw : x.kind === 'var' ? vars : x.kind === 'badge' ? badges : words).add(x.kind === 'switch' || x.kind === 'var' || x.kind === 'badge' || x.kind === 'text' ? x.id : '') } }
  const read = (l: Block[]) => { for (const [, id] of JSON.stringify(l).matchAll(/\{text:([^}"]+)\}/g)) words.add(id); for (const b of walkBlocks(l)) { if (b.t === 'switch') sw.add(b.id); if (b.t === 'var') { vars.add(b.id); if (b.from) vars.add(b.from) } if (b.t === 'clock' || b.t === 'lottery' || b.t === 'crush') { if (b.id) vars.add(b.id); if (b.t === 'clock' && b.bumps) vars.add(b.bumps); if (b.t === 'lottery' && b.ticket) words.add(b.ticket) } if (b.t === 'series' && b.wins) vars.add(b.wins); if (b.t === 'shop' && b.points) vars.add(b.points.id); if (b.t === 'badge') badges.add(b.id); if (b.t === 'word' || (b.t === 'typeText' && b.id)) words.add(b.id); if (b.t === 'if') look(b.cond) } }
  for (const m of maps) for (const o of m.objects) { look(o.showIf); if (o.kind === 'door' && o.sets) vars.add(o.sets.id); if (o.kind === 'item' && o.sets) sw.add(o.sets); if (o.kind === 'character') o.looks?.forEach((l) => look(l.when)); if ('script' in o) read(o.script) }
  for (const e of events) { look(e.phone?.when); look(e.tv?.when); read(e.script) }
  const names = (now: Record<string, string>, ids: Set<string>, from: Record<string, string> = {}) => { const add = [...ids].filter((i) => i && now[i] === undefined); return add.length ? { ...now, ...Object.fromEntries(add.map((i) => [i, from[i] ?? i])) } : now }
  p.switches = names(p.switches, sw, pack.switches)
  const { story } = pack
  if (!story) return
  p.variables = names(p.variables, vars, story.variables)
  const own = pack.id === 'emerald-expansion' ? 'ex' : pack.id, usual = { 'ex-rival': 'Rival', 'ex-ticket': 'Lottery number', 'ex-strange-weather': 'Place with strange weather', ...FIRST_WORDS }
  p.texts = names(p.texts ?? {}, words, Object.fromEntries(Object.entries(usual).map(([k, v]) => [k.replace(/^ex/, own), v])))
  const on = story.on.filter((i) => sw.has(i) && !p.start.switches?.includes(i)), mine = new Set(p.badges?.map((b) => b.id)), more = story.badges.filter((b) => badges.has(b.id) && !mine.has(b.id)).sort((a, b) => (a.id < b.id ? -1 : 1))
  if (on.length) p.start = { ...p.start, switches: [...(p.start.switches ?? []), ...on] }
  if (more.length) p.badges = [...(p.badges ?? []), ...more.map((b) => placed(b, pack, files, used))]
}

/** Adds what the picks can't work without: evolutions, team members, their items and moves. */
export function withNeeds(pack: Pack, picks: Picks): Map<Kind, Set<string>> {
  const out = new Map<Kind, Set<string>>(KINDS.map((k) => [k, new Set<string>()]))
  const parents = new Map<string, string[]>()
  for (const s of Object.values(pack.species)) for (const e of s.evolutions) parents.set(e.to, [...(parents.get(e.to) ?? []), s.id])
  for (const s of Object.values(pack.species)) for (const m of s.mega ?? []) parents.set(m.to, [...(parents.get(m.to) ?? []), s.id])
  for (const s of Object.values(pack.species)) for (const f of s.forms ?? []) parents.set(f.to, [...(parents.get(f.to) ?? []), s.id])
  const add = (k: Kind, id: string | undefined) => {
    if (!id || out.get(k)!.has(id) || !table(pack, k)[id]) return
    out.get(k)!.add(id)
    if (k === 'species') {
      const s = pack.species[id]
      for (const e of s.evolutions) { add('species', e.to); add('items', e.item); for (const n of e.needs ?? []) { if (n.k === 'hold' || n.k === 'bag') add('items', n.item); if (n.k === 'member') add('species', n.species); if (n.k === 'move') add('moves', n.move) } }
      for (const m of s.mega ?? []) { add('species', m.to); add('items', m.item); add('moves', m.move) }
      for (const f of s.forms ?? []) { add('species', f.to); add('items', f.item); add('moves', f.move); add('abilities', f.ability) }
      for (const x of parents.get(id) ?? []) add('species', x)
      for (const l of s.learnset) add('moves', l.move)
      for (const a of s.abilities) add('abilities', a)
      add('characters', `mon-${id}`)
    }
    if (k === 'trainers') { const t = pack.trainers[id]; for (const m of t.party) { add('species', m.species); add('items', m.item); for (const v of m.moves) add('moves', v) } for (const x of t.items ?? []) add('items', x); if (t.music) add('audio', t.music) }
    if (k === 'items') { const e = pack.items[id].effect; if (e.kind === 'teach') add('moves', e.move); if (e.kind === 'decor') add('characters', e.sprite); add('characters', pack.items[id].grows?.sprite) }
    if (k === 'maps') {
      const m = pack.maps![id]
      for (const x of m.tilesets) add('tilesets', x)
      add('audio', m.music)
      add('art', m.scene)
      // Caves underneath and places under the sea come too.
      for (const b of [m.dive, m.hole]) add('maps', b?.map)
      for (const l of wildLists(m)) for (const e of l) add('species', e.species)
      for (const o of m.objects) {
        if (o.kind === 'item') add('items', o.item)
        if (o.kind === 'character') { add('characters', o.sprite); add('trainers', o.trainer?.id); for (const l of o.looks ?? []) add('characters', l.sprite) }
        for (const [w, i] of asks(o.showIf)) add(w, i)
        // Buildings come with the place they stand in; neighbouring places don't.
        if (o.kind === 'door' && o.to && pack.maps![o.to.map]?.indoor) add('maps', o.to.map)
        if ('script' in o) for (const [w, i] of wants(o.script)) add(w, i)
        if (o.kind === 'character') add('items', o.patch?.item)
      }
    }
    if (k === 'clips') for (const x of pack.clips![id].sounds) add('audio', x)
    if (k === 'events') for (const [w, i] of wants(pack.events![id].script)) add(w, i)
  }
  for (const k of KINDS) for (const id of picks[k] ?? []) add(k, id)
  return out
}

/** The map as it can be in this game: links to places that aren't here are left open. */
function linked(m: GameMap, maps: Table): GameMap {
  const { dive, surface, hole, ...rest } = m, below = Object.fromEntries(Object.entries({ dive, surface, hole }).filter(([, b]) => b && maps[b.map]).map(([k, b]) => [k, b!.also ? { ...b!, also: b!.also.filter((x) => maps[x.map]) } : b]))
  return { ...rest, ...below, connections: joinUp(joins(m).filter((c) => maps[c.map])), objects: m.objects.map((o) => (o.kind === 'door' && o.to && !maps[o.to.map] ? { ...o, to: null } : o)) }
}
/** Joins places up again when both ends have arrived, without touching links the maker made. */
function rejoin(m: GameMap, from: GameMap, maps: Table, fresh: Set<string>): GameMap {
  const mine = joins(m), more = joins(from).filter((c) => fresh.has(c.map) && maps[c.map] && !mine.some((x) => x.edge === c.edge && (x.map === c.map || !joins(from).some((y) => y.edge === x.edge && y.map === x.map))))
  const connections = more.length ? joinUp([...mine, ...more]) : m.connections
  let same = !more.length
  const objects = m.objects.map((o) => {
    const was = o.kind === 'door' && !o.to ? from.objects.find((x) => x.id === o.id) : undefined
    if (was?.kind !== 'door' || !was.to || !fresh.has(was.to.map)) return o
    same = false
    return { ...o, to: was.to }
  }) as GameMap['objects']
  const below: Partial<GameMap> = {}
  for (const k of ['dive', 'surface', 'hole'] as const) { const b = from[k]; if (!m[k] && b && fresh.has(b.map) && maps[b.map]) { below[k] = b; same = false } }
  return same ? m : { ...m, ...below, connections, objects }
}
/** All assets. Maps are left for people to choose: there are hundreds, and they'd swamp a game. What only maps use waits for them. */
export const everything = (pack: Pack): Picks => Object.fromEntries(KINDS.filter((k) => k !== 'maps' && k !== 'events' && ((k !== 'tilesets' && k !== 'audio') || !Object.keys(pack.maps ?? {}).length)).map((k) => [k, Object.keys(table(pack, k))]))

export interface Change { project: Project; files: [string, Uint8Array][]; added: number; kept: string[] }

/** Copies entries into a project. Anything already there with the same id is left alone. */
export function addFromPack(project: Project, pack: Pack, files: PackFiles, picks: Picks, how: { /** With the original story's scenes. */ story?: boolean; /** New games begin the way the original does. */ begin?: boolean } = {}): Change {
  const story = !!pack.story && (how.story || !!project.packs?.[pack.id]?.story)
  if (story) pack = told(pack)
  const begin = story && how.begin ? pack.story!.start : undefined
  if (begin) picks = { ...picks, maps: [...(picks.maps ?? []), begin.map!], clips: Object.keys(pack.clips ?? {}), events: [...(picks.events ?? []), begin.intro!] }
  if (story && picks.maps) {
    // People who can be called come along with whatever makes them callable.
    const on = new Set<string>()
    const needs = withNeeds(pack, picks), scan = (l: Block[]) => { for (const b of walkBlocks(l)) if (b.t === 'switch' && b.on) on.add(b.id) }
    for (const m of needs.get('maps')!) for (const o of pack.maps![m]?.objects ?? []) if ('script' in o) scan(o.script)
    for (const e of needs.get('events')!) scan(pack.events?.[e]?.script ?? [])
    // One call may lead to the next.
    const calls = new Set<string>()
    for (let n = -1; n < calls.size; ) { n = calls.size; for (const e of Object.values(pack.events ?? {})) if (e.phone?.when && !calls.has(e.id) && on.has(e.phone.when.id)) { calls.add(e.id); scan(e.script) } }
    if (calls.size) picks = { ...picks, events: [...(picks.events ?? []), ...calls] }
  }
  const p = { ...project, credits: [...project.credits], packs: { ...project.packs } }
  const used = new Map<string, string>(), kept: string[] = []
  // A game's first places bring its battle music, unless the maker has chosen some.
  const tunes = [...(picks.maps ?? [])].length ? Object.entries(pack.music ?? {}).filter(([k, id]) => id && pack.audio?.[id] && p.music?.[k as Moment] === undefined) : []
  if (tunes.length) { p.music = { ...Object.fromEntries(tunes), ...p.music }; picks = { ...picks, audio: [...(picks.audio ?? []), ...tunes.map(([, id]) => id!)] } }
  // They also bring what's behind battles.
  const views = [...(picks.maps ?? [])].length ? Object.entries(pack.look?.scenes ?? {}).filter(([k, id]) => pack.art?.[id] && p.look?.scenes?.[k as 'field'] === undefined) : []
  if (views.length) { p.look = { ...p.look, scenes: { ...Object.fromEntries(views), ...p.look?.scenes } }; picks = { ...picks, art: [...(picks.art ?? []), ...views.map(([, id]) => id)] } }
  const use = { name: pack.name, version: pack.version, hash: pack.hash, ...(story ? { story } : {}), added: { ...project.packs?.[pack.id]?.added } }
  let added = 0
  for (const [k, ids] of withNeeds(pack, picks)) {
    if (!ids.size) continue
    const to: Table = { ...table(p, k) }
    for (const id of ids) {
      if (to[id]) { if (!use.added[`${k}/${id}`]) kept.push(to[id].name); continue }
      to[id] = placed(table(pack, k)[id], pack, files, used)
      use.added[`${k}/${id}`] = mark(to[id])
      added++
    }
    if (k === 'maps') {
      const fresh = new Set([...ids].filter((i) => !project.maps[i]))
      for (const i of fresh) { to[i] = linked(to[i], to); use.added[`maps/${i}`] = mark(to[i]) }
      if (fresh.size) for (const i of Object.keys(to)) {
        const from = pack.maps![i], was = use.added[`maps/${i}`]
        if (!from || !was || fresh.has(i)) continue
        const next = rejoin(to[i], from, to, fresh)
        if (next !== to[i]) { if (mark(to[i]) === was) use.added[`maps/${i}`] = mark(next); to[i] = next }
      }
      p.mapOrder = [...p.mapOrder, ...fresh]
      if (!story) settle(p, pack, files, used, [...fresh].map((i) => to[i]), [])
    }
    ;(p as any)[k] = to
  }
  if (story) settle(p, pack, files, used, Object.keys(use.added).filter((k) => k.startsWith('maps/')).map((k) => p.maps[k.slice(5)]).filter(Boolean), Object.values(p.events ?? {}))
  if (begin) {
    p.start = { ...p.start, ...begin }
    p.rules = { ...p.rules, dexAfter: p.rules.dexAfter ?? pack.story!.dexAfter, runAfter: p.rules.runAfter ?? pack.story!.runAfter }
  }
  if (added) { p.packs[pack.id] = use; credit(p, pack) }
  return { project: added ? p : project, files: collect(files, used), added, kept }
}
const collect = (files: PackFiles, used: Map<string, string>) => [...used].map(([to, from]) => [to, files.get(from)!] as [string, Uint8Array])
function credit(p: Project, pack: Pack) {
  const at = p.credits.findIndex((c) => c.from === pack.id)
  const rest = p.credits.filter((c) => c.from !== pack.id)
  rest.splice(at < 0 ? rest.length : at, 0, ...pack.credits.map((c) => ({ ...c, from: pack.id })))
  p.credits = rest
}

/**
 * Has the game got older entries than the library? Mixed versions can't
 * happen: adding from a newer pack is only offered after updating.
 */
export const outdated = (p: Project, pack: { id: string; hash: string }) => !!p.packs?.[pack.id] && p.packs[pack.id].hash !== pack.hash

export interface Update extends Change {
  changed: string[]
  /** In the game, but no longer in the pack; they stay. */
  gone: string[]
}
/** Brings a game's untouched entries up to the pack's version. Edited ones stay as they are. */
export function updateFromPack(project: Project, pack: Pack, files: PackFiles): Update {
  const was = project.packs?.[pack.id]
  const none: Update = { project, files: [], added: 0, kept: [], changed: [], gone: [] }
  if (!was) return none
  if (was.story) pack = told(pack)
  const p = { ...project, credits: [...project.credits], packs: { ...project.packs } }
  const used = new Map<string, string>(), out = { ...none, added: 0 }
  const now: Record<string, string> = {}
  const tables = new Map<Kind, Table>(KINDS.map((k) => [k, { ...table(p, k) }]))
  for (const [key, before] of Object.entries(was.added)) {
    const [k, id] = [key.slice(0, key.indexOf('/')) as Kind, key.slice(key.indexOf('/') + 1)]
    const t = tables.get(k)
    if (!t?.[id]) continue // removed by the maker: don't bring it back
    const label = t[id].name as string
    const fresh = table(pack, k)[id]
    if (!fresh) { out.gone.push(label); now[key] = before; continue }
    if (mark(t[id]) !== before) { out.kept.push(label); now[key] = before; continue }
    const next = k === 'maps' ? linked(placed(fresh, pack, files, used), t) : placed(fresh, pack, files, used)
    if (mark(stripped(next)) !== mark(stripped(t[id]))) out.changed.push(label)
    t[id] = next
    now[key] = mark(next)
  }
  // People may sell or give something this game doesn't have yet.
  const updated = Object.entries(tables.get('maps')!).filter(([id, m]) => now[`maps/${id}`] === mark(m)).map(([, m]) => m as GameMap)
  const calls = Object.entries(tables.get('events')!).filter(([id, e]) => now[`events/${id}`] === mark(e)).map(([, e]) => e as SharedEvent)
  const needed: Partial<Record<Kind, string[]>> = {}
  for (const l of [...updated.flatMap(scripts), ...calls.map((e) => e.script)]) for (const [k, id] of wants(l)) if (id) (needed[k] ??= []).push(id)
  const tuned = [...updated, ...Object.entries(tables.get('trainers')!).filter(([id, t]) => now[`trainers/${id}`] === mark(t)).map(([, t]) => t)].map((x) => x.music).filter(Boolean)
  for (const [k, ids] of withNeeds(pack, { ...needed, audio: [...tuned, ...(needed.audio ?? [])], art: updated.map((m) => m.scene ?? '') })) for (const id of ids) if (!tables.get(k)![id]) { tables.get(k)![id] = placed(table(pack, k)[id], pack, files, used); now[`${k}/${id}`] = mark(tables.get(k)![id]) }
  settle(p, pack, files, used, updated, calls)
  for (const [k, t] of tables) (p as any)[k] = t
  // An evolution may now lead to something this game doesn't have.
  for (const s of Object.values(tables.get('species')!)) for (const e of s.evolutions) if (!tables.get('species')![e.to] && now[`species/${s.id}`]) {
    const [key] = [`species/${s.id}`]
    const next = { ...s, evolutions: s.evolutions.filter((x: { to: string }) => tables.get('species')![x.to]) }
    if (now[key] === mark(s)) now[key] = mark(next)
    tables.get('species')![s.id] = next
    break
  }
  p.packs[pack.id] = { name: pack.name, version: pack.version, hash: pack.hash, ...(was.story ? { story: true } : {}), added: now }
  credit(p, pack)
  return { ...out, project: p, files: collect(files, used) }
}
/** The entry with the version-specific folder taken out of its paths. */
const stripped = (o: unknown) => JSON.parse(JSON.stringify(o).replace(/packs\/[\w-]+-[0-9a-f]{8}\//g, ''))

/** Files under packs/ that nothing points to any more. */
export function leftovers(p: Project, assets: Assets): string[] {
  const text = new Set<string>()
  JSON.stringify(p, (_, v) => { if (typeof v === 'string') text.add(v); return v })
  return [...assets.keys()].filter((k) => k.startsWith('packs/') && !text.has(k))
}

/* ---------------------------------------------------------- your own */

export const MINE = 'mine'
export const emptyPack = (id: string, name: string): Pack => ({ format: 1, id, name, version: '1', hash: '0'.repeat(64), species: {}, characters: {}, trainers: {}, items: {}, moves: {}, tilesets: {}, audio: {}, art: {}, maps: {}, credits: [], notes: [] })

/** Copies one thing from a project into "My assets", with everything it needs. */
export function keep(project: Project, assets: Assets, pack: Pack, files: PackFiles, kind: Kind, id: string): { pack: Pack; files: PackFiles } {
  const next: Pack = { ...pack }, out: PackFiles = new Map(files)
  for (const [k, ids] of withNeeds(project as unknown as Pack, { [kind]: [id] })) {
    if (!ids.size) continue
    const t: Table = { ...table(next, k) }
    for (const x of ids) { const o = structuredClone(table(project, k)[x]); t[x] = o; JSON.stringify(o, (_, v) => { if (typeof v === 'string' && assets.has(v)) out.set(v, assets.get(v)!); return v }) }
    ;(next as any)[k] = t
  }
  // Credit for borrowed art follows it.
  for (const c of project.credits) if (c.from && !next.credits.some((x) => x.what === c.what && x.who === c.who)) next.credits = [...next.credits, { what: c.what, who: c.who }]
  return { pack: next, files: out }
}
