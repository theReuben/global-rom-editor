import { useEffect, useMemo, useRef, useState } from 'react'
import { Sound } from '../../engine/audio'
import { cellSlot, cellTile, LAYERS, type GameMap, type Project } from '../../engine/project'
import { pageUrl, type Approved } from '../../import/approved'
import { everything, mainland, MINE, outdated, table, type Kind, type Update } from '../../import/library'
import { Button, Check, Dialog, Icon, IconButton, toast } from '../ui'
import { openMap, useOpen, useStudio } from '../store'
import { addToProject, applyUpdate, approvedVersion, bringIn, bringInRom, bundledVersion, downloadExpansion, droppedFiles, EXPANSION, keepInLibrary, loadPack, planUpdate, removePack, sourceFrom, useLibrary, type Card, type Loaded } from './store'

const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`
const about = (c: Card) => [c.counts.species && `${c.counts.species.toLocaleString()} Pokémon`, c.counts.characters && count(c.counts.characters, 'character'), c.counts.trainers && count(c.counts.trainers, 'trainer'), c.counts.maps && count(c.counts.maps, 'map'), c.id === MINE && c.counts.other && count(c.counts.other, 'other thing')].filter(Boolean).join(', ')
const said = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
/** Runs something that may fail, and says so if it does. */
const attempt = async (f: () => Promise<unknown>) => { try { await f() } catch (e) { toast(said(e), { tone: 'error' }) } }

/* -------------------------------------------- get emerald-expansion */

export function GetExpansion({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  const [v, setV] = useState<{ version: Approved; fresh: boolean } | null>(null)
  const [busy, setBusy] = useState<{ text: string; done?: number } | null>(null)
  const [got, setGot] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const folder = useRef<HTMLInputElement>(null), zip = useRef<HTMLInputElement>(null)
  const inProject = useOpen(), have = useLibrary()?.find((c) => c.id === EXPANSION)
  useEffect(() => { let on = true; void approvedVersion().then((r) => { if (on) setV(r) }); return () => { on = false } }, [])
  useEffect(() => { const el = folder.current; if (el) (el as any).webkitdirectory = true }, [got, busy])
  const run = async (f: (say: (text: string, done?: number) => void) => Promise<Loaded>) => {
    setError(''); setBusy({ text: 'Starting…' })
    try { setGot(await f((text, done) => setBusy({ text, done }))); onDone?.() } catch (e) { setError(said(e)) } finally { setBusy(null) }
  }
  const take = (files: File[]) => { if (files.length) void run(async (say) => bringIn(await sourceFrom(files, say), say)) }
  const a = v?.version ?? bundledVersion, desktop = !!window.studioDesktop
  if (got) return <Dialog title="Emerald Expansion is in your library" onClose={onClose} actions={<Button look="primary" onClick={onClose}>Done</Button>}>
    <p>Version {got.pack.version}: {Object.keys(got.pack.species).length.toLocaleString()} Pokémon, {Object.values(got.pack.characters).filter((c) => !c.id.startsWith('mon-')).length} characters and {Object.keys(got.pack.trainers).length} trainers.</p>
    <p>You can use them in every project, without the internet. {inProject ? 'Choose what to add from the Assets, Pokémon or Trainers page.' : ''} Credits are added to your game automatically.</p>
    {got.pack.notes.length > 0 && <details><summary>A few things were left out</summary><ul className="notes">{got.pack.notes.map((n) => <li key={n}>{n}</li>)}</ul></details>}
  </Dialog>
  return <Dialog title="Add emerald-expansion assets" onClose={() => { if (!busy) onClose() }}>
    <p>A free community project for Pokémon Emerald, made by the Rom Hacking Hideout (RHH). It adds Pokémon from every generation, with sprites, stats and moves, plus characters and trainers.</p>
    <dl className="facts"><dt>Version</dt><dd>{a.version}{have ? ` (you have ${have.version})` : ''}</dd><dt>Download</dt><dd>{Math.round(a.size / 1e6)} MB</dd><dt>Includes</dt><dd>{a.counts.pokemon.toLocaleString()} Pokémon and forms, {a.counts.characters} characters, {a.counts.trainers.toLocaleString()} trainers{a.counts.maps ? `, ${a.counts.maps} maps` : ''}</dd>
      <dt>Credits</dt><dd>RHH and its contributors. Their names are added to your game's credits. <a href={`https://github.com/rh-hideout/pokeemerald-expansion/blob/${a.commit}/CREDITS.md`} target="_blank" rel="noreferrer">See everyone</a></dd></dl>
    <p className="hint">Pokémon belongs to Nintendo, Creatures Inc. and GAME FREAK. This isn't an official product, and the studio doesn't include these files itself.</p>
    {error && <p className="notice bad" role="alert"><Icon name="warn" /><span>{error}</span></p>}
    {busy ? <div role="status" className="progress"><span>{busy.text}</span><progress value={busy.done} max={1} aria-label="Progress" /></div> : <>
      {desktop ? <Button look="primary" icon="import" onClick={() => run((say) => downloadExpansion(a, say))}>Download and add</Button>
        : <p className="notice"><span>In the browser, <a href={`https://codeload.github.com/rh-hideout/pokeemerald-expansion/zip/${a.commit}`}>download the ZIP</a> first, then choose it below. The desktop version does this for you.</span></p>}
      <div className={`dropzone slim ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const items = e.dataTransfer.items; void droppedFiles(items).then(take, (x) => setError(said(x))) }}>
        <p>{desktop ? 'Already have a copy, or no internet?' : 'Drop the ZIP here'}</p><Button small icon="folder" onClick={() => folder.current!.click()}>Choose a folder</Button><Button small onClick={() => zip.current!.click()}>Choose a ZIP</Button></div>
      <input ref={folder} type="file" hidden aria-label="Folder" onChange={(e) => { const f = [...(e.target.files ?? [])]; take(f) }} /><input ref={zip} type="file" hidden accept=".zip" aria-label="ZIP" onChange={(e) => { const f = [...(e.target.files ?? [])]; take(f) }} />
      <p className="hint"><a href={pageUrl(a)} target="_blank" rel="noreferrer">What's in version {a.version}</a></p></>}
  </Dialog>
}

/* --------------------------------------------------- read a ROM */

export function GetRom({ onClose, onDone }: { onClose: () => void; onDone?: (id: string) => void }) {
  const [busy, setBusy] = useState<{ text: string; done?: number } | null>(null), [got, setGot] = useState<Loaded | null>(null)
  const [error, setError] = useState(''), [over, setOver] = useState(false), file = useRef<HTMLInputElement>(null), inProject = useOpen()
  const take = async (f: File | undefined) => {
    if (!f) return
    setError(''); setBusy({ text: 'Starting…' })
    try { const x = await bringInRom(f, (text, done) => setBusy({ text, done })); setGot(x); onDone?.(x.pack.id) } catch (e) { setError(said(e)) } finally { setBusy(null) }
  }
  if (got) {
    const n = (o?: object) => Object.keys(o ?? {}).length, p = got.pack
    return <Dialog title={`${p.name} is in your library`} onClose={onClose} actions={<Button look="primary" onClick={onClose}>Done</Button>}>
      <p>{[count(n(p.species), 'Pokémon', 'Pokémon'), count(Object.keys(p.characters).filter((c) => !c.startsWith('mon-')).length, 'character'), count(n(p.trainers), 'trainer'), count(n(p.maps), 'map')].join(', ')}.</p>
      <p>You can use them in every project, without the internet. {inProject ? 'Choose what to add from the Maps, Assets, Pokémon or Trainers page.' : 'Once your game is open, add maps with "Add from library" on the Maps page.'}</p>
      {p.notes.length > 0 && <details><summary>A few things were left out</summary><ul className="notes">{p.notes.map((t) => <li key={t}>{t}</li>)}</ul></details>}
    </Dialog>
  }
  return <Dialog title="Import from a ROM" onClose={() => { if (!busy) onClose() }}>
    <p>Bring in the Pokémon, characters, trainers, items and maps from a Game Boy Advance game or ROM hack you have. Then build on them here, and export your game as an app.</p>
    <dl className="facts"><dt>Works with</dt><dd>Ruby, Sapphire, Emerald, FireRed, LeafGreen, and many hacks of them</dd><dt>Not included</dt><dd>Custom game code, menus and move animations</dd><dt>Privacy</dt><dd>The file is read on this computer and never uploaded or changed</dd></dl>
    <p className="hint">Use a copy you're allowed to have. Pokémon belongs to Nintendo, Creatures Inc. and GAME FREAK, so think about that before sharing a game made with these.</p>
    {error && <p className="notice bad" role="alert"><Icon name="warn" /><span>{error}</span></p>}
    {busy ? <div role="status" className="progress"><span>{busy.text}</span><progress value={busy.done} max={1} aria-label="Progress" /></div> :
      <div className={`dropzone slim ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); void take(e.dataTransfer.files[0]) }}>
        <p>Drop a .gba file here</p><Button small look="primary" icon="folder" onClick={() => file.current!.click()}>Choose a ROM</Button></div>}
    <input ref={file} type="file" hidden accept=".gba,.bin,.agb" aria-label="ROM" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void take(f) }} />
  </Dialog>
}

