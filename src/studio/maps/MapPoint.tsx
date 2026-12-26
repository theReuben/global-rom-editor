/** Click a tile on any map: used for doors, warps and the starting place. */
import { useEffect, useRef, useState } from 'react'
import { onImage, useProject } from '../store'
import { Button, Check, Dialog, Picker } from '../ui'
import { mapChoices } from '../lists'
import { drawMap, drawObject } from './draw'

type Point = { map: string; x: number; y: number }
export function MapPoint({ title, value, onPick, onClose, plain, stay }: { title: string; value: Point; onPick: (p: Point, both: boolean) => void; onClose: () => void; plain?: boolean; /** Only this map. */ stay?: boolean }) {
  const p = useProject()
  const [at, setAt] = useState<Point>({ map: value.map, x: value.x, y: value.y })
  const [both, setBoth] = useState(true)
  const ref = useRef<HTMLCanvasElement>(null)
  const m = p.maps[at.map]
  const z = m ? Math.max(1, Math.min(3, Math.floor(Math.min(820 / (m.w * 16), 460 / (m.h * 16)) * 2) / 2)) : 1
  useEffect(() => {
    const draw = () => {
      const cv = ref.current
      if (!cv || !m) return
      cv.width = m.w * 16; cv.height = m.h * 16
      const c = cv.getContext('2d')!
      drawMap(c, p, m)
      for (const o of m.objects) drawObject(c, p, o)
      c.strokeStyle = '#000'; c.lineWidth = 4; c.strokeRect(at.x * 16, at.y * 16, 16, 16)
      c.strokeStyle = '#ffd23f'; c.lineWidth = 2; c.strokeRect(at.x * 16, at.y * 16, 16, 16)
    }
    draw()
    return onImage(draw)
  }, [p, m, at])
  const move = (dx: number, dy: number) => setAt({ ...at, x: Math.max(0, Math.min(m.w - 1, at.x + dx)), y: Math.max(0, Math.min(m.h - 1, at.y + dy)) })
  return <Dialog title={title} size="large" onClose={onClose} actions={<>{!plain && <Check label="Also lead back here" checked={both} onChange={setBoth} />}<span className="spring" /><Button onClick={onClose}>Cancel</Button><Button look="primary" disabled={!m} onClick={() => onPick(at, both && !plain)}>Use this spot</Button></>}>
    {!stay && <Picker label="Map" value={at.map} choices={() => mapChoices(p)} onChange={(map) => setAt({ map, x: Math.floor(p.maps[map].w / 2), y: Math.floor(p.maps[map].h / 2) })} />}
    <p className="hint">Click a tile, or use the arrow keys.</p>
    {m && <div className="pointbox"><canvas ref={ref} tabIndex={0} aria-label={`${m.name}, spot ${at.x}, ${at.y}`} style={{ width: m.w * 16 * z, height: m.h * 16 * z, cursor: 'crosshair' }}
      onKeyDown={(e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; if (d) { e.preventDefault(); move(...d) } }}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt({ ...at, x: Math.floor(((e.clientX - r.left) / r.width) * m.w), y: Math.floor(((e.clientY - r.top) / r.height) * m.h) }) }} /></div>}
  </Dialog>
}
