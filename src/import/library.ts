/** Moves things between asset packs and projects. Pure data, no UI or storage. */
import { walkBlocks, wildLists, type Assets, type Block, type Edge, type GameMap, type Moment, type Project } from '../engine/project'
import type { Pack, PackFiles } from './pack'

export const KINDS = ['species', 'characters', 'trainers', 'items', 'moves', 'tilesets', 'audio', 'art', 'maps'] as const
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

/** Items a script sells or gives. */
const handed = (script: Block[]): string[] => [...walkBlocks(script)].flatMap((b) => (b.t === 'shop' ? b.items : b.t === 'giveItem' ? [b.item] : []))
/** Names the story switches that maps from a pack rely on. */
function nameSwitches(p: Project, pack: Pack, maps: Iterable<GameMap>) {
  const add: Record<string, string> = {}
  for (const m of maps) for (const o of m.objects) if ('script' in o) for (const b of walkBlocks(o.script)) if (b.t === 'switch' && !p.switches[b.id]) add[b.id] = pack.switches?.[b.id] ?? b.id
  if (Object.keys(add).length) p.switches = { ...p.switches, ...add }
}

/** Adds what the picks can't work without: evolutions, team members, their items and moves. */
export function withNeeds(pack: Pack, picks: Picks): Map<Kind, Set<string>> {
  const out = new Map<Kind, Set<string>>(KINDS.map((k) => [k, new Set<string>()]))
  const parents = new Map<string, string[]>()
  for (const s of Object.values(pack.species)) for (const e of s.evolutions) parents.set(e.to, [...(parents.get(e.to) ?? []), s.id])
  for (const s of Object.values(pack.species)) for (const m of s.mega ?? []) parents.set(m.to, [...(parents.get(m.to) ?? []), s.id])
  const add = (k: Kind, id: string | undefined) => {
    if (!id || out.get(k)!.has(id) || !table(pack, k)[id]) return
    out.get(k)!.add(id)
    if (k === 'species') {
      const s = pack.species[id]
      for (const e of s.evolutions) { add('species', e.to); add('items', e.item); for (const n of e.needs ?? []) { if (n.k === 'hold' || n.k === 'bag') add('items', n.item); if (n.k === 'member') add('species', n.species); if (n.k === 'move') add('moves', n.move) } }
      for (const m of s.mega ?? []) { add('species', m.to); add('items', m.item); add('moves', m.move) }
      for (const x of parents.get(id) ?? []) add('species', x)
      for (const l of s.learnset) add('moves', l.move)
      add('characters', `mon-${id}`)
    }
    if (k === 'trainers') { const t = pack.trainers[id]; for (const m of t.party) { add('species', m.species); add('items', m.item); for (const v of m.moves) add('moves', v) } for (const x of t.items ?? []) add('items', x); if (t.music) add('audio', t.music) }
    if (k === 'items') { const e = pack.items[id].effect; if (e.kind === 'teach') add('moves', e.move) }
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
        if (o.kind === 'character') { add('characters', o.sprite); add('trainers', o.trainer?.id) }
        // Buildings come with the place they stand in; neighbouring places don't.
        if (o.kind === 'door' && o.to && pack.maps![o.to.map]?.indoor) add('maps', o.to.map)
        if ('script' in o) { for (const i of handed(o.script)) add('items', i); for (const b of walkBlocks(o.script)) if (b.t === 'music' || b.t === 'sound') add('audio', b.id) }
      }
    }
  }
  for (const k of KINDS) for (const id of picks[k] ?? []) add(k, id)
  return out
}