/* ---------------------------------------------------- choose things */

const TABS: { id: Kind; name: string }[] = [{ id: 'species', name: 'Pokémon' }, { id: 'characters', name: 'Characters' }, { id: 'trainers', name: 'Trainers' }, { id: 'items', name: 'Items' }, { id: 'moves', name: 'Moves' }, { id: 'abilities', name: 'Abilities' }, { id: 'tilesets', name: 'Tilesets' }, { id: 'audio', name: 'Audio' }, { id: 'art', name: 'Screens' }, { id: 'clips', name: 'Move animations' }, { id: 'maps', name: 'Maps' }]
const CELL = 92
/** Towns and routes first, then caves, then rooms. */
const place = (o: Partial<GameMap>) => (!o.connections ? 0 : Object.keys(o.connections).length ? 0 : o.indoor ? 2 : 1)

/** A picture from a pack rather than from the open project. */
function PackPic({ x, path, w, h, size }: { x: Loaded; path?: string; w?: number; h?: number; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let on = true
    const b = path && x.files.get(path)
    if (b) void createImageBitmap(new Blob([b as BlobPart])).then((img) => {
      const c = ref.current
      if (!on || !c) return
      const sw = w ?? img.width, sh = h ?? (img.height === img.width * 2 ? img.width : Math.min(img.height, img.width * 2)), k = Math.max(1, Math.floor((size * devicePixelRatio) / Math.max(sw, sh)))
      c.width = sw * k; c.height = sh * k
      const g = c.getContext('2d')!
      g.imageSmoothingEnabled = false
      g.drawImage(img, 0, 0, sw, sh, 0, 0, sw * k, sh * k)
      img.close()
    }, () => {})
    return () => { on = false }
  }, [x, path, w, h, size])
  return <canvas ref={ref} className="pic" width={1} height={1} style={{ maxWidth: size, maxHeight: size }} aria-hidden="true" />
}
const sheets = new WeakMap<Uint8Array, Promise<ImageBitmap>>()
/** A small view of a whole map. */
function MapPic({ x, m, size }: { x: Loaded; m: GameMap; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let on = true
    void Promise.all(m.tilesets.map((id) => { const b = x.files.get(x.pack.tilesets![id].image)!; if (!sheets.has(b)) sheets.set(b, createImageBitmap(new Blob([b as BlobPart]))); return sheets.get(b)! })).then((pics) => {
      const c = ref.current
      if (!on || !c) return
      const k = (size * devicePixelRatio) / Math.max(m.w, m.h)
      c.width = Math.max(1, Math.round(m.w * k)); c.height = Math.max(1, Math.round(m.h * k))
      const g = c.getContext('2d')!
      for (const l of LAYERS) m.layers[l].forEach((v, i) => {
        if (!v) return
        const s = cellSlot(v), t = cellTile(v), n = x.pack.tilesets![m.tilesets[s]].columns, X = Math.floor((i % m.w) * k), Y = Math.floor(Math.floor(i / m.w) * k)
        g.drawImage(pics[s], (t % n) * 16, Math.floor(t / n) * 16, 16, 16, X, Y, Math.ceil(k), Math.ceil(k))
      })
    }, () => {})
    return () => { on = false }
  }, [x, m, size])
  return <canvas ref={ref} width={1} height={1} style={{ maxWidth: size, maxHeight: size }} aria-hidden="true" />
}
function picture(k: Kind, o: any): { path?: string; w?: number; h?: number } {
  if (k === 'species') return { path: o.sprites.front }
  if (k === 'characters') return { path: o.image, w: o.frameW, h: o.frameH }
  if (k === 'clips') return { path: o.pics[0]?.file ?? o.backs[0], w: o.pics[0]?.w, h: o.pics[0]?.h }
  return { path: k === 'trainers' ? o.sprite : k === 'items' ? o.icon : k === 'tilesets' ? o.image : k === 'art' ? o.file : undefined }
}

