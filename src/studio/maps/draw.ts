/** Draws maps for the editor; the runtime has its own camera-based drawing. */
import { cellSlot, cellTile, DELTA, isWater, kindAt, LAYERS, TILE, type Dir, type GameMap, type LayerName, type MapObject, type Project, type Stamp, type Tileset } from '../../engine/project'
import type { Clip } from '../../engine/area'
import { drawGate } from '../../engine/gates'
import { spriteFrame } from '../../engine/images'
import { image } from '../store'

export function drawTile(c: CanvasRenderingContext2D, t: Tileset | undefined, tile: number, x: number, y: number) {
  const img = t && tile >= 0 ? image(t.image) : null
  if (img) c.drawImage(img, (tile % t!.columns) * TILE, Math.floor(tile / t!.columns) * TILE, TILE, TILE, x, y, TILE, TILE)
}
export function drawMap(c: CanvasRenderingContext2D, p: Project, m: GameMap, dx = 0, dy = 0, only?: LayerName) {
  for (const l of LAYERS) {
    if (only && only !== l) continue
    const cells = m.layers[l]
    for (let i = 0; i < cells.length; i++) if (cells[i]) drawTile(c, p.tilesets[m.tilesets[cellSlot(cells[i])]], cellTile(cells[i]), dx + (i % m.w) * TILE, dy + Math.floor(i / m.w) * TILE)
  }
}
export function drawStamp(c: CanvasRenderingContext2D, t: Tileset, s: Stamp, x: number, y: number) {
  for (const l of LAYERS) s.layers[l]?.forEach((tile, i) => tile >= 0 && drawTile(c, t, tile, x + (i % s.w) * TILE, y + Math.floor(i / s.w) * TILE))
}

export function drawClip(c: CanvasRenderingContext2D, p: Project, k: Clip, x: number, y: number) {
  for (const l of LAYERS) k.layers[l].forEach((v, i) => v && drawTile(c, p.tilesets[k.tilesets[cellSlot(v)]], cellTile(v), (x + (i % k.w)) * TILE, (y + Math.floor(i / k.w)) * TILE))
  for (const o of k.objects) drawObject(c, p, { ...o, x: o.x + x, y: o.y + y })
}

const MARK: Record<string, [string, string]> = { door: ['#2f6fed', 'D'], sign: ['#8a5a00', 'S'], trigger: ['#8b3fc7', 'T'], item: ['#c2410c', 'I'] }
export function drawObject(c: CanvasRenderingContext2D, p: Project, o: MapObject) {
  const x = o.x * TILE, y = o.y * TILE
  if (o.kind === 'character') {
    const s = p.characters[o.sprite], img = s && image(s.image)
    if (img) {
      const f = spriteFrame(s, o.dir, 0), px = x + 8 - s.frameW / 2, py = y + 16 - s.frameH
      c.save()
      if (f.flip) { c.translate(px * 2 + s.frameW, 0); c.scale(-1, 1) }
      c.drawImage(img, f.sx, f.sy, s.frameW, s.frameH, px, py, s.frameW, s.frameH)
      c.restore()
      return
    }
  }
  if (o.kind === 'item') { const img = image(p.items[o.item]?.icon); if (img) { c.globalAlpha = o.hidden ? 0.5 : 1; c.drawImage(img, x - 1, y - 3, 18, 18); c.globalAlpha = 1; return } }
  if (o.kind === 'gate') { drawGate(c, o, o.turn, x, y); return }
  const [color, letter] = MARK[o.kind] ?? ['#c2410c', '?']
  const w = o.kind === 'trigger' ? o.w : 1, h = o.kind === 'trigger' ? o.h : 1
  c.globalAlpha = o.kind === 'trigger' ? 0.35 : 0.8
  c.fillStyle = color
  c.fillRect(x + 1, y + 1, w * 16 - 2, h * 16 - 2)
  c.globalAlpha = 1
  c.fillStyle = '#fff'
  c.font = 'bold 10px system-ui'
  c.textAlign = 'center'; c.textBaseline = 'middle'
  c.fillText(letter, x + w * 8, y + h * 8 + 0.5)
}

export function drawKinds(c: CanvasRenderingContext2D, p: Project, m: GameMap) {
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const k = kindAt(p, m, x, y), forced = m.solid[y * m.w + x]
      const color = k === 'wall' || k === 'counter' ? 'rgba(214,40,57,.45)' : k === 'waterfall' ? 'rgba(40,200,230,.5)' : k === 'deep' ? 'rgba(20,40,140,.55)' : isWater(k) ? 'rgba(40,90,214,.45)' : k === 'grass' || k === 'cave' ? 'rgba(20,130,60,.4)' : k.startsWith('ledge') ? 'rgba(220,150,20,.5)' : k !== 'floor' ? 'rgba(150,80,200,.45)' : ''
      if (color) { c.fillStyle = color; c.fillRect(x * 16, y * 16, 16, 16) }
      if (k === 'wall') { c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x * 16 + 5, y * 16 + 5); c.lineTo(x * 16 + 11, y * 16 + 11); c.moveTo(x * 16 + 11, y * 16 + 5); c.lineTo(x * 16 + 5, y * 16 + 11); c.stroke() }
      const way = /-(up|down|left|right)$/.exec(k)?.[1] as Dir | undefined
      if (way && !k.startsWith('ledge')) { const [dx, dy] = DELTA[way], cx = x * 16 + 8, cy = y * 16 + 8; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx - dx * 4, cy - dy * 4); c.lineTo(cx + dx * 4, cy + dy * 4); c.moveTo(cx + dx * 4 - (dx || 1) * 3, cy + dy * 4 - (dy || 1) * 3); c.lineTo(cx + dx * 4, cy + dy * 4); c.lineTo(cx + dx * 4 - (dx || -1) * 3, cy + dy * 4 - (dy || -1) * 3); c.stroke() }
      const shut = m.edges?.[y * m.w + x] ?? 0
      if (shut) { c.fillStyle = '#fff'; if (shut & 1) c.fillRect(x * 16 + 13, y * 16, 6, 16); if (shut & 2) c.fillRect(x * 16, y * 16 + 13, 16, 6); c.fillStyle = '#d6283a'; if (shut & 1) c.fillRect(x * 16 + 14, y * 16, 4, 16); if (shut & 2) c.fillRect(x * 16, y * 16 + 14, 16, 4) }
      if (forced >= 3) { c.fillStyle = 'rgba(255,190,60,.5)'; c.fillRect(x * 16, y * 16, 16, 16); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); for (const o of [4, 12]) { if (forced === 3) { c.moveTo(x * 16, y * 16 + o); c.lineTo(x * 16 + 16, y * 16 + o) } else { c.moveTo(x * 16 + o, y * 16); c.lineTo(x * 16 + o, y * 16 + 16) } } c.stroke() }
      else if (forced) { c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.strokeRect(x * 16 + 1.5, y * 16 + 1.5, 13, 13) }
    }
}
