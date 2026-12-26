import { useEffect, useRef, useState } from 'react'
import { Sound } from '../../engine/audio'
import { spriteFrame as frame } from '../../engine/images'
import { freshId, TILE_KINDS, type CharacterSprite, type LayerName, type SheetLayout, type TileKind, type Tileset } from '../../engine/project'
import { terrainFromNine } from '../../engine/terrain'
import { edit, openMap, studio, useProject } from '../store'
import { Button, Dialog, FileButton, Icon, IconButton, NumberField, Pic, Select, SelectField, TextField, toast, useDrop } from '../ui'
import { Sheet } from '../maps/Palette'
import { KeepButton, LibrarySection } from '../library/Library'
import { addAudio, addCharacter, addTiled, addTileset, frameFor, isAudio, isImage, isTiled, sizeOf, type Dropped } from './import'

export function AssetsTab() {
  const p = useProject()
  const [ask, setAsk] = useState<Dropped[] | null>(null)
  const [tileset, setTileset] = useState<string | null>(null)
  const [character, setCharacter] = useState<string | null>(null)
  const take = async (files: Dropped[]) => {
    try {
      const map = files.find((f) => isTiled(f.name) && !/\.tsj$/i.test(f.name) && looksLikeMap(f))
      if (map) { const id = await addTiled(map, files); toast('Map added.', { action: { label: 'Open it', run: () => openMap(id) } }); return }
      const songs = files.filter((f) => isAudio(f.name)), pics = files.filter((f) => isImage(f.name))
      for (const f of songs) addAudio(f, f.bytes.length > 300_000 ? 'music' : 'sound')
      if (songs.length) toast(`${songs.length} audio ${songs.length === 1 ? 'file' : 'files'} added.`)
      if (pics.length) setAsk(pics)
      if (!songs.length && !pics.length) toast("Those files can't be used. Try pictures, audio or Tiled maps.", { tone: 'error' })
    } catch (e) { toast((e as Error).message, { tone: 'error' }) }
  }
  const { over, props } = useDrop(take)
  return <main className="page assets">
    <h1>Assets</h1>
    <div className={`dropzone ${over ? 'over' : ''}`} {...props}><Icon name="import" size={28} /><p><strong>Drop your files here</strong><br />Tilesets, characters, music, sounds or Tiled maps</p><FileButton look="primary" label="Choose files" accept="image/*,audio/*,.tmj,.tmx,.tsx,.tsj,.json" multiple onFiles={take} /></div>
    <LibrarySection />
    <section><h2>Tilesets</h2><div className="cards">{Object.values(p.tilesets).map((t) => <button key={t.id} type="button" className="card" onClick={() => setTileset(t.id)}><Pic path={t.image} size={120} /><strong>{t.name}</strong><small>{t.count} tiles</small></button>)}</div></section>
    <section><h2>Characters</h2><div className="cards small">{Object.values(p.characters).filter((c) => c.group !== 'Pokémon').slice(0, 600).map((c) => <button key={c.id} type="button" className="card" onClick={() => setCharacter(c.id)}><Pic path={c.image} sw={c.frameW} sh={c.frameH} size={56} /><small>{c.name}</small></button>)}</div>{Object.values(p.characters).some((c) => c.group === 'Pokémon') && <p className="hint">Pokémon that can walk around on maps are listed when you choose how a character looks.</p>}</section>
    <section><h2>Music and sounds</h2><AudioList /></section>
    {ask && <PictureKind files={ask} onClose={() => setAsk(null)} onTileset={setTileset} />}
    {tileset && p.tilesets[tileset] && <TilesetEditor t={p.tilesets[tileset]} onClose={() => setTileset(null)} />}
    {character && p.characters[character] && <CharacterEditor c={p.characters[character]} onClose={() => setCharacter(null)} />}
  </main>
}
function looksLikeMap(f: Dropped) { const s = new TextDecoder().decode(f.bytes.slice(0, 200_000)); return /<map[\s>]/.test(s) || /"layers"\s*:/.test(s) }

