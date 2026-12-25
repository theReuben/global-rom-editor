/** Every outdoor map side by side; drag them together to join them. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { placeMap, snap } from '../../engine/area'
import { regionOf, type Placed } from '../../engine/region'
import type { GameMap } from '../../engine/project'
import { edit, onImage, openMap, useProject } from '../store'
import { Button, Dialog, Empty, toast } from '../ui'
import { drawMap } from './draw'

/** One picture per map, a few pixels to a tile. */
const small = new WeakMap<GameMap, HTMLCanvasElement>()
export function World({ onClose }: { onClose: () => void }) {
  const p = useProject(), region = useMemo(() => regionOf(p), [p])
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(() => Math.max(1, Math.min(8, Math.floor(Math.min(1000 / (region.w + 20), 560 / (region.h + 20))))))
  const [held, setHeld] = useState<{ id: string; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null)
  const [at, setAt] = useState<string>('')
  const [, redraw] = useState(0)
  const PAD = 12, W = (region.w + PAD * 2) * zoom, H = (region.h + PAD * 2) * zoom
  useEffect(() => onImage(() => { for (const m of region.maps) small.delete(m.map); redraw((n) => n + 1) }), [region])
  useEffect(() => {
    const c = cv.current?.getContext('2d')
    if (!c) return
    c.canvas.width = W; c.canvas.height = H
    const show = (m: GameMap, x: number, y: number) => {
      let pic = small.get(m)
      if (!pic) {
        const full = document.createElement('canvas'); full.width = m.w * 16; full.height = m.h * 16
        drawMap(full.getContext('2d')!, p, m)
        pic = document.createElement('canvas'); pic.width = m.w * 4; pic.height = m.h * 4
        pic.getContext('2d')!.drawImage(full, 0, 0, pic.width, pic.height)
        small.set(m, pic)
      }
      const l = (x + PAD) * zoom, t = (y + PAD) * zoom, w = m.w * zoom, h = m.h * zoom
      c.drawImage(pic, l, t, w, h)
      c.lineWidth = m.id === at ? 3 : 1; c.strokeStyle = m.id === at ? '#ffd23f' : 'rgba(0,0,0,.6)'; c.strokeRect(l, t, w, h)
      c.font = '600 12px system-ui'
      const tw = c.measureText(m.name).width
      if (w > 28) { c.save(); c.beginPath(); c.rect(l, t, Math.max(w, 60), h); c.clip(); c.fillStyle = 'rgba(20,20,30,.75)'; c.fillRect(l + 2, t + 2, tw + 8, 17); c.fillStyle = '#fff'; c.fillText(m.name, l + 6, t + 15); c.restore() }
    }
    for (const r of region.maps) if (r.map.id !== held?.id || !held.moved) show(r.map, r.x, r.y)
    if (held?.moved) {
      const m = p.maps[held.id], to = snap(region, held.id, held.x, held.y)
      if (to) { c.fillStyle = 'rgba(255,210,63,.45)'; c.fillRect((to.x + PAD) * zoom, (to.y + PAD) * zoom, m.w * zoom, m.h * zoom) }
      c.globalAlpha = 0.8; show(m, held.x, held.y); c.globalAlpha = 1
    }
  })
  const spot = (e: { clientX: number; clientY: number }): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [(e.clientX - r.left) / zoom - PAD, (e.clientY - r.top) / zoom - PAD] }
  const under = ([x, y]: [number, number]): Placed | undefined => [...region.maps].reverse().find((r) => x >= r.x && y >= r.y && x < r.x + r.map.w && y < r.y + r.map.h)
  const open = (id: string) => { openMap(id); onClose() }
  const put = (id: string, x: number, y: number) => {
    let names: string[] = []
    edit(`Move ${p.maps[id].name}`, (d) => { names = placeMap(d, region, id, x, y).map((n) => d.maps[n].name) })
    toast(names.length ? `${p.maps[id].name} now joins ${names.join(' and ')}.` : `${p.maps[id].name} stands on its own.`, { undo: true })
  }
  return <Dialog title="World" size="full" onClose={onClose} actions={<><Button onClick={() => setZoom(Math.max(1, zoom - 1))} disabled={zoom <= 1} aria-label="Zoom out">−</Button><Button onClick={() => setZoom(Math.min(12, zoom + 1))} disabled={zoom >= 12} aria-label="Zoom in">+</Button><span className="spring" /><Button look="primary" onClick={onClose}>Done</Button></>}>
    <p className="hint">Drag a map against another to join them, or away to separate it. Double-click to open one. With the keyboard, joins are under Map settings.</p>
    {!region.maps.length ? <Empty title="No outdoor maps yet">Indoor maps and caves aren't shown here.</Empty> : <div className="worldbox" ref={box}>
      <canvas ref={cv} data-testid="world" style={{ width: W, height: H, cursor: held ? 'grabbing' : 'grab' }} aria-label={`World map with ${region.maps.length} maps`}
        onDoubleClick={(e) => { const m = under(spot(e)); if (m) open(m.map.id) }}
        onPointerDown={(e) => { const s = spot(e), r = under(s); setAt(r?.map.id ?? ''); if (r) { e.currentTarget.setPointerCapture(e.pointerId); setHeld({ id: r.map.id, dx: s[0] - r.x, dy: s[1] - r.y, x: r.x, y: r.y, moved: false }) } }}
        onPointerMove={(e) => { if (!held) return; const [x, y] = spot(e), nx = Math.round(x - held.dx), ny = Math.round(y - held.dy); if (held.moved || Math.abs(nx - held.x) + Math.abs(ny - held.y) > 1) setHeld({ ...held, x: nx, y: ny, moved: true }) }}
        onPointerUp={() => { if (held?.moved) put(held.id, held.x, held.y); setHeld(null) }} onPointerCancel={() => setHeld(null)} /></div>}
    {at && p.maps[at] && <div className="row"><strong>{p.maps[at].name}</strong><Button small onClick={() => open(at)}>Open</Button></div>}
  </Dialog>
}
