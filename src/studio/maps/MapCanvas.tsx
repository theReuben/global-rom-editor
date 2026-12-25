import { useCallback, useEffect, useRef, useState } from 'react'
import { rectCells } from '../../engine/build'
import { neighbours } from '../../engine/world'
import { TILE, type MapObject } from '../../engine/project'
import { edit, editMap, onImage, sealHistory, select, studio, useStudio } from '../store'
import { Icon, Popover } from '../ui'
import { playFrom } from '../play'
import { clearArea, copy, deleteObject, drop, duplicateObject, erase, fillFrom, hasClip, holdClip, paintArea, paintCells, setEdge, setWalk } from './actions'
import { drawClip, drawKinds, drawMap, drawObject, drawStamp, drawTile } from './draw'
import { dragging, DRAG_TYPE, EDGE, setTool, tool, useTool, type Brush } from './tool'

const PAD = 6 * TILE
type Drag =
  | { mode: 'stroke'; key: string; last: [number, number]; value: number }
  | { mode: 'rect' | 'area'; from: [number, number] }
  | { mode: 'object'; id: string; dx: number; dy: number; moved: boolean; key: string }
  | { mode: 'pan'; x: number; y: number; left: number; top: number }

/** Tiles between two points, so quick strokes have no gaps. */
function line([x0, y0]: [number, number], [x1, y1]: [number, number]): [number, number][] {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
  return Array.from({ length: n + 1 }, (_, i) => [Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n)])
}

