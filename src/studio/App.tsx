import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { packProject, unpackProject } from '../engine/pack'
import { checkProject, type Assets, type Project } from '../engine/project'
import { blankProject, starterProject } from '../starter'
import { starterAssets } from '../starter/files'
import { AssetsTab } from './assets/AssetsTab'
import { ItemsTab, MovesTab, PokemonTab, TrainersTab } from './database/Database'
import { download, ExportDialog, fileName } from './ExportDialog'
import { Downloads } from './Downloads'
import { Guide, markGuide, startGuide, useGuide } from './Guide'
import { MapsTab } from './maps/MapsTab'
import { playFrom, useTest } from './play'
import { StoryTab } from './Story'
import { SettingsTab } from './Settings'
import { storage, type ProjectInfo } from './storage'
import { closeProject, flush, go, openMap, openProject, redo, studio, undo, useOpen, useStudio, type Tab } from './store'
import { TestWindow } from './TestWindow'
import { addFromPack, byJourney, mainland, everything, MINE } from '../import/library'
import { GetExpansion, GetRom } from './library/Library'
import { EXPANSION, loadPack, useLibrary } from './library/store'
import { Button, Check, Dialog, Field, FileButton, Icon, IconButton, toast, Toasts, useDrop } from './ui'

const TABS: { id: Tab; name: string; icon: string }[] = [
  { id: 'maps', name: 'Maps', icon: 'map' }, { id: 'pokemon', name: 'Pokémon', icon: 'paw' }, { id: 'trainers', name: 'Trainers', icon: 'users' }, { id: 'items', name: 'Items', icon: 'bag' },
  { id: 'moves', name: 'Moves', icon: 'zap' }, { id: 'story', name: 'Story', icon: 'flag' }, { id: 'assets', name: 'Assets', icon: 'image' }, { id: 'settings', name: 'Settings', icon: 'gear' },
]
const VIEW = { maps: MapsTab, pokemon: PokemonTab, trainers: TrainersTab, items: ItemsTab, moves: MovesTab, story: StoryTab, assets: AssetsTab, settings: SettingsTab }

export function App() { return <>{useOpen() ? <Editor /> : <Welcome />}<Toasts /></> }

