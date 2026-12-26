import { useState } from 'react'
import { buildInterior, connect, INTERIORS } from '../../engine/build'
import { emptyMap, freshId, type Edge } from '../../engine/project'
import { outdoorMap } from '../../starter'
import { edit, openMap, select, useProject, useStudio } from '../store'
import { AddFromLibrary } from '../library/Library'
import { Button, Dialog, Icon, IconButton, NumberField, SelectField, TextField } from '../ui'
import { Inspector, MapSettings } from './Inspector'
import { MapCanvas } from './MapCanvas'
import { Palette } from './Palette'
import { World } from './World'
import { EDGE, setTool, useTool, type Tool } from './tool'

const TOOLS: { id: Tool; name: string; icon: string; key: string; hint: string }[] = [
  { id: 'select', name: 'Select', icon: 'cursor', key: 'V', hint: 'Click to select, drag to move. Drag over empty tiles to pick an area to copy.' },
  { id: 'paint', name: 'Paint', icon: 'brush', key: 'B', hint: 'Drag to paint, or click to place.' },
  { id: 'rect', name: 'Rectangle', icon: 'rect', key: 'R', hint: 'Drag out a rectangle of terrain or tiles.' },
  { id: 'fill', name: 'Fill', icon: 'fill', key: 'G', hint: 'Click to fill an area with terrain or tiles.' },
  { id: 'erase', name: 'Erase', icon: 'eraser', key: 'E', hint: 'Drag to remove scenery. People and events stay.' },
  { id: 'walk', name: 'Walkable', icon: 'walk', key: 'C', hint: 'Red blocks the player. Click a tile to switch between automatic, solid and walkable.' },
  { id: 'test', name: 'Play here', icon: 'play', key: 'T', hint: 'Click a tile to start playing from it.' },
]

const MARKS: { id: number | null; name: string; hint: string }[] = [
  { id: null, name: 'Switch', hint: 'Each click changes a tile between automatic, solid and walkable.' },
  { id: 0, name: 'Automatic', hint: 'Follow what the tile does.' }, { id: 1, name: 'Solid', hint: 'Nobody can stand here.' }, { id: 2, name: 'Walkable', hint: 'Can be walked on, whatever the tile is.' },
  { id: 3, name: 'Bridge ↔', hint: 'A bridge walked over from left to right. Others can pass underneath. Paint the bridge itself on the “Above people” layer.' },
  { id: 4, name: 'Bridge ↕', hint: 'A bridge walked over from top to bottom. Others can pass underneath. Paint the bridge itself on the “Above people” layer.' },
  { id: EDGE, name: 'Side', hint: 'Click near the side of a tile to stop anyone crossing it, like the edge of a cliff. Click again to open it.' },
]

export function MapsTab() {
  const p = useProject()
  const mapId = useStudio((s) => s.mapId), sel = useStudio((s) => s.selection)
  const v = useTool()
  const [adding, setAdding] = useState(false)
  const [library, setLibrary] = useState(false)
  const [world, setWorld] = useState(false)
  const map = p.maps[mapId]
  const object = sel?.map === mapId ? map.objects.find((o) => o.id === sel.object) : undefined
  return <div className="maps">
    <aside className="maplist" aria-label="Maps">
      <header className="panelhead"><h2>Maps</h2><IconButton icon="map" label="See the whole world" onClick={() => setWorld(true)} /><IconButton icon="plus" label="New map" onClick={() => setAdding(true)} /></header>
      <Button small look="quiet" icon="import" onClick={() => setLibrary(true)}>Add from library</Button>
      <MapList current={mapId} />
    </aside>
    <div className="stage">
      <div className="toolbar" role="toolbar" aria-label="Map tools">
        {TOOLS.map((t) => <button key={t.id} type="button" data-g={`tool-${t.id}`} className={`toolbtn ${v.tool === t.id ? 'on' : ''}`} aria-pressed={v.tool === t.id} title={`${t.name} (${t.key})`} onClick={() => setTool({ tool: t.id, area: null })}><Icon name={t.icon} /><span>{t.name}</span></button>)}
        <span className="spring" />
        <IconButton icon="map" label="Show grid" active={v.grid} onClick={() => setTool({ grid: !v.grid })} />
        <Button small aria-label="Zoom out" disabled={v.zoom <= 0.5} onClick={() => setTool({ zoom: Math.max(0.5, v.zoom - 0.5) })}>−</Button><output aria-label="Zoom">{Math.round(v.zoom * 100)}%</output><Button small aria-label="Zoom in" disabled={v.zoom >= 6} onClick={() => setTool({ zoom: Math.min(6, v.zoom + 0.5) })}>+</Button>
      </div>
      {v.tool === 'walk' && <div className="toolbar marks" role="group" aria-label="What a click does">{MARKS.map((k) => <button key={k.name} type="button" className={`toolbtn ${v.mark === k.id ? 'on' : ''}`} aria-pressed={v.mark === k.id} title={k.hint} onClick={() => setTool({ mark: k.id })}><span>{k.name}</span></button>)}</div>}
      <MapCanvas />
      <p className="status">{v.tool === 'paint' && v.brush.kind === 'clip' ? 'Click to put down the copy. Press Escape when done.' : v.tool === 'walk' && v.mark !== null ? MARKS.find((k) => k.id === v.mark)!.hint : TOOLS.find((t) => t.id === v.tool)!.hint}</p>
    </div>
    <aside className="side" aria-label={object ? 'Selected object' : 'Palette'}>
      {object ? <><button type="button" className="back" onClick={() => select(null)}><Icon name="left" size={15} />Palette</button><Inspector map={map} object={object} /></> : <>
        <div className="switcher" role="group" aria-label="Side panel"><button type="button" data-g="build" aria-pressed={v.panel === 'palette'} onClick={() => setTool({ panel: 'palette' })}>Build</button><button type="button" data-g="mapsettings" aria-pressed={v.panel === 'map'} onClick={() => setTool({ panel: 'map' })}>Map settings</button></div>
        {v.panel === 'palette' ? <Palette /> : <MapSettings map={map} />}</>}
    </aside>
    {library && <AddFromLibrary kind="maps" onClose={() => setLibrary(false)} />}
    {world && <World onClose={() => setWorld(false)} />}
    {adding && <NewMap onClose={() => setAdding(false)} />}
  </div>
}