export function MapCanvas() {
  const p = useStudio((s) => s.project), mapId = useStudio((s) => s.mapId), selection = useStudio((s) => s.selection), rev = useStudio((s) => s.assetRev)
  const view = useTool()
  const m = p.maps[mapId]
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<[number, number] | null>(null)
  const [drag, setDragState] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const setDrag = (d: Drag | null) => { dragRef.current = d; setDragState(d) }
  const [ghost, setGhost] = useState<Brush | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; at: [number, number]; object?: MapObject } | null>(null)
  const [space, setSpace] = useState(false)
  const [drawn, redraw] = useState(0)
  const cache = useRef<{ key: unknown[]; c: HTMLCanvasElement } | null>(null)
  const z = view.zoom
  const W = m.w * TILE + PAD * 2, H = m.h * TILE + PAD * 2

  useEffect(() => onImage(() => { cache.current = null; redraw((n) => n + 1) }), [])
  useEffect(() => { cache.current = null }, [rev])
  // Start each map centred.
  useEffect(() => {
    const b = box.current!
    const fit = Math.min((b.clientWidth - 32) / (m.w * TILE), (b.clientHeight - 32) / (m.h * TILE))
    setTool({ zoom: Math.max(1, Math.min(3, Math.floor(fit * 2) / 2)) })
    requestAnimationFrame(() => { b.scrollLeft = (b.scrollWidth - b.clientWidth) / 2; b.scrollTop = (b.scrollHeight - b.clientHeight) / 2 })
  }, [mapId])

  const active = ghost ?? (view.tool === 'paint' || view.tool === 'rect' || view.tool === 'fill' ? view.brush : null)

  useEffect(() => {
    const cv = canvas.current!
    const k = z * devicePixelRatio
    cv.width = Math.round(W * k); cv.height = Math.round(H * k)
    const c = cv.getContext('2d')!
    c.imageSmoothingEnabled = false
    c.setTransform(k, 0, 0, k, PAD * k, PAD * k)
    // Joined maps show faintly around the edge so roads can be lined up.
    c.save()
    c.beginPath(); c.rect(-PAD, -PAD, W, H); c.clip()
    c.globalAlpha = 0.45
    for (const n of neighbours(p, m)) drawMap(c, p, n.map, n.dx * TILE, n.dy * TILE)
    c.restore()
    const key = [m.layers, m.w, m.h, m.tilesets, p.tilesets]
    if (!cache.current || key.some((v, i) => v !== cache.current!.key[i])) {
      const off = document.createElement('canvas')
      off.width = m.w * TILE; off.height = m.h * TILE
      drawMap(off.getContext('2d')!, p, m)
      cache.current = { key, c: off }
    }
    c.fillStyle = '#20202c'; c.fillRect(0, 0, m.w * TILE, m.h * TILE)
    c.drawImage(cache.current.c, 0, 0)
    if (view.tool === 'walk') drawKinds(c, p, m)
    if (view.grid || view.tool === 'walk') {
      c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = 1 / z
      c.beginPath()
      for (let x = 0; x <= m.w; x++) { c.moveTo(x * TILE, 0); c.lineTo(x * TILE, m.h * TILE) }
      for (let y = 0; y <= m.h; y++) { c.moveTo(0, y * TILE); c.lineTo(m.w * TILE, y * TILE) }
      c.stroke()
    }
    c.globalAlpha = view.tool === 'select' || view.tool === 'test' ? 1 : 0.65
    for (const o of [...m.objects].sort((a, b) => a.y - b.y)) drawObject(c, p, o)
    c.globalAlpha = 1
    if (p.start.map === m.id) {
      const x = p.start.x * TILE, y = p.start.y * TILE
      c.fillStyle = '#12805c'; c.beginPath(); c.arc(x + 8, y + 8, 7, 0, 7); c.fill()
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x + 6, y + 4); c.lineTo(x + 12, y + 8); c.lineTo(x + 6, y + 12); c.fill()
    }
    const outline = (x: number, y: number, w: number, h: number, color: string) => {
      c.lineWidth = 3 / z; c.strokeStyle = 'rgba(0,0,0,.6)'; c.strokeRect(x * TILE, y * TILE, w * TILE, h * TILE)
      c.lineWidth = 1.5 / z; c.strokeStyle = color; c.strokeRect(x * TILE, y * TILE, w * TILE, h * TILE)
    }
    const sel = selection?.map === m.id && m.objects.find((o) => o.id === selection.object)
    if (sel) outline(sel.x, sel.y, sel.kind === 'trigger' ? sel.w : 1, sel.kind === 'trigger' ? sel.h : 1, '#ffd23f')
    if (view.area?.map === m.id) { c.fillStyle = 'rgba(80,150,255,.18)'; c.fillRect(view.area.x * TILE, view.area.y * TILE, view.area.w * TILE, view.area.h * TILE); outline(view.area.x, view.area.y, view.area.w, view.area.h, '#6fb1ff') }
    if (hover) {
      const [hx, hy] = hover
      if (drag?.mode === 'rect' || drag?.mode === 'area') outline(Math.min(hx, drag.from[0]), Math.min(hy, drag.from[1]), Math.abs(hx - drag.from[0]) + 1, Math.abs(hy - drag.from[1]) + 1, '#fff')
      else if (active) {
        c.globalAlpha = 0.75
        const t = 'tileset' in active ? p.tilesets[active.tileset] : undefined
        let w = 1, h = 1
        if (active.kind === 'stamp') { const s = t?.stamps.find((s) => s.id === active.id); if (s) { drawStamp(c, t!, s, hx * TILE, hy * TILE); w = s.w; h = s.h } }
        if (active.kind === 'terrain') { const q = t?.terrains.find((s) => s.id === active.id); if (q) drawTile(c, t, q.tiles[0], hx * TILE, hy * TILE) }
        if (active.kind === 'tiles') { w = active.w; h = active.h; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) drawTile(c, t, active.tile + j * t!.columns + i, (hx + i) * TILE, (hy + j) * TILE) }
        if (active.kind === 'clip') { drawClip(c, p, active.clip, hx, hy); w = active.clip.w || 1; h = active.clip.h || 1 }
        if (active.kind === 'object') drawObject(c, p, { kind: active.object, id: '', name: '', x: hx, y: hy, sprite: active.sprite, dir: 'down', w: 1, h: 1, item: Object.keys(p.items)[0] } as unknown as MapObject)
        c.globalAlpha = 1
        outline(hx, hy, w, h, '#fff')
      } else if (view.tool !== 'select') outline(hx, hy, 1, 1, view.tool === 'erase' ? '#ff8c82' : '#fff')
    }
  }, [p, m, z, view, hover, selection, drag, active, W, H, rev, drawn])

  const cellAt = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.current!.getBoundingClientRect()
    return [Math.floor(((e.clientX - r.left) / tool().zoom - PAD) / TILE), Math.floor(((e.clientY - r.top) / tool().zoom - PAD) / TILE)]
  }, [])
  const objectAt = (x: number, y: number): MapObject | undefined => {
    const hit = (o: MapObject, tall: boolean) => o.kind === 'trigger' ? x >= o.x && y >= o.y && x < o.x + o.w && y < o.y + o.h : o.x === x && (o.y === y || (tall && o.kind === 'character' && o.y === y + 1))
    // People first, then what is under them; heads count as part of the person.
    const order = [...m.objects].sort((a, b) => Number(a.kind === 'trigger') - Number(b.kind === 'trigger'))
    return order.find((o) => hit(o, false)) ?? order.find((o) => hit(o, true))
  }
  const zoomBy = (f: number, at?: { clientX: number; clientY: number }) => {
    const b = box.current!, r = b.getBoundingClientRect()
    const px = at ? at.clientX - r.left : b.clientWidth / 2, py = at ? at.clientY - r.top : b.clientHeight / 2
    const old = tool().zoom, next = Math.max(0.5, Math.min(6, Math.round((old + f) * 2) / 2))
    if (next === old) return
    const cx = (b.scrollLeft + px) / old, cy = (b.scrollTop + py) / old
    setTool({ zoom: next })
    requestAnimationFrame(() => { b.scrollLeft = cx * next - px; b.scrollTop = cy * next - py })
  }

  useEffect(() => {
    const b = box.current!
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.5 : -0.5, e) } }
    b.addEventListener('wheel', wheel, { passive: false })
    const typing = (e: KeyboardEvent) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || !!document.querySelector('dialog[open]')
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return
      const { selection: s } = studio()
      if (e.code === 'Space' && (e.target === document.body || b.contains(e.target as Node))) { e.preventDefault(); setSpace(true) }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase()
        if ((k === 'c' || k === 'x') && !String(getSelection() ?? '') && copy(k === 'x')) e.preventDefault()
        if (k === 'v' && hasClip()) { e.preventDefault(); holdClip() }
        if (k === 'a' && b.contains(document.activeElement)) { e.preventDefault(); const q = studio().project.maps[studio().mapId]; select(null); setTool({ tool: 'select', area: { map: q.id, x: 0, y: 0, w: q.w, h: q.h } }) }
        if (e.key === 'd' && s) { e.preventDefault(); duplicateObject(s.map, s.object) }
        if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomBy(0.5) }
        if (e.key === '-') { e.preventDefault(); zoomBy(-0.5) }
        return
      }
      const t = ({ v: 'select', b: 'paint', r: 'rect', g: 'fill', e: 'erase', c: 'walk', t: 'test' } as const)[e.key.toLowerCase()]
      if (t) setTool({ tool: t, area: null })
      if (e.key === 'Escape') { select(null); setTool({ tool: 'select', area: null }) }
      if ((e.key === 'Delete' || e.key === 'Backspace') && s) { e.preventDefault(); deleteObject(s.map, s.object) }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && tool().area?.map === studio().mapId) { e.preventDefault(); clearArea() }
      const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
      if (d && s && b.contains(document.activeElement)) { e.preventDefault(); moveTo(s.object, d[0], d[1], true, `nudge:${s.object}`) }
    }
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpace(false) }
    window.addEventListener('keydown', down); window.addEventListener('keyup', up)
    return () => { b.removeEventListener('wheel', wheel); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  function moveTo(id: string, x: number, y: number, relative: boolean, key: string) {
    const map = studio().mapId, o = studio().project.maps[map].objects.find((o) => o.id === id)
    if (!o) return
    const q = studio().project.maps[map]
    const nx = Math.max(0, Math.min(q.w - 1, relative ? o.x + x : x)), ny = Math.max(0, Math.min(q.h - 1, relative ? o.y + y : y))
    if (nx === o.x && ny === o.y) return
    // A door carries the way back with it, so exits keep leading to the doorstep.
    if (o.kind === 'door') edit(`Move ${o.name}`, (p) => {
      for (const other of Object.values(p.maps)) for (const d of other.objects) if (d.kind === 'door' && d.to?.map === map && d.to.x === o.x && d.to.y === o.y) { d.to.x = nx; d.to.y = ny }
      const me = p.maps[map].objects.find((d) => d.id === id)!
      me.x = nx; me.y = ny
    }, key)
    else editMap(`Move ${o.name}`, map, (d) => { const t = d.objects.find((t) => t.id === id)!; t.x = nx; t.y = ny }, key)
  }

  const down = (e: React.PointerEvent) => {
    box.current!.focus({ preventScroll: true })
    if (e.button === 1 || space) {
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId)
      return setDrag({ mode: 'pan', x: e.clientX, y: e.clientY, left: box.current!.scrollLeft, top: box.current!.scrollTop })
    }
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const at = cellAt(e), [x, y] = at
    const inside = x >= 0 && y >= 0 && x < m.w && y < m.h
    const key = `stroke:${Date.now()}`
    switch (view.tool) {
      case 'select': {
        const o = objectAt(x, y)
        select(o ? { map: m.id, object: o.id } : null)
        if (tool().area) setTool({ area: null })
        if (!o) setDrag({ mode: 'area', from: at })
        else setDrag({ mode: 'object', id: o.id, dx: x - o.x, dy: y - o.y, moved: false, key })
        return
      }
      case 'test': if (inside) playFrom({ map: m.id, x, y }); return
      case 'paint':
        if (view.brush.kind === 'stamp' || view.brush.kind === 'clip' || view.brush.kind === 'object') return drop(m.id, view.brush, x, y)
        paintCells(m.id, view.brush, [at], key)
        return setDrag({ mode: 'stroke', key, last: at, value: 0 })
      case 'erase': erase(m.id, [at], key); return setDrag({ mode: 'stroke', key, last: at, value: 0 })
      case 'walk': {
        if (!inside) return
        if (view.mark === EDGE) {
          const r = e.currentTarget.getBoundingClientRect(), fx = (e.clientX - r.left) / (r.width / m.w) - x - 0.5, fy = (e.clientY - r.top) / (r.height / m.h) - y - 0.5
          return setEdge(m.id, x, y, Math.abs(fx) > Math.abs(fy) ? (fx > 0 ? 'right' : 'left') : fy > 0 ? 'down' : 'up')
        }
        const value = view.mark ?? (m.solid[y * m.w + x] + 1) % 3
        setWalk(m.id, [at], value, key)
        return setDrag({ mode: 'stroke', key, last: at, value })
      }
      case 'fill': if (inside) fillFrom(m.id, view.brush, x, y); return
      case 'rect': return setDrag({ mode: 'rect', from: at })
    }
  }
  const move = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (d?.mode === 'pan') { box.current!.scrollLeft = d.left - (e.clientX - d.x); box.current!.scrollTop = d.top - (e.clientY - d.y); return }
    const at = cellAt(e)
    if (!hover || at[0] !== hover[0] || at[1] !== hover[1]) setHover(at)
    if (d?.mode === 'object') { const nx = at[0] - d.dx, ny = at[1] - d.dy; d.moved = true; moveTo(d.id, nx, ny, false, d.key) }
    if (d?.mode === 'stroke' && (at[0] !== d.last[0] || at[1] !== d.last[1])) {
      const cells = line(d.last, at)
      d.last = at
      if (view.tool === 'paint') paintCells(m.id, view.brush, cells, d.key)
      if (view.tool === 'erase') erase(m.id, cells, d.key)
      if (view.tool === 'walk') setWalk(m.id, cells, d.value, d.key)
    }
  }
  const up = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (d?.mode === 'rect' || d?.mode === 'area') {
      const at = cellAt(e)
      const x0 = Math.max(0, Math.min(at[0], d.from[0])), y0 = Math.max(0, Math.min(at[1], d.from[1])), x1 = Math.min(m.w - 1, Math.max(at[0], d.from[0])), y1 = Math.min(m.h - 1, Math.max(at[1], d.from[1]))
      if (d.mode === 'area') { if (x1 >= x0 && y1 >= y0 && (at[0] !== d.from[0] || at[1] !== d.from[1])) setTool({ area: { map: m.id, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } }) }
      else if (x1 >= x0 && y1 >= y0) paintArea(m.id, view.brush, rectCells(x0, y0, x1 - x0 + 1, y1 - y0 + 1), 'Fill rectangle')
    }
    if (d) sealHistory()
    setDrag(null)
  }

  const item = (label: string, icon: string, run: () => void) => <button type="button" role="menuitem" onClick={() => { setMenu(null); run() }}><Icon name={icon} size={16} />{label}</button>
  const cursor = drag?.mode === 'pan' ? 'grabbing' : space ? 'grab' : view.tool === 'select' ? (hover && objectAt(...hover) ? 'move' : 'default') : 'crosshair'
  return <div className="mapbox" ref={box} tabIndex={0} aria-label={`${m.name} map. Use the arrow keys to move the selected object.`}>
    <div className="mapcenter"><canvas ref={canvas} data-testid="map" style={{ width: W * z, height: H * z, cursor }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { if (!dragRef.current) setHover(null) }}
      onContextMenu={(e) => { e.preventDefault(); const at = cellAt(e); if (at[0] < 0 || at[1] < 0 || at[0] >= m.w || at[1] >= m.h) return; const o = objectAt(...at); if (o) select({ map: m.id, object: o.id }); setMenu({ x: e.clientX, y: e.clientY, at, object: o }) }}
      onDragOver={(e) => { if (!e.dataTransfer.types.includes(DRAG_TYPE)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; const at = cellAt(e); setGhost(dragging.brush); if (!hover || at[0] !== hover[0] || at[1] !== hover[1]) setHover(at) }}
      onDragLeave={() => { setGhost(null); setHover(null) }}
      onDrop={(e) => { const b = dragging.brush; setGhost(null); if (!b) return; e.preventDefault(); drop(m.id, b, ...cellAt(e)); dragging.brush = null }} /></div>
    {menu && <Popover anchor={menu} onClose={() => setMenu(null)} width={220}><div className="menu" role="menu">
      {item('Play from here', 'play', () => playFrom({ map: m.id, x: menu.at[0], y: menu.at[1] }))}
      {item('Start the game here', 'flag', () => edit('Move the starting point', (p) => { Object.assign(p.start, { map: m.id, x: menu.at[0], y: menu.at[1] }) }))}
      {(menu.object || view.area?.map === m.id) && <>{item('Copy', 'copy', () => copy())}{item('Cut', 'copy', () => copy(true))}</>}
      {hasClip() && item('Paste here', 'import', () => { holdClip(); drop(m.id, tool().brush, ...menu.at) })}
      {menu.object && item(`Duplicate ${menu.object.name}`, 'copy', () => duplicateObject(m.id, menu.object!.id))}
      {menu.object && item(`Delete ${menu.object.name}`, 'trash', () => deleteObject(m.id, menu.object!.id))}
    </div></Popover>}
  </div>
}
