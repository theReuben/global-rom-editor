/** The asset library: packs kept on this computer and usable in every project, offline. */
import { useSyncExternalStore } from 'react'
import bundled from '../../../community/emerald-expansion.json'
import { APPROVED_URL, inUse, readApproved, type Approved } from '../../import/approved'
import { EXPANSION, importExpansion } from '../../import/expansion'
import { addFromPack, emptyPack, keep, MINE, updateFromPack, type Kind, type Picks, type Update } from '../../import/library'
import { hashOf, openPack, savePack, type Pack, type PackFiles, type Source } from '../../import/pack'
import { importRom } from '../../import/rom'
import { zipSource } from '../../import/zip-source'
import { commitProject, putAssets, studio } from '../store'

export interface Card { /** Move animations. */ clips?: number; id: string; name: string; version: string; hash: string; counts: { species: number; characters: number; trainers: number; other: number; maps?: number }; /** It can start a game from its own beginning. */ story?: boolean }
export interface Loaded { pack: Pack; files: PackFiles }

interface Shelf { list(): Promise<Card[]>; load(id: string): Promise<Uint8Array>; save(card: Card, b: Uint8Array): Promise<void>; remove(id: string): Promise<void> }
const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
function browser(): Shelf {
  let db: Promise<IDBDatabase> | undefined
  const open = () => (db ??= new Promise((ok, no) => { const r = indexedDB.open('game-studio-library', 1); r.onupgradeneeded = () => { r.result.createObjectStore('cards', { keyPath: 'id' }); r.result.createObjectStore('packs') }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }))
  const write = async (f: (cards: IDBObjectStore, packs: IDBObjectStore) => void) => { const t = (await open()).transaction(['cards', 'packs'], 'readwrite'); f(t.objectStore('cards'), t.objectStore('packs')); await new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error) }) }
  return {
    list: async () => ask((await open()).transaction('cards').objectStore('cards').getAll()),
    load: async (id) => ask((await open()).transaction('packs').objectStore('packs').get(id)),
    save: (card, b) => write((c, p) => { c.put(card); p.put(b, card.id) }),
    remove: (id) => write((c, p) => { c.delete(id); p.delete(id) }),
  }
}
const api = window.studioDesktop
const shelf: Shelf = api ? { list: () => api.libraryList(), load: (id) => api.libraryLoad(id), save: (c, b) => api.librarySave(c.id, c, b), remove: (id) => api.libraryRemove(id) } : browser()

let cards: Card[] | null = null
const subs = new Set<() => void>()
const put = (c: Card[]) => { cards = c.sort((a, b) => Number(a.id === MINE) - Number(b.id === MINE) || a.name.localeCompare(b.name)); subs.forEach((f) => f()) }
const refresh = () => shelf.list().then(put, () => put([]))
export function useLibrary(): Card[] | null {
  return useSyncExternalStore((f) => { subs.add(f); if (!cards) void refresh(); return () => { subs.delete(f) } }, () => cards)
}

let held: Loaded | null = null
export async function loadPack(id: string): Promise<Loaded> {
  if (held?.pack.id === id) return held
  const b = await shelf.load(id)
  if (!b) throw new Error('This pack is no longer in your library.')
  return (held = openPack(b))
}
async function store(x: Loaded) {
  const n = (o: object | undefined) => Object.keys(o ?? {}).length, p = x.pack
  await shelf.save({ id: p.id, name: p.name, version: p.version, hash: p.hash, story: !!p.story?.start, clips: n(p.clips), counts: { species: n(p.species), characters: Object.values(p.characters).filter((c) => !c.id.startsWith('mon-')).length, trainers: n(p.trainers), maps: n(p.maps), other: n(p.items) + n(p.moves) + n(p.tilesets) + n(p.audio) } }, savePack(p, x.files))
  held = x
  await refresh()
}
export async function removePack(id: string) { await shelf.remove(id); if (held?.pack.id === id) held = null; await refresh() }

/* ------------------------------------------------------- projects */

export function addToProject(x: Loaded, picks: Picks, how?: Parameters<typeof addFromPack>[4]): { added: number; kept: string[] } {
  const c = addFromPack(studio().project, x.pack, x.files, picks, how)
  if (c.added) { putAssets(c.files); commitProject(`Add from ${x.pack.name}`, c.project) }
  return c
}
export const planUpdate = (x: Loaded): Update => updateFromPack(studio().project, x.pack, x.files)
export function applyUpdate(x: Loaded, u: Update) { putAssets(u.files); commitProject(`Update to ${x.pack.name} ${x.pack.version}`, u.project) }