export function AddFromLibrary({ kind = 'species', id, onClose }: { kind?: Kind; id?: string; onClose: () => void }) {
  const cards = useLibrary(), project = useStudio((s) => s.project)
  const [from, setFrom] = useState(id), [x, setX] = useState<Loaded | null>(null), [tab, setTab] = useState(kind), [q, setQ] = useState('')
  const [picks, setPicks] = useState<ReadonlyMap<string, Kind>>(new Map()), [getting, setGetting] = useState<'expansion' | 'rom' | false>(false), [updating, setUpdating] = useState(false), [story, setStory] = useState(false)
  const card = cards?.find((c) => c.id === from) ?? cards?.[0]
  useEffect(() => { setX(null); setPicks(new Map()); if (card) void attempt(async () => setX(await loadPack(card.id))) }, [card?.id, card?.hash])
  const tabs = x ? TABS.filter((t) => Object.keys(table(x.pack, t.id)).length) : [], shown = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id
  const list = useMemo(() => {
    if (!x || !shown) return []
    const n = q.trim().toLowerCase()
    return Object.values(table(x.pack, shown)).filter((o) => !(shown === 'characters' && o.id.startsWith('mon-') && !n)).map((o) => ({ o, name: o.form ? `${o.name} (${o.form})` : shown === 'trainers' ? `${o.title} ${o.name}`.trim() : o.name })).filter((e) => !n || e.name.toLowerCase().includes(n) || (e.o.types ?? []).some((t: string) => t.toLowerCase() === n)).sort((a, b) => (a.o.num ?? 0) - (b.o.num ?? 0) || place(a.o) - place(b.o) || (shown === 'species' ? 0 : a.name.localeCompare(b.name)))
  }, [x, shown, q])
  // Songs have no picture, so choosing one plays it.
  const heard = useRef<Sound | null>(null), quiet = () => { heard.current?.dispose(); heard.current = null }
  useEffect(() => quiet, [x, shown])
  const listen = (id: string) => { quiet(); const s = (heard.current = new Sound({ audio: x!.pack.audio } as Project, x!.files)); s.unlock(); if (x!.pack.audio![id].kind === 'music') s.music(id); else s.play(id) }
  const back = () => (cards?.length ? setGetting(false) : onClose())
  if (getting === 'rom') return <GetRom onClose={back} onDone={setFrom} />
  if (getting) return <GetExpansion onClose={back} />
  if (cards && !cards.length) return <Dialog title="Your library is empty" onClose={onClose}><p>Get ready-made Pokémon, characters, trainers and maps from one of these. You only do it once, and then they work in every project.</p>
    <div className="choices" role="group" aria-label="Get assets from"><button type="button" onClick={() => setGetting('expansion')}><strong>Add emerald-expansion assets</strong><small>Pokémon from every generation, from a free community project</small></button><button type="button" onClick={() => setGetting('rom')}><strong>Import from a ROM</strong><small>A Game Boy Advance game or ROM hack you have</small></button></div></Dialog>
  if (updating && x) return <ReviewUpdate x={x} onClose={() => setUpdating(false)} />
  const old = !!card && card.id !== MINE && outdated(project, card)
  const idOf = (o: any, k: Kind) => (k === 'audio' ? Object.keys(x!.pack.audio ?? {}).find((i) => x!.pack.audio![i] === o)! : o.id)
  const told = !!card && !!project.packs?.[card.id]?.story, hoenn = x ? mainland(x.pack) : []
  const add = (all?: boolean, whole?: boolean) => {
    const by: Partial<Record<Kind, string[]>> = whole ? { maps: hoenn } : {}
    if (!whole) for (const [key, k] of picks) (by[k] ??= []).push(key.slice(k.length + 1))
    const r = addToProject(x!, all ? everything(x!.pack) : by, { story: story || whole, begin: whole })
    toast(r.added ? `${count(r.added, 'thing')} added, with what they need.${r.kept.length ? ` ${r.kept.length} already in your game were left alone.` : ''}` : 'Those are already in your game.', r.added ? { undo: true } : {})
    if (!all && by.maps?.length) openMap(whole ? x!.pack.story!.start!.map! : by.maps[0])
    onClose()
  }
  return <Dialog title="Add from library" size="large" onClose={onClose} actions={<>{x && !old && <Button title={Object.keys(x.pack.maps ?? {}).length ? 'Every Pokémon, character, trainer and item. Choose maps one by one.' : undefined} onClick={() => add(true)}>{Object.keys(x.pack.maps ?? {}).length ? 'Add everything but maps' : 'Add everything'}</Button>}<span className="spring" /><Button onClick={onClose}>Cancel</Button><Button look="primary" disabled={!picks.size || old} onClick={() => add()}>{picks.size ? `Add ${picks.size} selected` : 'Add selected'}</Button></>}>
    {(cards?.length ?? 0) > 1 && <div className="switcher" role="group" aria-label="Library">{cards!.map((c) => <button key={c.id} type="button" aria-pressed={c.id === card?.id} onClick={() => setFrom(c.id)}>{c.name}</button>)}</div>}
    {old && <p className="notice"><span>{project.packs![card!.id].version === card!.version ? `Your library has a newer copy of ${card!.name}, with more in it than this game’s.` : `This game uses ${card!.name} ${project.packs![card!.id].version}, and your library has ${card!.version}.`} Update the game first to add more from it.</span><Button small disabled={!x} onClick={() => setUpdating(true)}>Review update</Button></p>}
    {!x ? <p role="status" className="hint">Opening…</p> : <>
      <div className="row"><div className="switcher" role="group" aria-label="Kind">{tabs.map((t) => <button key={t.id} type="button" aria-pressed={t.id === shown} onClick={() => setTab(t.id)}>{t.name}</button>)}</div><div className="searchbox grow"><Icon name="search" size={15} /><input type="search" autoFocus aria-label="Search" placeholder={shown === 'species' ? 'Name or type' : 'Search'} value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
      <Grid key={`${shown}${q}`} n={list.length} cell={(i) => {
        const { o, name } = list[i], oid = idOf(o, shown!), key = `${shown}/${oid}`, inside = !!table(project, shown!)[oid], on = picks.has(key)
        return <button key={key} type="button" className={`tilebtn ${on ? 'on' : ''} ${shown === 'maps' ? 'wrap' : ''}`} disabled={inside} aria-pressed={on} title={inside ? `${name} is already in your game` : name} onClick={() => { const m = new Map(picks); if (on) m.delete(key); else m.set(key, shown!); setPicks(m); if (shown === 'audio') { if (on) quiet(); else listen(oid) } }}>{shown === 'maps' ? <MapPic x={x} m={o} size={44} /> : shown === 'audio' ? <Icon name={o.kind === 'music' ? 'music' : 'play'} size={26} /> : <PackPic x={x} {...picture(shown!, o)} size={52} />}<span>{name}</span>{(on || inside) && <i><Icon name="check" size={13} /></i>}</button>
      }} />
      {shown === 'maps' && x.pack.story && <div className="row wrap"><Check label="Include the original story" hint={told ? 'This game already uses it' : "Cutscenes, and people who change as the story goes on. Otherwise people say what they do at the start."} checked={story || told} disabled={told} onChange={setStory} />
        {hoenn.length > 0 && !old && <Button icon="map" title={`All ${hoenn.length} maps. New games will begin with the original opening.`} onClick={() => add(false, true)}>Add every map, with its story</Button>}</div>}
      <p className="hint">{shown === 'species' ? 'Evolutions are added too.' : shown === 'trainers' ? "Trainers bring their Pokémon with them." : shown === 'maps' ? 'Buildings, people, trainers and wild Pokémon come too. Neighbouring maps join up as you add them.' : shown === 'audio' ? 'Choose one to hear it. Maps and trainers bring their own music.' : shown === 'clips' ? 'The original animations, with their pictures and sounds. Recolour and combine them under Moves, in Animations.' : shown === 'art' ? 'Text box frames, battle backgrounds and fonts. Once added, choose them in Settings, under Look.' : ''}</p></>}
  </Dialog>
}

