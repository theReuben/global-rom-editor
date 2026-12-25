/** The scene that plays before the title: shots of pictures that move, one after another. */
import { artFile } from './art'
import { frameOf } from './ui'
import { drawText, wrapText } from './font'
import type { Images } from './images'
import { musicFor, type Opening, type OpeningLayer, type OpeningPose, type OpeningShot, type Project } from './project'

type Ctx = CanvasRenderingContext2D
export const layerFile = (p: Project, l: OpeningLayer) => (l.species ? (p.species[l.species]?.sprites[l.back ? 'back' : 'front'] ?? '') : artFile(p, l.image))
export const openingLength = (o: Opening) => o.shots.reduce((n, s) => n + s.seconds, 0)
export const openingFiles = (p: Project, o: Opening) => o.shots.flatMap((s) => s.layers.map((l) => layerFile(p, l)))
/** Which shot is on at a moment, and how far into it. */
export function shotAt(o: Opening, t: number): { shot: OpeningShot; at: number; index: number } | null {
  for (let i = 0; i < o.shots.length; i++) { if (t < o.shots[i].seconds) return { shot: o.shots[i], at: t, index: i }; t -= o.shots[i].seconds }
  return null
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k
/** Where a picture is, some way into its shot. */
export function poseAt(l: OpeningLayer, at: number, seconds: number): OpeningPose {
  const wait = Math.min(l.wait ?? 0, seconds), len = Math.max(0.01, l.takes ?? seconds - wait), t = Math.max(0, Math.min(1, (at - wait) / len)), k = l.smooth ? t * t * (3 - 2 * t) : t
  return { x: mix(l.from.x, l.to.x, k), y: mix(l.from.y, l.to.y, k), size: mix(l.from.size, l.to.size, k), show: mix(l.from.show, l.to.show, k) }
}
/** How big a picture is on screen before its own size is applied. Pictures larger than the screen are fitted over it. */
export function fitOf(l: OpeningLayer, w: number, h: number, W: number, H: number): number {
  return l.fill ? Math.max(W / w, H / h) : 1
}
const FADE = 0.4

export function drawShot(c: Ctx, W: number, H: number, p: Project, images: Images, shot: OpeningShot, at: number) {
  c.fillStyle = shot.color; c.fillRect(0, 0, W, H)
  for (const l of shot.layers) {
    const file = layerFile(p, l), img = images.get(file)
    if (!img) continue
    const q = poseAt(l, at, shot.seconds)
    if (q.show <= 0.01) continue
    // Pokémon pictures can hold two frames, one under the other.
    const f = l.species ? frameOf(img) : { w: img.width, h: img.height }, k = (fitOf(l, f.w, f.h, W, H) * q.size) / 100
    const w = Math.max(1, Math.round(f.w * k)), h = Math.max(1, Math.round(f.h * k)), x = Math.round((q.x / 100) * W - w / 2), y = Math.round((q.y / 100) * H - h / 2)
    c.save()
    c.globalAlpha = Math.min(1, q.show / 100)
    if (l.repeat) for (let i = ((x % w) - w) % w; i < W; i += w) c.drawImage(img, 0, 0, f.w, f.h, i, y, w, h)
    else {
      if (l.flip) { c.translate(x * 2 + w, 0); c.scale(-1, 1) }
      c.drawImage(img, 0, 0, f.w, f.h, x, y, w, h)
    }
    c.restore()
  }
  if (shot.text) {
    const lines = wrapText(shot.text.replace(/\{title\}/gi, p.title).replace(/\{author\}/gi, p.author), Math.floor((W - 24) / (shot.big ? 2 : 1))), k = shot.big ? 2 : 1, step = 14 * k
    const top = shot.textAt === 'top' ? 14 : shot.textAt === 'middle' ? Math.round((H - lines.length * step) / 2) : H - 12 - lines.length * step
    lines.forEach((t, i) => drawText(c, t, W / 2, top + i * step, { align: 'center', scale: k, color: '#ffffff', shadow: '#181828' }))
  }
  const cover = (color: string, a: number) => { if (a > 0) { c.globalAlpha = a; c.fillStyle = color; c.fillRect(0, 0, W, H); c.globalAlpha = 1 } }
  const inn = shot.start === 'cut' ? 0 : 1 - at / FADE, out = shot.end === 'cut' ? 0 : 1 - (shot.seconds - at) / FADE
  cover(shot.start === 'white' ? '#ffffff' : '#000000', Math.min(1, inn)); cover(shot.end === 'white' ? '#ffffff' : '#000000', Math.min(1, out))
}

export const pose = (x = 50, y = 50, size = 100, show = 100): OpeningPose => ({ x, y, size, show })
/** Ways to move, so nobody has to begin with numbers. */
export const MOTIONS: { id: string; name: string; set: (l: OpeningLayer) => Pick<OpeningLayer, 'from' | 'to'> }[] = [
  { id: 'still', name: 'Stay still', set: (l) => ({ from: { ...l.to }, to: { ...l.to } }) },
  { id: 'left', name: 'Slide in from the left', set: (l) => ({ from: { ...l.to, x: -30 }, to: { ...l.to, show: 100 } }) },
  { id: 'right', name: 'Slide in from the right', set: (l) => ({ from: { ...l.to, x: 130 }, to: { ...l.to, show: 100 } }) },
  { id: 'up', name: 'Rise from below', set: (l) => ({ from: { ...l.to, y: 140 }, to: { ...l.to, show: 100 } }) },
  { id: 'down', name: 'Drop from above', set: (l) => ({ from: { ...l.to, y: -40 }, to: { ...l.to, show: 100 } }) },
  { id: 'closer', name: 'Come closer', set: (l) => ({ from: { ...l.to, size: Math.round(l.to.size * 0.6) }, to: { ...l.to } }) },
  { id: 'away', name: 'Move away', set: (l) => ({ from: { ...l.to, size: Math.round(l.to.size * 1.6) }, to: { ...l.to } }) },
  { id: 'appear', name: 'Fade in', set: (l) => ({ from: { ...l.to, show: 0 }, to: { ...l.to, show: 100 } }) },
  { id: 'vanish', name: 'Fade out', set: (l) => ({ from: { ...l.to, show: 100 }, to: { ...l.to, show: 0 } }) },
  { id: 'scroll', name: 'Scroll past', set: (l) => ({ from: { ...l.to, x: 100, show: 100 }, to: { ...l.to, x: 0, show: 100 } }) },
]

/** An opening to start from, made with what the game already has. */
export function exampleOpening(p: Project): Opening {
  const mons = Object.values(p.species).filter((s) => s.sprites.front).slice(0, 3)
  const layer = (n: number, species: string, from: OpeningPose, to: OpeningPose, more: Partial<OpeningLayer> = {}): OpeningLayer => ({ id: `layer${n}`, species, from, to, ...more })
  const shot = (id: string, x: Partial<OpeningShot>): OpeningShot => ({ id, seconds: 3, color: '#101828', layers: [], start: 'black', end: 'black', ...x })
  const [a, b, c] = [mons[0], mons[1] ?? mons[0], mons[2] ?? mons[0]].map((s) => s?.id)
  return { music: musicFor(p, 'title'), shots: [
    shot('shot1', { text: p.author ? '{author} presents' : 'Long ago…', textAt: 'middle', seconds: 2.5 }),
    ...(a ? [shot('shot2', { color: '#203860', layers: [layer(1, a, pose(-30, 55, 200), pose(35, 55, 200), { smooth: true, takes: 1.2 }), layer(2, b, pose(130, 45, 150), pose(75, 45, 150), { smooth: true, wait: 0.8, takes: 1.2 })], text: 'Every journey starts with a friend.' }),
      shot('shot3', { color: '#784028', end: 'white', layers: [layer(1, c, pose(50, 55, 100), pose(50, 55, 300), { smooth: true })] })] : []),
  ] }
}