function PictureKind({ files, onClose, onTileset }: { files: Dropped[]; onClose: () => void; onTileset: (id: string) => void }) {
  const use = async (kind: 'characters' | 't16' | 't32') => {
    onClose()
    try {
      let last = ''
      for (const f of files) last = kind === 'characters' ? await addCharacter(f) : await addTileset(f, kind === 't16' ? 16 : 32)
      toast(`${files.length === 1 ? 'Picture' : `${files.length} pictures`} added.`, { undo: true })
      if (kind !== 'characters' && files.length === 1) onTileset(last)
    } catch (e) { toast((e as Error).message, { tone: 'error' }) }
  }
  return <Dialog title={files.length === 1 ? `What is ${files[0].name}?` : `What are these ${files.length} pictures?`} size="small" onClose={onClose}><div className="choices">
    <button type="button" onClick={() => use('characters')}><strong>Characters</strong><small>People or creatures that walk around</small></button>
    <button type="button" onClick={() => use('t16')}><strong>Tileset, 16 × 16</strong><small>Game Boy Advance size</small></button>
    <button type="button" onClick={() => use('t32')}><strong>Tileset, 32 × 32</strong><small>RPG Maker and Essentials size; it is halved to fit</small></button></div>
    <p className="hint">For battle sprites and item pictures, drop them on that Pokémon, trainer or item instead.</p></Dialog>
}

function AudioList() {
  const p = useProject()
  const [playing, setPlaying] = useState<string | null>(null)
  const player = useRef<Sound | null>(null)
  useEffect(() => () => player.current?.dispose(), [])
  const list = Object.entries(p.audio)
  if (!list.length) return <p className="hint">Built-in music and sounds are ready to use. Drop in audio files to add your own.</p>
  const play = (id: string) => {
    player.current?.dispose()
    player.current = null
    if (playing === id) return setPlaying(null)
    const s = (player.current = new Sound(studio().project, studio().assets))
    s.unlock()
    if (p.audio[id].kind === 'music') s.music(id); else s.play(id)
    setPlaying(id)
  }
  return <ul className="audio">{list.map(([id, a]) => <li key={id} className="row"><IconButton icon={playing === id ? 'stop' : 'play'} label={`${playing === id ? 'Stop' : 'Play'} ${a.name}`} onClick={() => play(id)} /><input type="text" aria-label="Name" value={a.name} onChange={(e) => edit('Rename audio', (d) => { d.audio[id].name = e.target.value }, `audio:${id}`)} /><Select label="Used as" value={a.kind} options={[{ id: 'music', name: 'Music' }, { id: 'sound', name: 'Sound' }]} onChange={(v) => edit('Change audio', (d) => { d.audio[id].kind = v })} /><KeepButton kind="audio" id={id} name={a.name} /><IconButton icon="trash" label={`Delete ${a.name}`} onClick={() => { edit('Delete audio', (d) => { delete d.audio[id] }); toast(`${a.name} deleted.`, { undo: true }) }} /></li>)}</ul>
}

function CharacterEditor({ c, onClose }: { c: CharacterSprite; onClose: () => void }) {
  const [t, setT] = useState(0)
  useEffect(() => { const i = setInterval(() => setT((n) => n + 1), 180); return () => clearInterval(i) }, [])
  const up = (label: string, fn: (c: CharacterSprite) => void, key = '') => edit(label, (d) => fn(d.characters[c.id]), key)
  const relayout = async (layout: SheetLayout) => { const { w, h } = await sizeOf(studio().assets.get(c.image)!); up('Change layout', (d) => Object.assign(d, { layout, ...frameFor(layout, w, h) })) }
  const step = [0, 1, 0, 2][t % 4] as 0 | 1 | 2
  return <Dialog title={c.name} size="small" onClose={onClose} actions={<><Button look="danger" icon="trash" onClick={() => { onClose(); edit(`Delete ${c.name}`, (d) => { delete d.characters[c.id] }); toast(`${c.name} deleted.`, { undo: true }) }}>Delete</Button><span className="spring" /><KeepButton kind="characters" id={c.id} name={c.name} /><Button look="primary" onClick={onClose}>Done</Button></>}>
    <TextField label="Name" required value={c.name} onChange={(v) => up('Rename', (d) => { d.name = v }, `char:${c.id}`)} />
    <div className="walkers" aria-hidden="true">{(['down', 'left', 'right', 'up'] as const).map((d) => { const f = frame(c, d, step); return <Pic key={d} path={c.image} sx={f.sx} sy={f.sy} sw={c.frameW} sh={c.frameH} size={80} flip={f.flip} /> })}</div>
    <SelectField label="How the picture is arranged" value={c.layout} options={[{ id: 'walk9', name: 'One row of 9 (Game Boy Advance)' }, { id: 'pairs6', name: 'One row of 6 (Pokémon)' }, { id: 'grid4', name: '4 × 4 grid (RPG Maker)' }, { id: 'stand3', name: 'One row of 3 (standing only)' }, { id: 'still', name: 'A single picture' }]} onChange={relayout} hint="Pick the one that makes the preview walk properly." />
  </Dialog>
}

