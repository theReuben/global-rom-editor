import { useEffect, useRef, useState } from 'react'
import { TILE, type ObjectKind, type Tileset } from '../../engine/project'
import { go, image, onImage, useProject, useStudio } from '../store'
import { Button, Empty, Icon, Pic, Select } from '../ui'
import { drawStamp, drawTile } from './draw'
import { dragging, DRAG_TYPE, pickBrush, setTool, useTool, type Brush } from './tool'

const TABS = [{ id: 'terrain', name: 'Terrain' }, { id: 'objects', name: 'Buildings' }, { id: 'people', name: 'People & events' }, { id: 'tiles', name: 'Tiles' }] as const
type TabId = (typeof TABS)[number]['id']

const same = (a: Brush, b: Brush) => a.kind === b.kind && JSON.stringify(a) === JSON.stringify(b)
export function Swatch({ brush, name, children, g }: { brush: Brush; name: string; children: React.ReactNode; /** What the guide knows it by. */ g?: string }) {
  const v = useTool()
  const on = v.tool !== 'select' && same(v.brush, brush)
  return <button type="button" data-g={g} className={`swatch ${on ? 'on' : ''}`} aria-pressed={on} draggable title={`${name}: drag onto the map, or click then place`} onClick={() => pickBrush(brush)}
    onDragStart={(e) => { dragging.brush = brush; e.dataTransfer.setData(DRAG_TYPE, '1'); e.dataTransfer.effectAllowed = 'copy'; const c = document.createElement('canvas'); c.width = c.height = 1; e.dataTransfer.setDragImage(c, 0, 0) }} onDragEnd={() => { dragging.brush = null }}>
    <span className="art">{children}</span><span>{name}</span>
  </button>
}
/** Small canvas that redraws once its pictures have loaded. */
function Draw({ w, h, paint, max = 72 }: { w: number; h: number; paint: (c: CanvasRenderingContext2D) => void; max?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const rev = useStudio((s) => s.assetRev)
  useEffect(() => { const f = () => { const c = ref.current; if (!c) return; c.width = w; c.height = h; paint(c.getContext('2d')!) }; f(); return onImage(f) }, [w, h, rev])
  const k = Math.min(2, max / Math.max(w, h))
  return <canvas ref={ref} aria-hidden="true" style={{ width: w * k, height: h * k, imageRendering: 'pixelated' }} />
}

const EVENTS: { kind: ObjectKind | 'patch'; name: string; icon: string }[] = [
  { kind: 'door', name: 'Door', icon: 'door' }, { kind: 'sign', name: 'Sign / examine', icon: 'sign' }, { kind: 'item', name: 'Item', icon: 'gift' }, { kind: 'trigger', name: 'Step trigger', icon: 'trigger' },
  { kind: 'gate', name: 'Turning gate', icon: 'gate' }, { kind: 'patch', name: 'Berry patch', icon: 'gift' },
]

export function Palette() {
  const p = useProject()
  const mapId = useStudio((s) => s.mapId)
  const [tab, setTab] = useState<TabId>('terrain')
  const m = p.maps[mapId]
  // Whatever the map uses already comes first.
  const sets = [...m.tilesets.map((t) => p.tilesets[t]).filter(Boolean), ...Object.values(p.tilesets).filter((t) => !m.tilesets.includes(t.id))]
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  return <div className="palette">
    <div className="tabs" role="tablist" aria-label="Things to place" onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; const i = TABS.findIndex((t) => t.id === tab), n = TABS[(i + d + TABS.length) % TABS.length].id; setTab(n); refs.current[n]?.focus() }}>
      {TABS.map((t) => <button key={t.id} ref={(el) => { refs.current[t.id] = el }} type="button" data-g={`tab-${t.id}`} role="tab" aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}>{t.name}</button>)}
    </div>
    <div className="palettebody" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.name}>
      {tab === 'terrain' && <>{sets.filter((t) => t.terrains.length).map((t) => <section key={t.id}><h3>{t.name}</h3><div className="swatches">{t.terrains.map((r) => <Swatch key={r.id} g={`terrain-${r.id}`} name={r.name} brush={{ kind: 'terrain', tileset: t.id, id: r.id }}><Draw w={16} h={16} max={32} paint={(c) => drawTile(c, t, r.tiles.length > 1 ? r.tiles[46] : r.tiles[0], 0, 0)} /></Swatch>)}</div></section>)}
        <p className="hint">Edges and corners join up by themselves.</p></>}
      {tab === 'objects' && (sets.some((t) => t.stamps.length) ? sets.map((t) => [...new Set(t.stamps.map((s) => s.category))].map((cat) => <section key={t.id + cat}><h3>{cat}</h3><div className="swatches wide">{t.stamps.filter((s) => s.category === cat).map((s) => <Swatch key={s.id} g={`stamp-${s.id}`} name={s.name} brush={{ kind: 'stamp', tileset: t.id, id: s.id }}><Draw w={s.w * TILE} h={s.h * TILE} paint={(c) => drawStamp(c, t, s, 0, 0)} /></Swatch>)}</div></section>)) : <Empty title="No objects yet">Make one from any tileset in Assets.</Empty>)}
      {tab === 'people' && <>
        <section><h3>Events</h3><div className="swatches">{EVENTS.map((e) => <Swatch key={e.kind} name={e.name} brush={{ kind: 'object', object: e.kind }}><Icon name={e.icon} size={26} /></Swatch>)}</div></section>
        <section><h3>People</h3><div className="swatches">{Object.values(p.characters).slice(0, 400).map((c) => <Swatch key={c.id} g={c.id === Object.keys(p.characters).find((x) => x !== p.start.sprite) ? 'person' : undefined} name={c.name} brush={{ kind: 'object', object: 'character', sprite: c.id }}><Pic path={c.image} sw={c.frameW} sh={c.frameH} size={40} /></Swatch>)}</div></section></>}
      {tab === 'tiles' && <Tiles sets={sets} />}
      {(tab === 'tiles' || tab === 'objects' || tab === 'people') && <Button small icon="image" onClick={() => go('assets')}>Add your own art</Button>}
    </div>
  </div>
}