export async function keepInLibrary(kind: Kind, id: string) {
  const s = studio()
  const old = cards?.some((c) => c.id === MINE) || (await shelf.list()).some((c) => c.id === MINE) ? await loadPack(MINE) : { pack: emptyPack(MINE, 'My assets'), files: new Map() }
  const next = keep(s.project, s.assets, old.pack, old.files, kind, id)
  next.pack.hash = await hashOf([...next.files, ['pack.json', new TextEncoder().encode(JSON.stringify({ ...next.pack, hash: '' }))]])
  await store(next)
}

/* ---------------------------------------------- emerald-expansion */

type Say = (text: string, done?: number) => void
export const bundledVersion = inUse(readApproved(bundled)!)
/** The approved version, freshly read when online. */
export async function approvedVersion(): Promise<{ version: Approved; fresh: boolean }> {
  try {
    const raw = api ? await api.approved() : await fetch(APPROVED_URL, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null))
    const f = readApproved(raw)
    if (f) return { version: inUse(f), fresh: true }
  } catch { /* offline: use the copy that came with the studio */ }
  return { version: bundledVersion, fresh: false }
}
export async function downloadExpansion(a: Approved, say: Say): Promise<Loaded> {
  if (!api) throw new Error('Downloading here needs the desktop version of this studio.')
  say('Downloading…', 0)
  const off = api.onProgress((t) => say(t, Number(/(\d+)%/.exec(t)?.[1] ?? 0) / 100))
  let zip: Uint8Array
  try { zip = await api.downloadExpansion(a) } finally { off() }
  return bringIn(await unzip(zip, say), say)
}
async function unzip(b: Uint8Array, say: Say) { say('Unpacking…'); await new Promise((r) => setTimeout(r, 50)); return zipSource(b) }
export async function bringIn(src: Source, say: Say): Promise<Loaded> {
  const r = await importExpansion(src, (t, d) => say(`${t}…`, d))
  await store(r)
  return r
}
/** Reads a game file. It stays on this computer; only what was read goes in the library. */
export async function bringInRom(file: File, say: Say): Promise<Loaded> {
  if (/\.(zip|7z|rar)$/i.test(file.name)) throw new Error('Unpack this first, then choose the .gba file inside.')
  if (file.size > 64 << 20) throw new Error('This file is too big to be a Game Boy Advance ROM.')
  const r = await importRom(new Uint8Array(await file.arrayBuffer()), file.name, (t, d) => say(`${t}…`, d))
  await store(r)
  return r
}
/** A chosen folder, or a ZIP. */
export async function sourceFrom(files: File[], say: Say): Promise<Source> {
  const zip = files.length <= 2 ? files.find((f) => /\.zip$/i.test(f.name)) : undefined
  if (zip) return unzip(new Uint8Array(await zip.arrayBuffer()), say)
  const map = new Map(files.map((f) => [f.webkitRelativePath || f.name, f]))
  return { list: () => [...map.keys()], read: async (p) => { const f = map.get(p); return f ? new Uint8Array(await f.arrayBuffer()) : null } }
}
/** Files inside a dropped folder, skipping the bulky parts that aren't needed. */
export async function droppedFiles(items: DataTransferItemList): Promise<File[]> {
  const out: File[] = []
  const walk = async (e: FileSystemEntry, path: string): Promise<void> => {
    const full = path + e.name
    if (e.isFile) { const f = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)); Object.defineProperty(f, 'webkitRelativePath', { value: full }); out.push(f); return }
    // Only at the top: src/data and data/maps are needed.
    if (path.split('/').length === 2 && /^(\.git|build|tools|test|node_modules)$/.test(e.name)) return
    const r = (e as FileSystemDirectoryEntry).createReader()
    for (;;) { const batch = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!batch.length) break; await Promise.all(batch.map((x) => walk(x, `${full}/`))) }
  }
  await Promise.all([...items].map((i) => i.webkitGetAsEntry()).filter((e): e is FileSystemEntry => !!e).map((e) => walk(e, '')))
  return out
}
export { EXPANSION }