function Editor() {
  const p = useStudio((s) => s.project), assets = useStudio((s) => s.assets), tab = useStudio((s) => s.tab), save = useStudio((s) => s.save)
  const past = useStudio((s) => s.past), future = useStudio((s) => s.future)
  const testing = useTest() !== null
  const [panel, setPanel] = useState<'export' | 'problems' | null>(null)
  const guide = useGuide(p.id)
  useEffect(() => { if (panel === 'export') markGuide(p.id, { shared: true }) }, [panel, p.id])
  const problems = useMemo(() => checkProject(p, assets), [p, assets])
  const errors = problems.filter((x) => x.severity === 'error').length
  const start = () => { if (!p.maps[p.start.map]) return setPanel('problems'); playFrom() }
  useEffect(() => { document.title = `${p.title} — Game studio` }, [p.title])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (testing) { return }
      if (e.key === 'F5') { e.preventDefault(); return start() }
      if (!(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if (k === 's') { e.preventDefault(); void flush().then(() => toast(studio().save === 'error' ? "Couldn't save." : 'Saved. Your work also saves by itself.')) }
      if (k === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)() }
      if (k === 'y') { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const View = VIEW[tab]
  return <div className="app" {...(testing ? { inert: '' } : {})}>
    <header className="top">
      <IconButton icon="home" label="All projects" onClick={async () => { if (!(await closeProject())) toast("Your last changes couldn't be saved, so the project is still open.", { tone: 'error' }) }} />
      <strong className="title">{p.title}</strong>
      <span className={`save ${save}`} role="status">{save === 'saved' ? 'Saved' : save === 'error' ? <>Not saved <button type="button" className="link" onClick={() => void flush()}>Try again</button></> : 'Saving…'}</span>
      <span className="spring" />
      <IconButton icon="undo" label={past.length ? `Undo: ${past[past.length - 1].label} (Ctrl+Z)` : 'Nothing to undo'} disabled={!past.length} onClick={undo} />
      <IconButton icon="redo" label={future.length ? `Redo: ${future[future.length - 1].label} (Ctrl+Y)` : 'Nothing to redo'} disabled={!future.length} onClick={redo} />
      {problems.length > 0 && <Button small look="quiet" icon="warn" className={errors ? 'bad' : ''} onClick={() => setPanel('problems')}>{problems.length} {problems.length === 1 ? 'problem' : 'problems'}</Button>}
      {guide?.shut && <Button small look="quiet" onClick={() => markGuide(p.id, { shut: false })}>Guide</Button>}
      <Button look="primary" icon="play" title="F5" data-g="play" onClick={start}>Play</Button>
      <Button icon="export" data-g="export" onClick={() => setPanel('export')}>Export</Button>
    </header>
    <nav className="nav" aria-label="Sections">{TABS.map((t) => <button key={t.id} type="button" data-g={`nav-${t.id}`} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}><Icon name={t.icon} size={21} /><span>{t.name}</span></button>)}</nav>
    <div className="view"><View /></div>
    <Guide />
    {panel === 'export' && <ExportDialog onClose={() => setPanel(null)} onProblems={() => setPanel('problems')} />}
    {panel === 'problems' && <Dialog title="Problems" onClose={() => setPanel(null)}>{problems.length ? <ul className="problems">{problems.slice(0, 200).map((x, i) => <li key={i} className={x.severity}><Icon name="warn" /><span>{x.text}</span>{x.map && <Button small onClick={() => { setPanel(null); openMap(x.map!, x.object) }}>Show</Button>}</li>)}</ul> : <p>Everything looks good.</p>}</Dialog>}
    <TestPortal />
  </div>
}
const TestPortal = () => createPortal(<TestWindow />, document.body)

function Welcome() {
  const [list, setList] = useState<ProjectInfo[] | null>(null)
  const [making, setMaking] = useState(false)
  const [removing, setRemoving] = useState<ProjectInfo | null>(null)
  const load = () => storage.list().then(setList, (e) => { setList([]); toast(`Couldn't read your projects: ${e.message}`, { tone: 'error' }) })
  useEffect(() => { document.title = 'Game studio'; void load() }, [])
  const open = async (id: string) => { try { const r = await storage.load(id); openProject(r.project, r.assets) } catch (e) { toast((e as Error).message, { tone: 'error' }) } }
  const importFile = async (f: { bytes: Uint8Array }[]) => {
    try {
      const { project, assets } = unpackProject(f[0].bytes)
      // Opening the same file twice makes a copy instead of overwriting work.
      if (list?.some((x) => x.id === project.id)) { project.id = Math.random().toString(36).slice(2, 10); project.title += ' (copy)' }
      openProject(project, assets, true)
    } catch (e) { toast((e as Error).message, { tone: 'error' }) }
  }
  const learn = async () => { try { const p = blankProject('My first game'); startGuide(p.id); openProject(p, await starterAssets(), true) } catch (e) { toast((e as Error).message, { tone: 'error' }) } }
  const { over, props } = useDrop(importFile)
  const backup = async (x: ProjectInfo) => { try { const r = await storage.load(x.id); download(`${fileName(x.title)}.gamestudio`, packProject(r.project, r.assets)) } catch (e) { toast((e as Error).message, { tone: 'error' }) } }
  return <main className={`welcome ${over ? 'over' : ''}`} {...props}>
    <header><h1>Make your own Pokémon-style game</h1><p>Build maps, creatures and stories by dragging things into place. Everything stays on this computer.</p>
      {list?.length === 0 && <button type="button" className="learn" onClick={learn}><strong>New here? Make your first game step by step</strong><small>A guide points at what to press. Takes about ten minutes, with nothing to download.</small></button>}
      <div className="row"><Button look={list?.length === 0 ? undefined : 'primary'} icon="plus" onClick={() => setMaking(true)}>New game</Button>{list && list.length > 0 && <Button onClick={learn}>Step-by-step guide</Button>}<FileButton icon="folder" label="Open project file" accept=".gamestudio,.zip" onFiles={importFile} /></div></header>
    {list && list.length > 0 && <section><h2>Your games</h2><ul className="projects">{list.map((x) => <li key={x.id}><button type="button" className="proj" onClick={() => open(x.id)}><strong>{x.title}</strong><small>{when(x.updated)}</small></button><IconButton icon="export" label={`Save a copy of ${x.title}`} onClick={() => backup(x)} />{window.studioDesktop && <IconButton icon="folder" label={`Show files of ${x.title}`} onClick={() => window.studioDesktop!.reveal(x.id)} />}<IconButton icon="trash" label={`Delete ${x.title}`} onClick={() => setRemoving(x)} /></li>)}</ul></section>}
    <Downloads />
    <footer><a href="./rom.html">Edit an existing ROM file instead</a></footer>
    {making && <NewGame onClose={() => setMaking(false)} />}
    {removing && <Dialog title={`Delete ${removing.title}?`} size="small" onClose={() => setRemoving(null)} actions={<><Button onClick={() => setRemoving(null)}>Keep it</Button><Button look="danger" onClick={async () => { const x = removing; setRemoving(null); try { await storage.remove(x.id) } catch (e) { toast((e as Error).message, { tone: 'error' }) } void load() }}>Delete game</Button></>}><p>This deletes the whole project from this computer. It can't be undone.</p></Dialog>}
  </main>
}
const when = (t: number) => { const d = Math.round((Date.now() - t) / 60000); return d < 1 ? 'Just now' : d < 60 ? `${d} min ago` : d < 1440 ? `${Math.round(d / 60)} h ago` : new Date(t).toLocaleDateString() }

function NewGame({ onClose }: { onClose: () => void }) {
  const packs = useLibrary()?.filter((c) => c.id !== MINE) ?? [], [use, setUse] = useState<string[]>([]), [getting, setGetting] = useState(false), [rom, setRom] = useState(false)
  const [title, setTitle] = useState(''), [picked, setKind] = useState('starter'), stories = packs.filter((c) => c.story || c.id === EXPANSION), kind = picked.startsWith('story:') && !stories.some((c) => `story:${c.id}` === picked) ? 'starter' : picked, [busy, setBusy] = useState(false)
  const make = async () => {
    setBusy(true)
    try {
      const name = title.trim() || 'My game'
      let p: Project = kind === 'starter' ? starterProject(name) : blankProject(name)
      const assets: Assets = await starterAssets()
      for (const id of use) { const x = await loadPack(id), r = addFromPack(p, x.pack, x.files, everything(x.pack)); p = r.project; for (const [k, v] of r.files) assets.set(k, v) }
      if (kind.startsWith('story:')) {
        const x = await loadPack(kind.slice(6)), story = x.pack.story?.start
        if (!story) throw new Error(`Your copy of ${x.pack.name} was added before stories were supported. Add it again to get this one.`)
        const [spare] = p.mapOrder, r = addFromPack(p, x.pack, x.files, { maps: mainland(x.pack) }, { story: true, begin: true }), { [spare]: _, ...maps } = r.project.maps
        p = { ...r.project, maps, mapOrder: byJourney({ ...r.project, maps }, r.project.start.map).filter((m) => m !== spare) }
        for (const [k, v] of r.files) assets.set(k, v)
      }
      openProject(p, assets, true)
    } catch (e) { setBusy(false); toast((e as Error).message, { tone: 'error' }) }
  }
  return <Dialog title="New game" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button look="primary" disabled={busy} onClick={make}>{busy ? 'Creating…' : 'Create game'}</Button></>}>{getting && <GetExpansion onClose={() => setGetting(false)} onDone={() => setUse((u) => [...new Set([...u, EXPANSION])])} />}{rom && <GetRom onClose={() => setRom(false)} onDone={(id) => { setUse((u) => [...new Set([...u, id])]); setKind(`story:${id}`) }} />}<form onSubmit={(e) => { e.preventDefault(); void make() }}>
    <Field label="Title">{(id) => <input id={id} type="text" autoFocus maxLength={40} placeholder="My game" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
    <div className="choices" role="group" aria-label="Start with"><button type="button" aria-pressed={kind === 'starter'} onClick={() => setKind('starter')}><strong>Small example game</strong><small>A village, a route, wild Pokémon and a rival, ready to change</small></button><button type="button" aria-pressed={kind === 'blank'} onClick={() => setKind('blank')}><strong>Empty map</strong><small>One grassy map and all the starter art</small></button>{stories.map((c) => <button key={c.id} type="button" aria-pressed={kind === `story:${c.id}`} onClick={() => { setKind(`story:${c.id}`); if (c.id !== EXPANSION) setUse((u) => [...new Set([...u, c.id])]) }}><strong>{c.id === EXPANSION ? 'Hoenn' : c.name}, with its story</strong><small>{c.id === EXPANSION ? 'Every place and scene from emerald-expansion, ready to change' : 'The whole game from your ROM, ready to change'}</small></button>)}</div>
    <fieldset className="group"><legend>Pokémon and characters</legend>
      {packs.map((c) => <Check key={c.id} label={`Include everything from ${c.name}`} hint={`${c.counts.species.toLocaleString()} Pokémon, ${c.counts.characters} characters and ${c.counts.trainers} trainers. You can also pick just some later.`} checked={use.includes(c.id)} onChange={(v) => setUse(v ? [...use, c.id] : use.filter((x) => x !== c.id))} />)}
      {!packs.some((c) => c.id === EXPANSION) && <><Button icon="import" onClick={() => setGetting(true)}>Add emerald-expansion assets</Button><p className="hint">Optional. Pokémon from every generation, from a free community project.</p></>}
      <Button icon="import" onClick={() => setRom(true)}>Import from a ROM</Button><p className="hint">To make a hack of a Game Boy Advance game, import it, then choose it above.</p></fieldset>
    <button type="submit" hidden /></form></Dialog>
}