function Tiles({ sets }: { sets: Tileset[] }) {
  const v = useTool()
  const [id, setId] = useState(sets[0]?.id ?? '')
  const [layer, setLayer] = useState<"ground" | "detail" | "over">('ground')
  const t = sets.find((s) => s.id === id) ?? sets[0]
  const sel = v.brush.kind === 'tiles' && v.brush.tileset === t?.id ? v.brush : null
  if (!t) return <Empty title="No tilesets yet" />
  return <>
    <Select label="Tileset" value={t.id} options={sets} onChange={setId} />
    <Select label="Layer" value={layer} options={[{ id: 'ground', name: 'On the ground' }, { id: 'detail', name: 'On top of the ground' }, { id: 'over', name: 'Above people' }]} onChange={(l) => { setLayer(l); if (sel) setTool({ brush: { ...sel, layer: l } }) }} />
    <Sheet t={t} selected={sel ? { tile: sel.tile, w: sel.w, h: sel.h } : null} onSelect={(s) => pickBrush({ kind: 'tiles', tileset: t.id, ...s, layer })} />
    <p className="hint">Drag across tiles to pick up several at once.</p>
  </>
}

/** A tile sheet you can select a rectangle of tiles on. */
export function Sheet({ t, selected, onSelect, zoom = 2, overlay }: { t: Tileset; selected: { tile: number; w: number; h: number } | null; onSelect: (s: { tile: number; w: number; h: number }) => void; zoom?: number; overlay?: (c: CanvasRenderingContext2D) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const from = useRef<[number, number] | null>(null)
  const rows = Math.ceil(t.count / t.columns)
  useEffect(() => {
    const f = () => {
      const cv = ref.current, img = image(t.image)
      if (!cv) return
      cv.width = t.columns * 16 * 2; cv.height = rows * 16 * 2
      const c = cv.getContext('2d')!
      c.scale(2, 2); c.imageSmoothingEnabled = false
      if (img) c.drawImage(img, 0, 0)
      overlay?.(c)
      if (selected) { const x = (selected.tile % t.columns) * 16, y = Math.floor(selected.tile / t.columns) * 16; for (const [s, w] of [['#000', 3], ['#ffd23f', 1.5]] as const) { c.strokeStyle = s; c.lineWidth = w; c.strokeRect(x + 0.5, y + 0.5, selected.w * 16 - 1, selected.h * 16 - 1) } }
    }
    f()
    return onImage(f)
  })
  const at = (e: { clientX: number; clientY: number }): [number, number] => { const r = ref.current!.getBoundingClientRect(); return [Math.max(0, Math.min(t.columns - 1, Math.floor(((e.clientX - r.left) / r.width) * t.columns))), Math.max(0, Math.min(rows - 1, Math.floor(((e.clientY - r.top) / r.height) * rows)))] }
  const pick = ([x, y]: [number, number]) => { const [fx, fy] = from.current!; onSelect({ tile: Math.min(fy, y) * t.columns + Math.min(fx, x), w: Math.abs(x - fx) + 1, h: Math.abs(y - fy) + 1 }) }
  const cur = selected ?? { tile: 0, w: 1, h: 1 }
  return <div className="sheet"><canvas ref={ref} tabIndex={0} aria-label={`${t.name} tiles. Tile ${cur.tile + 1} of ${t.count} selected. Arrow keys move.`} style={{ width: t.columns * 16 * zoom }}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); pick(at(e)) }} onPointerMove={(e) => { if (from.current) pick(at(e)) }} onPointerUp={() => { from.current = null }}
    onKeyDown={(e) => { const d = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -t.columns, ArrowDown: t.columns } as Record<string, number>)[e.key]; if (d) { e.preventDefault(); const n = cur.tile + d; if (n >= 0 && n < t.count) onSelect({ tile: n, w: 1, h: 1 }) } }} /></div>
}
