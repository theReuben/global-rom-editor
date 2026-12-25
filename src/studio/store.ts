/** The open project, its undo history and autosave. */
import { enableMapSet, produce, setAutoFreeze } from 'immer'
import { useSyncExternalStore } from 'react'
import { leftovers } from '../import/library'
import type { Assets, GameMap, Project } from '../engine/project'
import { storage } from './storage'

enableMapSet()
// Projects are shared by reference between history entries, and maps are
// cloned before painting; freezing them on every stroke is wasted work.
setAutoFreeze(false)

export type Tab = 'maps' | 'pokemon' | 'trainers' | 'items' | 'moves' | 'story' | 'assets' | 'settings'
export type Selection = { map: string; object: string } | null

interface Step { label: string; project: Project; key: string }
export interface Studio {
  project: Project
  assets: Assets
  /** Bumped when a picture is replaced, so thumbnails redraw. */
  assetRev: number
  past: Step[]
  future: Step[]
  save: 'saved' | 'pending' | 'saving' | 'error'
  tab: Tab
  mapId: string
  selection: Selection
  /** Entry opened in each database tab. */
  focus: Partial<Record<Tab, string>>
}

let state: Studio | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())
const sub = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

export const studio = () => state!
export const onStudio = sub
export const latestStep = (): unknown => state?.past[state.past.length - 1]
export const useOpen = () => useSyncExternalStore(sub, () => state !== null)
export function useStudio<T>(pick: (s: Studio) => T): T { return useSyncExternalStore(sub, () => pick(state!)) }
export const useProject = () => useStudio((s) => s.project)

function set(over: Partial<Studio>) { state = { ...state!, ...over }; emit() }

export function openProject(project: Project, assets: Assets, isNew = false) {
  state = {
    project, assets, assetRev: 0, past: [], future: [], save: isNew ? 'pending' : 'saved', tab: 'maps',
    mapId: project.maps[project.start.map] && !isNew ? project.start.map : (project.mapOrder.find((m) => !project.maps[m].indoor) ?? project.mapOrder[0]), selection: null, focus: {},
  }
  if (!isNew) { const old = leftovers(project, assets); for (const k of old) { assets.delete(k); dirty.set(k, null) } if (old.length) { state.save = 'pending'; schedule() } }
  if (isNew) { for (const [k, v] of assets) dirty.set(k, v); schedule() }
  emit()
}
export async function closeProject() { await flush(); if (state?.save === 'error') return false; state = null; dirty.clear(); emit(); return true }

const HISTORY = 200
/**
 * Applies a change as one undo step. Changes in a row with the same `key`
 * (one brush stroke, typing in one box) fold into a single step.
 */
export function edit(label: string, fn: (p: Project) => void, key = '') {
  commit(label, produce(state!.project, (d) => { fn(d as Project) }), key)
}
function commit(label: string, project: Project, key: string) {
  const s = state!
  if (project === s.project) return
  const top = s.past[s.past.length - 1]
  const fold = key !== '' && top?.key === key && s.future.length === 0
  set({ project, future: [], save: 'pending', past: fold ? s.past : [...s.past.slice(-HISTORY), { label, project: s.project, key }] })
  schedule()
}
/** Swaps in a project built elsewhere, as one undo step. */
export const commitProject = (label: string, p: Project) => commit(label, p, '')
/** Fast path for painting: works on a private copy of one map. */
export function editMap(label: string, id: string, fn: (m: GameMap, p: Project) => void, key = '') {
  const p = state!.project
  const m = structuredClone(p.maps[id])
  fn(m, p)
  commit(label, { ...p, maps: { ...p.maps, [id]: m } }, key)
}
/** Ends a run of folded changes. */
export function sealHistory() { const top = state?.past[state.past.length - 1]; if (top) top.key = '' }

function travel(from: 'past' | 'future') {
  const s = state!
  const to = from === 'past' ? 'future' : 'past'
  const step = s[from][s[from].length - 1]
  if (!step) return null
  const project = step.project
  set({
    project, save: 'pending', [from]: s[from].slice(0, -1), [to]: [...s[to], { label: step.label, project: s.project, key: '' }],
    mapId: project.maps[s.mapId] ? s.mapId : project.mapOrder[0],
    selection: s.selection && project.maps[s.selection.map]?.objects.some((o) => o.id === s.selection!.object) ? s.selection : null,
  })
  schedule()
  return step.label
}
export const undo = () => travel('past')
export const redo = () => travel('future')

export function putAssets(files: Iterable<[string, Uint8Array]>) {
  const assets = new Map(state!.assets)
  for (const [k, v] of files) { assets.set(k, v); dirty.set(k, v); images.delete(k) }
  set({ assets, assetRev: state!.assetRev + 1, save: 'pending' })
  schedule()
}

export const go = (tab: Tab, focus?: string) => set({ tab, focus: focus ? { ...state!.focus, [tab]: focus } : state!.focus })
export const setFocus = (tab: Tab, id: string) => set({ focus: { ...state!.focus, [tab]: id } })
export const select = (selection: Selection) => set({ selection })
export function openMap(mapId: string, object?: string) { if (state!.project.maps[mapId]) set({ tab: 'maps', mapId, selection: object ? { map: mapId, object } : null }) }

/* ------------------------------------------------------------- autosave */

const dirty = new Map<string, Uint8Array | null>()
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
function schedule() { clearTimeout(timer); timer = setTimeout(() => void flush(), 700) }

export async function flush(): Promise<void> {
  clearTimeout(timer)
  if (running) await running
  if (!state || state.save === 'saved') return
  const { project } = state
  const batch = new Map(dirty)
  dirty.clear()
  set({ save: 'saving' })
  running = storage.save(project, batch).then(
    () => { if (state) { const more = state.project !== project || dirty.size > 0; set({ save: more ? 'pending' : 'saved' }); if (more) schedule() } },
    (e) => { console.error(e); for (const [k, v] of batch) if (!dirty.has(k)) dirty.set(k, v); if (state) set({ save: 'error' }) },
  ).finally(() => { running = null })
  await running
}
if (window.studioDesktop)
  // The desktop window waits for this before it closes.
  window.studioDesktop.onClosing(async () => { await flush(); return !state || state.save === 'saved' || confirm("Your last changes couldn't be saved. Close anyway?") })
else window.addEventListener('beforeunload', (e) => { if (state && state.save !== 'saved') { void flush(); e.preventDefault() } })

/* --------------------------------------------------------------- images */

const images = new Map<string, { bytes: Uint8Array; img: ImageBitmap | null }>()
const redraw = new Set<() => void>()
export function onImage(f: () => void) { redraw.add(f); return () => { redraw.delete(f) } }
/** Decoded picture, or null until it is ready (listeners are told). */
export function image(path: string | undefined): ImageBitmap | null {
  const bytes = path ? state?.assets.get(path) : undefined
  if (!path || !bytes) return null
  const hit = images.get(path)
  if (hit?.bytes === bytes) return hit.img
  const entry: { bytes: Uint8Array; img: ImageBitmap | null } = { bytes, img: null }
  images.set(path, entry)
  void createImageBitmap(new Blob([bytes as BlobPart])).then((b) => { entry.img = b; redraw.forEach((f) => f()) }, () => {})
  return null
}