const KIND_COLORS: Partial<Record<TileKind, string>> = { wall: '214,40,57', grass: '20,150,60', cave: '120,90,60', water: '40,90,214', waterfall: '40,200,230', 'ledge-down': '230,150,20', 'ledge-left': '230,150,20', 'ledge-right': '230,150,20', counter: '150,60,190', deep: '20,40,140', ice: '150,220,255', thin: '190,200,220', cracked: '110,90,80', 'spin-stop': '255,120,200', ...Object.fromEntries((['up', 'down', 'left', 'right'] as const).flatMap((d) => [[`push-${d}`, '230,90,20'], [`current-${d}`, '90,140,255'], [`spin-${d}`, '200,60,160']])) }

function TilesetEditor({ t, onClose }: { t: Tileset; onClose: () => void }) {
  const [mode, setMode] = useState<'kinds' | 'terrain' | 'object' | 'moving'>('kinds')
  const [frames, setFrames] = useState(4)
  const [speed, setSpeed] = useState('250')
  const [way, setWay] = useState<'right' | 'down'>('right')
  const [kind, setKind] = useState<TileKind>('wall')
  const [sel, setSel] = useState<{ tile: number; w: number; h: number } | null>(null)
  const [name, setName] = useState('')
  const [layer, setLayer] = useState<LayerName>('ground')
  const [over, setOver] = useState(1)
  const up = (label: string, fn: (t: Tileset) => void, key = '') => edit(label, (d) => fn(d.tilesets[t.id]), key)
  const cells = (s: { tile: number; w: number; h: number }) => Array.from({ length: s.w * s.h }, (_, i) => s.tile + (i % s.w) + Math.floor(i / s.w) * t.columns)
  const select = (s: { tile: number; w: number; h: number }) => { setSel(s); if (mode === 'kinds') up('Change tiles', (d) => { for (const c of cells(s)) if (kind === 'floor') delete d.kinds[c]; else d.kinds[c] = kind }, `kinds:${t.id}`) }
  const nine = sel?.w === 3 && sel.h === 3, one = sel?.w === 1 && sel.h === 1
  const used = Object.values(useProject().maps).some((m) => m.tilesets.includes(t.id))
  const pace = (d: Tileset, s: { tile: number; w: number; h: number }) => cells(s).map((c) => Array.from({ length: frames }, (_, i) => c + i * (way === 'right' ? s.w : s.h * d.columns)))
  const fits = !!sel && (way === 'right' ? (sel.tile % t.columns) + sel.w * frames <= t.columns : (Math.floor(sel.tile / t.columns) + sel.h * frames) * t.columns <= t.count)
  const move = () => { if (sel) up('Make tiles move', (d) => { d.moving ??= {}; for (const f of pace(d, sel)) d.moving[f[0]] = { frames: f, ms: Number(speed) } }) }
  const still = () => { if (sel) up('Stop tiles moving', (d) => { for (const c of cells(sel)) delete d.moving?.[c] }) }
  const make = () => {
    if (!sel) return
    const title = name.trim()
    if (mode === 'terrain') up('Add terrain', (d) => { d.terrains.push({ id: freshId(new Set(d.terrains.map((x) => x.id)), title), name: title, layer, tiles: nine ? terrainFromNine(sel.tile, t.columns) : [sel.tile] }) })
    else up('Add object', (d) => {
      const all = cells(sel), top = sel.w * Math.min(over, sel.h - 1)
      d.stamps.push({ id: freshId(new Set(d.stamps.map((x) => x.id)), title), name: title, category: 'Yours', w: sel.w, h: sel.h, layers: { detail: all.map((c, i) => (i < top ? -1 : c)), ...(top ? { over: all.map((c, i) => (i < top ? c : -1)) } : {}) } })
    })
    toast(`${title} is ready in the Build panel.`)
    setName('')
  }
  return <Dialog title={t.name} size="full" onClose={onClose} actions={<><Button look="danger" icon="trash" disabled={used} title={used ? 'A map uses this tileset' : undefined} onClick={() => { onClose(); edit(`Delete ${t.name}`, (d) => { delete d.tilesets[t.id] }); toast(`${t.name} deleted.`, { undo: true }) }}>Delete</Button><span className="spring" /><KeepButton kind="tilesets" id={t.id} name={t.name} /><Button look="primary" onClick={onClose}>Done</Button></>}>
    <div className="tsedit"><Sheet t={t} zoom={2.5} selected={mode === 'kinds' ? null : sel} onSelect={select} overlay={mode === 'moving' ? (c) => { c.strokeStyle = '#8b3fc7'; c.lineWidth = 1.5; for (const k of Object.keys(t.moving ?? {})) c.strokeRect((Number(k) % t.columns) * 16 + 1, Math.floor(Number(k) / t.columns) * 16 + 1, 14, 14) } : mode === 'kinds' ? (c) => { for (const [k, v] of Object.entries(t.kinds)) { c.fillStyle = `rgba(${KIND_COLORS[v] ?? '0,0,0'},.5)`; c.fillRect((Number(k) % t.columns) * 16, Math.floor(Number(k) / t.columns) * 16, 16, 16) } } : undefined} />
      <div className="tools"><TextField label="Name" required value={t.name} onChange={(v) => up('Rename tileset', (d) => { d.name = v }, `ts:${t.id}`)} />
        <div className="switcher" role="group" aria-label="What to do">{([['kinds', 'Walkable'], ['terrain', 'New terrain'], ['object', 'New object'], ['moving', 'Moving']] as const).map(([id, n]) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>{n}</button>)}</div>
        {mode === 'kinds' ? <><p className="hint">Choose what tiles do, then click or drag across them.</p><div className="kinds" role="radiogroup" aria-label="What tiles do">{[TILE_KINDS.slice(0, 10), TILE_KINDS.slice(10)].map((some, i) => { const list = some.map((k) => <label key={k.id}><input type="radio" name="kind" checked={kind === k.id} onChange={() => setKind(k.id)} /><i style={{ background: KIND_COLORS[k.id] ? `rgb(${KIND_COLORS[k.id]})` : '#fff' }} /><span>{k.label}<small>{k.hint}</small></span></label>); return i ? <details key="more" open={some.some((k) => k.id === kind) || undefined}><summary>Diving, ice, currents and puzzles</summary>{list}</details> : list })}</div></>
          : mode === 'moving' ? <><p className="hint">Select the first picture of something that moves, such as a flower or water. The next pictures must follow it on the sheet.</p>
            <NumberField label="Pictures" value={frames} min={2} max={32} onChange={setFrames} />
            <SelectField label="The next ones are" value={way} options={[{ id: 'right', name: 'To the right' }, { id: 'down', name: 'Below' }]} onChange={setWay} />
            <SelectField label="Speed" value={speed} options={[{ id: '500', name: 'Slow' }, { id: '250', name: 'Medium' }, { id: '125', name: 'Fast' }, { id: '60', name: 'Very fast' }]} onChange={setSpeed} />
            <Button look="primary" disabled={!fits} onClick={move}>Make it move</Button>
            {sel && !fits && <p className="hint">The sheet doesn't have {frames} pictures {way === 'right' ? 'to the right' : 'below'}.</p>}
            {sel && cells(sel).some((c) => t.moving?.[c]) && <Button onClick={still}>Stop it moving</Button>}
            <p className="hint">Outlined tiles already move. You'll see it when you play.</p></>
          : <><p className="hint">{mode === 'terrain' ? 'Select a 3 × 3 block (corners, edges, centre) for terrain that joins up by itself, or a single tile for plain ground.' : 'Select the tiles that make up the object, such as a whole tree or house.'}</p>
            <TextField label={mode === 'terrain' ? 'Terrain name' : 'Object name'} value={name} onChange={setName} />
            {mode === 'terrain' ? <SelectField label="Layer" value={layer} options={[{ id: 'ground', name: 'On the ground' }, { id: 'detail', name: 'On top of the ground' }, { id: 'over', name: 'Above people' }]} onChange={setLayer} /> : <SelectField label="Rows people can walk behind" value={String(over)} options={[0, 1, 2, 3, 4].map((n) => ({ id: String(n), name: n ? `Top ${n}` : 'None' }))} onChange={(v) => setOver(Number(v))} />}
            <Button look="primary" disabled={!name.trim() || !sel || (mode === 'terrain' && !nine && !one)} onClick={make}>Add {mode}</Button>
            {mode === 'terrain' && sel && !nine && !one && <p className="hint">{sel.w} × {sel.h} selected. Terrain needs 1 × 1 or 3 × 3.</p>}
            <ul className="mini">{(mode === 'terrain' ? t.terrains : t.stamps).map((x) => <li key={x.id}>{x.name}<IconButton icon="x" label={`Remove ${x.name}`} onClick={() => up(`Remove ${x.name}`, (d) => { if (mode === 'terrain') d.terrains = d.terrains.filter((y) => y.id !== x.id); else d.stamps = d.stamps.filter((y) => y.id !== x.id) })} /></li>)}</ul></>}
      </div></div>
  </Dialog>
}
