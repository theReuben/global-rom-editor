/**
 * Turning gates: arms on a post, pushed round by walking into them. The post
 * stands on the top left corner of its tile, so the arms lie between tiles.
 */
import { DELTA, kindAt, type Dir, type GameMap, type GateObject, type Project } from './project'

/** up, right, down, left: the way an arm points, clockwise. */
type Way = 0 | 1 | 2 | 3
/** The tiles each arm sweeps on its way round, nearest the post first, as steps from the post's tile. */
const SWEEP: Record<'cw' | 'ccw', [number, number][][]> = {
  cw: [[[0, -1], [1, -2]], [[0, 0], [1, 0]], [[-1, 0], [-1, 1]], [[-1, -1], [-2, -1]]],
  ccw: [[[-1, -1], [-1, -2]], [[0, -1], [1, -1]], [[0, 0], [0, 1]], [[-1, 0], [-2, 0]]],
}
const mod = (n: number) => ((n % 4) + 4) % 4 as Way

/** The arm someone runs into on stepping onto a tile, if this gate has one there. */
export function armHit(g: GateObject, turn: number, x: number, y: number, dir: Dir): 'cw' | 'ccw' | null {
  const [dx, dy] = DELTA[dir], ax = x - g.x, ay = y - g.y
  let arm: Way, far: number
  if (dy) {
    // Crossing the line the post is on: rows above and below it.
    if (ay !== (dy < 0 ? -1 : 0) || ax < -2 || ax > 1) return null
    arm = ax < 0 ? 3 : 1; far = ax < 0 ? -ax : ax + 1
  } else {
    if (ax !== (dx < 0 ? -1 : 0) || ay < -2 || ay > 1) return null
    arm = ay < 0 ? 0 : 2; far = ay < 0 ? -ay : ay + 1
  }
  if (g.arms[mod(arm - turn)] < far) return null
  if (dy) return (dy < 0) === (arm === 3) ? 'cw' : 'ccw'
  return (dx > 0) === (arm === 0) ? 'cw' : 'ccw'
}

/** Walls stop a gate; people and things don't. */
export function canTurn(p: Project, m: GameMap, g: GateObject, turn: number, way: 'cw' | 'ccw'): boolean {
  return g.arms.every((len, i) => SWEEP[way][mod(i + turn)].slice(0, len).every(([dx, dy]) => {
    const x = g.x + dx, y = g.y + dy
    return x >= 0 && y >= 0 && x < m.w && y < m.h && kindAt(p, m, x, y) !== 'wall'
  }))
}
export const turned = (turn: number, way: 'cw' | 'ccw') => mod(turn + (way === 'cw' ? 1 : -1))

/** Draws a gate with its post at (x, y); `turn` can be part of the way round. */
export function drawGate(c: CanvasRenderingContext2D, g: GateObject, turn: number, x: number, y: number) {
  c.save()
  c.translate(x, y)
  c.rotate((turn * Math.PI) / 2)
  g.arms.forEach((len, i) => {
    if (!len) return
    c.save()
    c.rotate((i * Math.PI) / 2)
    const l = len * 16 - 2
    c.fillStyle = '#5a3418'; c.fillRect(-3, -l, 6, l)
    c.fillStyle = '#c88848'; c.fillRect(-2, -l + 1, 4, l - 1)
    c.fillStyle = '#e8b070'; c.fillRect(-2, -l + 1, 1, l - 1)
    c.fillStyle = '#8a5428'; for (let k = 7; k < l; k += 8) c.fillRect(-2, -k, 4, 1)
    c.restore()
  })
  c.fillStyle = '#403848'; c.fillRect(-4, -3, 8, 6); c.fillRect(-3, -4, 6, 8)
  c.fillStyle = '#b8b8c8'; c.fillRect(-3, -2, 6, 4); c.fillRect(-2, -3, 4, 6)
  c.fillStyle = '#f0f0f8'; c.fillRect(-2, -2, 2, 2)
  c.restore()
}