let lifted: string | null = null
function MapList({ current }: { current: string }) {
  const p = useProject()
  const [over, setOver] = useState<string | null>(null), [find, setFind] = useState('')
  const word = find.trim().toLowerCase(), shown = word ? p.mapOrder.filter((id) => p.maps[id].name.toLowerCase().includes(word)) : p.mapOrder
  const move = (id: string, before: string) => edit('Reorder maps', (d) => { const from = d.mapOrder.indexOf(id); d.mapOrder.splice(from, 1); const to = d.mapOrder.indexOf(before); d.mapOrder.splice(from <= to ? to + 1 : to, 0, id) })
  return <>{p.mapOrder.length > 12 && <input type="search" className="mapfind" aria-label="Find a map" placeholder="Find a map…" value={find} onChange={(e) => setFind(e.target.value)} />}{word && !shown.length && <p className="hint" style={{ padding: '0 14px' }}>No map with that name.</p>}<ul>{shown.map((id) => { const m = p.maps[id]; return <li key={id} className={over === id ? 'over' : ''} draggable onDragStart={() => { lifted = id }} onDragEnd={() => { lifted = null; setOver(null) }}
    onDragOver={(e) => { if (lifted && lifted !== id) { e.preventDefault(); setOver(id) } }} onDragLeave={() => setOver(null)} onDrop={() => { if (lifted) move(lifted, id); setOver(null) }}>
    <button type="button" className={m.indoor ? 'in' : ''} aria-current={id === current || undefined} onClick={() => openMap(id)}><Icon name={m.indoor ? 'home' : 'map'} size={15} /><span>{m.name}</span>{p.start.map === id && <span title="The game starts here"><Icon name="flag" size={14} /></span>}</button></li> })}</ul></>
}

function NewMap({ onClose }: { onClose: () => void }) {
  const p = useProject()
  const from = useStudio((s) => s.mapId)
  const hasOut = !!p.tilesets.outdoors, hasIn = !!p.tilesets.indoors
  const [name, setName] = useState('')
  const [kind, setKind] = useState<string>(hasOut ? 'outdoor' : 'blank')
  const [w, setW] = useState(24), [h, setH] = useState(20)
  const [edge, setEdge] = useState<Edge | ''>('')
  const [set, setSet] = useState(Object.keys(p.tilesets)[0] ?? '')
  const outdoors = kind === 'outdoor' || kind === 'blank'
  const add = () => {
    const title = name.trim() || (outdoors ? 'New map' : INTERIORS.find((i) => i.id === kind)!.name)
    const id = freshId(p.maps, title)
    edit('New map', (d) => {
      const m = kind === 'outdoor' ? outdoorMap(d, id, title, w, h) : kind === 'blank' ? emptyMap(id, title, w, h, set) : buildInterior(d, kind, title)!.map
      m.name = title
      d.maps[m.id] = m
      d.mapOrder.splice(d.mapOrder.indexOf(from) + 1, 0, m.id)
      if (edge && outdoors) connect(d, from, edge, m.id)
    })
    openMap(id)
    onClose()
  }
  return <Dialog title="New map" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button look="primary" onClick={add}>Create map</Button></>}>
    <form onSubmit={(e) => { e.preventDefault(); add() }}>
      <TextField label="Name" value={name} placeholder="e.g. Pebble Town" onChange={setName} />
      <SelectField label="Start with" value={kind} options={[...(hasOut ? [{ id: 'outdoor', name: 'Grass, ringed by trees' }] : []), { id: 'blank', name: 'Nothing' }, ...(hasIn ? INTERIORS.map((i) => ({ id: i.id, name: `Inside: ${i.name}` })) : [])]} onChange={setKind} />
      {outdoors && <><div className="cols"><NumberField label="Width" value={w} min={4} max={200} onChange={setW} /><NumberField label="Height" value={h} min={4} max={200} onChange={setH} /></div>
        <SelectField label={`Join to ${p.maps[from].name}`} value={edge} options={[{ id: '', name: 'Not joined' }, { id: 'north', name: 'To the north' }, { id: 'south', name: 'To the south' }, { id: 'west', name: 'To the west' }, { id: 'east', name: 'To the east' }]} onChange={setEdge} /></>}
      {kind === 'blank' && <SelectField label="Tileset" value={set} options={Object.values(p.tilesets)} onChange={setSet} />}
      <button type="submit" hidden />
    </form>
  </Dialog>
}