/** The map as it can be in this game: links to places that aren't here are left open. */
function linked(m: GameMap, maps: Table): GameMap {
  const { dive, surface, hole, ...rest } = m, below = Object.fromEntries(Object.entries({ dive, surface, hole }).filter(([, b]) => b && maps[b.map]))
  return { ...rest, ...below, connections: Object.fromEntries(Object.entries(m.connections).filter(([, c]) => maps[c.map])), objects: m.objects.map((o) => (o.kind === 'door' && o.to && !maps[o.to.map] ? { ...o, to: null } : o)) }
}
/** Joins places up again when both ends have arrived, without touching links the maker made. */
function rejoin(m: GameMap, from: GameMap, maps: Table, fresh: Set<string>): GameMap {
  const connections = { ...m.connections }
  let same = true
  for (const [e, c] of Object.entries(from.connections)) if (!connections[e as Edge] && fresh.has(c.map) && maps[c.map]) { connections[e as Edge] = c; same = false }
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
export const everything = (pack: Pack): Picks => Object.fromEntries(KINDS.filter((k) => k !== 'maps' && ((k !== 'tilesets' && k !== 'audio') || !Object.keys(pack.maps ?? {}).length)).map((k) => [k, Object.keys(table(pack, k))]))

export interface Change { project: Project; files: [string, Uint8Array][]; added: number; kept: string[] }

/** Copies entries into a project. Anything already there with the same id is left alone. */
export function addFromPack(project: Project, pack: Pack, files: PackFiles, picks: Picks): Change {
  const p = { ...project, credits: [...project.credits], packs: { ...project.packs } }
  const used = new Map<string, string>(), kept: string[] = []
  // A game's first places bring its battle music, unless the maker has chosen some.
  const tunes = [...(picks.maps ?? [])].length ? Object.entries(pack.music ?? {}).filter(([k, id]) => id && pack.audio?.[id] && p.music?.[k as Moment] === undefined) : []
  if (tunes.length) { p.music = { ...Object.fromEntries(tunes), ...p.music }; picks = { ...picks, audio: [...(picks.audio ?? []), ...tunes.map(([, id]) => id!)] } }
  // They also bring what's behind battles.
  const views = [...(picks.maps ?? [])].length ? Object.entries(pack.look?.scenes ?? {}).filter(([k, id]) => pack.art?.[id] && p.look?.scenes?.[k as 'field'] === undefined) : []
  if (views.length) { p.look = { ...p.look, scenes: { ...Object.fromEntries(views), ...p.look?.scenes } }; picks = { ...picks, art: [...(picks.art ?? []), ...views.map(([, id]) => id)] } }
  const use = { name: pack.name, version: pack.version, hash: pack.hash, added: { ...project.packs?.[pack.id]?.added } }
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
      nameSwitches(p, pack, [...fresh].map((i) => to[i]))
    }
    ;(p as any)[k] = to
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
  const updated = Object.entries(tables.get('maps')!).filter(([id, m]) => now[`maps/${id}`] === mark(m)).map(([, m]) => m as GameMap), wanted = updated.flatMap((m) => m.objects.flatMap((o) => ('script' in o ? handed(o.script) : [])))
  const tuned = [...updated, ...Object.entries(tables.get('trainers')!).filter(([id, t]) => now[`trainers/${id}`] === mark(t)).map(([, t]) => t)].map((x) => x.music).filter(Boolean)
  for (const [k, ids] of withNeeds(pack, { items: wanted, audio: tuned, art: updated.map((m) => m.scene ?? '') })) for (const id of ids) if (!tables.get(k)![id]) { tables.get(k)![id] = placed(table(pack, k)[id], pack, files, used); now[`${k}/${id}`] = mark(tables.get(k)![id]) }
  nameSwitches(p, pack, updated)
  for (const [k, t] of tables) (p as any)[k] = t
  // An evolution may now lead to something this game doesn't have.
  for (const s of Object.values(tables.get('species')!)) for (const e of s.evolutions) if (!tables.get('species')![e.to] && now[`species/${s.id}`]) {
    const [key] = [`species/${s.id}`]
    const next = { ...s, evolutions: s.evolutions.filter((x: { to: string }) => tables.get('species')![x.to]) }
    if (now[key] === mark(s)) now[key] = mark(next)
    tables.get('species')![s.id] = next
    break
  }
  p.packs[pack.id] = { name: pack.name, version: pack.version, hash: pack.hash, added: now }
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
