/** Daylight and weather, drawn over the world and behind battles. */
import type { Weather } from './project'

type Ctx = CanvasRenderingContext2D
/** Hour → what the light multiplies colours by. */
const LIGHT: [number, [number, number, number]][] = [
  [0, [116, 126, 188]], [4.5, [116, 126, 188]], [6, [214, 176, 190]], [7.5, [255, 236, 214]], [9, [255, 255, 255]], [16.5, [255, 255, 255]], [18, [255, 214, 170]], [19.5, [208, 146, 156]], [21, [126, 132, 192]], [24, [116, 126, 188]],
]
export function lightAt(hour: number): [number, number, number] {
  const h = ((hour % 24) + 24) % 24, i = Math.max(1, LIGHT.findIndex(([t]) => t > h)), [a, x] = LIGHT[i - 1], [b, y] = LIGHT[i], k = (h - a) / (b - a)
  return [0, 1, 2].map((c) => Math.round(x[c] + (y[c] - x[c]) * k)) as [number, number, number]
}
export function multiply(c: Ctx, W: number, H: number, [r, g, b]: [number, number, number]) {
  if (r + g + b >= 765) return
  c.save()
  c.globalCompositeOperation = 'multiply'
  c.fillStyle = `rgb(${r},${g},${b})`
  c.fillRect(0, 0, W, H)
  c.restore()
}

/** Scatters the same specks every time, so weather needs no memory between frames. */
const speck = (i: number, salt: number) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x) }
const wrap = (v: number, n: number) => ((v % n) + n) % n

/** `x`, `y`: how far the view has scrolled, so weather stays in the world as you walk. */
export function drawWeather(c: Ctx, W: number, H: number, kind: Weather, t: number, x = 0, y = 0) {
  const each = (n: number, f: (i: number, px: number, py: number) => void, vx: number, vy: number, pad = 12) => {
    for (let i = 0; i < n; i++) {
      const speed = 0.75 + speck(i, 3) * 0.5
      f(i, Math.round(wrap(speck(i, 1) * (W + pad * 2) + t * vx * speed - x, W + pad * 2) - pad), Math.round(wrap(speck(i, 2) * (H + pad * 2) + t * vy * speed - y, H + pad * 2) - pad))
    }
  }
  const area = (W * H) / 38400
  c.save()
  switch (kind) {
    case 'rain': case 'storm': {
      const heavy = kind === 'storm'
      multiply(c, W, H, heavy ? [150, 160, 190] : [196, 204, 222])
      c.fillStyle = 'rgba(200,224,255,.75)'
      each(Math.round((heavy ? 110 : 60) * area), (_, px, py) => { for (let k = 0; k < 4; k++) c.fillRect(px - k, py + k * 3, 1, 3) }, -2.2, heavy ? 9 : 6.5)
      if (!heavy) break
      // Two quick flashes now and then.
      const s = t % 420
      if (s < 5 || (s > 9 && s < 14)) { c.fillStyle = 'rgba(240,240,255,.5)'; c.fillRect(0, 0, W, H) }
      break
    }
    case 'snow':
      c.fillStyle = '#ffffff'
      each(Math.round(55 * area), (i, px, py) => { const d = speck(i, 4) > 0.6 ? 3 : 2; c.fillRect(px + Math.round(Math.sin(t / 30 + i) * 4), py, d, d) }, -0.3, 0.8)
      break
    case 'ash':
      multiply(c, W, H, [226, 222, 222])
      c.fillStyle = '#b8b4b4'
      each(Math.round(45 * area), (i, px, py) => c.fillRect(px + Math.round(Math.sin(t / 40 + i) * 3), py, 2, speck(i, 4) > 0.5 ? 2 : 1), -0.25, 0.45)
      break
    case 'sandstorm':
      c.fillStyle = 'rgba(206,170,100,.34)'; c.fillRect(0, 0, W, H)
      c.fillStyle = 'rgba(238,210,146,.8)'
      each(Math.round(70 * area), (i, px, py) => c.fillRect(px, py, 5 + Math.round(speck(i, 5) * 7), 1), 7, 1.1)
      break
    case 'fog':
      c.fillStyle = 'rgba(228,234,240,.3)'; c.fillRect(0, 0, W, H)
      c.fillStyle = 'rgba(244,247,250,.2)'
      for (let i = 0; i < 9; i++) {
        const w = 90 + speck(i, 1) * 90, h = 14 + speck(i, 2) * 16, px = wrap(speck(i, 3) * (W + 220) + t * (0.12 + speck(i, 5) * 0.22) - x, W + 220) - 200, py = Math.round(wrap(speck(i, 4) * (H + 40) - y, H + 40) - 30)
        for (let j = 0; j < h; j += 2) { const half = Math.round((w / 2) * Math.sqrt(1 - ((j - h / 2) / (h / 2 + 1)) ** 2)); c.fillRect(Math.round(px + w / 2 - half), py + j, half * 2, 2) }
      }
      break
    case 'sun': {
      const glow = 0.13 + Math.sin(t / 50) * 0.03
      c.fillStyle = `rgba(255,226,140,${glow})`; c.fillRect(0, 0, W, H)
      c.fillStyle = `rgba(255,248,210,${glow * 0.8})`
      for (let i = 0; i < 3; i++) for (let j = 0; j < H; j += 2) c.fillRect(Math.round(W - 30 - i * 52 - j * 0.55 + Math.sin(t / 90 + i) * 6), j, 18 + i * 5, 2)
      break
    }
    case 'shade': multiply(c, W, H, [186, 192, 206]); break
    case 'petals':
      each(Math.round(24 * area), (i, px, py) => { c.fillStyle = i % 3 ? '#f8b8d0' : '#fcdce8'; const turn = Math.floor(t / 10 + i) % 3; c.fillRect(px + Math.round(Math.sin(t / 26 + i) * 6), py, turn ? 3 : 2, turn === 2 ? 1 : 2) }, -0.7, 0.7)
      break
    case 'bubbles':
      multiply(c, W, H, [140, 190, 236])
      c.fillStyle = 'rgba(224,244,255,.8)'
      each(Math.round(16 * area), (i, px, py) => { px += Math.round(Math.sin(t / 20 + i) * 3); const d = speck(i, 4) > 0.5 ? 4 : 3; c.fillRect(px + 1, py, d - 2, 1); c.fillRect(px, py + 1, 1, d - 2); c.fillRect(px + d - 1, py + 1, 1, d - 2); c.fillRect(px + 1, py + d - 1, d - 2, 1) }, 0, -0.6)
  }
  c.restore()
}
/** The battle effect each one brings, by the simulator's name; the rest are only for show. */
export const BATTLE_WEATHER: Partial<Record<Weather, string>> = { rain: 'raindance', storm: 'raindance', snow: 'hail', sandstorm: 'sandstorm', sun: 'sunnyday' }