/** Only draws the rows in view; a pack can hold thousands of pictures. */
function Grid({ n, cell }: { n: number; cell: (i: number) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0), [w, setW] = useState(800)
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect() }, [])
  const cols = Math.max(2, Math.floor(w / (CELL + 6))), rows = Math.ceil(n / cols), H = CELL + 6, a = Math.max(0, Math.floor(top / H) - 1), b = Math.min(rows, a + 8)
  return <div className="packgrid" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>{!n && <p className="hint pad">Nothing found.</p>}<div style={{ height: rows * H, position: 'relative' }}><div style={{ position: 'absolute', top: a * H, left: 0, right: 0, display: 'grid', gap: 6, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{Array.from({ length: Math.max(0, Math.min(n, b * cols) - a * cols) }, (_, i) => cell(a * cols + i))}</div></div></div>
}

/* -------------------------------------------------- update a project */

function ReviewUpdate({ x, onClose }: { x: Loaded; onClose: () => void }) {
  const was = useStudio((s) => s.project.packs?.[x.pack.id]?.version)
  const [u] = useState<Update>(() => planUpdate(x))
  const names = (l: string[]) => [...new Set(l)].slice(0, 30).join(', ') + (new Set(l).size > 30 ? '…' : '')
  return <Dialog title={`Update to ${x.pack.name} ${x.pack.version}?`} onClose={onClose} actions={<><Button onClick={onClose}>Not now</Button><Button look="primary" onClick={() => { applyUpdate(x, u); toast(`Now using ${x.pack.name} ${x.pack.version}.`, { undo: true }); onClose() }}>Update this game</Button></>}>
    <p>This game uses version {was}. Only this game changes, and you can undo it.</p>
    <dl className="facts"><dt>{count(u.changed.length, 'change')}</dt><dd>{u.changed.length ? names(u.changed) : 'Nothing you use looks or works differently, apart from possible picture touch-ups.'}</dd>
      {u.kept.length > 0 && <><dt>{u.kept.length} you edited</dt><dd>Left as you made them: {names(u.kept)}</dd></>}{u.gone.length > 0 && <><dt>{u.gone.length} no longer included</dt><dd>They stay in your game: {names(u.gone)}</dd></>}</dl>
  </Dialog>
}

/* ------------------------------------------------ library section */

export function LibrarySection() {
  const cards = useLibrary(), project = useStudio((s) => s.project)
  const [open, setOpen] = useState<string | null>(null), [getting, setGetting] = useState(false), [rom, setRom] = useState(false), [review, setReview] = useState<Loaded | null>(null)
  if (!cards) return null
  const ex = cards.some((c) => c.id === EXPANSION)
  return <section><h2>Your library</h2><p className="hint">Things here work in every project, without the internet.</p>
    <ul className="library">{cards.map((c) => { const old = c.id !== MINE && outdated(project, c); return <li key={c.id}><div><strong>{c.name}{c.id !== MINE && ` ${c.version}`}</strong><small>{about(c)}</small>{old && <small>This game still uses {project.packs![c.id].version}. It only changes if you say so.</small>}</div>
      {old && <Button small onClick={() => attempt(async () => setReview(await loadPack(c.id)))}>Review update</Button>}<Button small look="primary" onClick={() => setOpen(c.id)}>Add to this game</Button>{c.id === EXPANSION && <Button small onClick={() => setGetting(true)}>Check for a new version</Button>}
      <IconButton icon="trash" label={`Remove ${c.name} from your library`} onClick={() => { if (confirm(`Remove ${c.name} from your library? Games that already use it keep working.`)) void attempt(() => removePack(c.id)) }} /></li> })}</ul>
    {!ex && <Button icon="import" onClick={() => setGetting(true)}>Add emerald-expansion assets</Button>} <Button icon="import" onClick={() => setRom(true)}>Import from a ROM</Button>
    {rom && <GetRom onClose={() => setRom(false)} />}{open && <AddFromLibrary id={open} onClose={() => setOpen(null)} />}{getting && <GetExpansion onClose={() => setGetting(false)} />}{review && <ReviewUpdate x={review} onClose={() => setReview(null)} />}
  </section>
}

export function KeepButton({ kind, id, name }: { kind: Kind; id: string; name: string }) {
  return <Button small look="quiet" icon="folder" title="Use it in your other projects too" onClick={() => attempt(async () => { await keepInLibrary(kind, id); toast(`${name} is in your library.`) })}>Save to library</Button>
}
