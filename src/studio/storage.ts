/** Where projects live: folders on disk in the desktop app, IndexedDB in a browser. */
import type { Assets, Project } from '../engine/project'
import type { Approved } from '../import/approved'
import { upgradeProject } from '../engine/pack'

export interface ProjectInfo { id: string; title: string; updated: number; where?: string }
export interface Storage {
  list(): Promise<ProjectInfo[]>
  load(id: string): Promise<{ project: Project; assets: Assets }>
  /** `changed` holds new files, with null for deleted ones. */
  save(p: Project, changed: Map<string, Uint8Array | null>): Promise<void>
  remove(id: string): Promise<void>
}

export interface ExportJob { target: string; pack: Uint8Array; title: string; id: string }
export interface DesktopApi {
  platform: string
  list(): Promise<ProjectInfo[]>
  load(id: string): Promise<{ json: string; assets: [string, Uint8Array][] }>
  save(id: string, title: string, json: string, changed: [string, Uint8Array | null][]): Promise<void>
  remove(id: string): Promise<void>
  reveal(id: string): Promise<void>
  /** Runtime targets, and whether each is already on this computer. */
  targets(): Promise<{ id: string; label: string; ready: boolean }[]>
  exportGame(job: ExportJob): Promise<{ path: string } | { cancelled: true }>
  onProgress(f: (text: string) => void): () => void
  onClosing(f: () => Promise<boolean>): void
  showFile(path: string): void
  libraryList(): Promise<any[]>
  libraryLoad(id: string): Promise<Uint8Array>
  librarySave(id: string, card: object, bytes: Uint8Array): Promise<void>
  libraryRemove(id: string): Promise<void>
  /** The approved emerald-expansion version file, as published. */
  approved(): Promise<unknown>
  /** Downloads that version's ZIP and checks it. */
  downloadExpansion(a: Approved): Promise<Uint8Array>
}
declare global { interface Window { studioDesktop?: DesktopApi } }

const desktop = (api: DesktopApi): Storage => ({
  list: () => api.list(),
  async load(id) {
    const r = await api.load(id)
    return { project: upgradeProject(JSON.parse(r.json)), assets: new Map(r.assets) }
  },
  save: (p, changed) => api.save(p.id, p.title, JSON.stringify(p, null, 1), [...changed]),
  remove: (id) => api.remove(id),
})

const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const finished = (t: IDBTransaction) => new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error) })

function browser(): Storage {
  const open = new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('game-studio', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('assets') }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
  const range = (id: string) => IDBKeyRange.bound([id, ''], [id, '\uffff'])
  return {
    async list() {
      const all = await ask((await open).transaction('projects').objectStore('projects').getAll())
      return all.map(({ id, title, updated }) => ({ id, title, updated })).sort((a, b) => b.updated - a.updated)
    },
    async load(id) {
      const t = (await open).transaction(['projects', 'assets'])
      const row = ask(t.objectStore('projects').get(id)), store = t.objectStore('assets')
      const [keys, vals] = [ask(store.getAllKeys(range(id))), ask(store.getAll(range(id)))]
      const r = await row
      if (!r) throw new Error('This project no longer exists.')
      const v = await vals
      return { project: upgradeProject(r.project), assets: new Map((await keys).map((k, i) => [(k as string[])[1], v[i]])) }
    },
    async save(p, changed) {
      const t = (await open).transaction(['projects', 'assets'], 'readwrite')
      t.objectStore('projects').put({ id: p.id, title: p.title, updated: Date.now(), project: p })
      for (const [k, v] of changed) if (v) t.objectStore('assets').put(v, [p.id, k]); else t.objectStore('assets').delete([p.id, k])
      await finished(t)
    },
    async remove(id) {
      const t = (await open).transaction(['projects', 'assets'], 'readwrite')
      t.objectStore('projects').delete(id)
      t.objectStore('assets').delete(range(id))
      await finished(t)
    },
  }
}
export const storage: Storage = window.studioDesktop ? desktop(window.studioDesktop) : browser()
