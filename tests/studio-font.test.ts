import { expect, it } from 'vitest'
import { readSheet } from '../src/engine/font'

/** A 16-across sheet where each letter is a bar as tall as given, on paper of one colour. */
function sheet(cw: number, ch: number, rows: number, draw: (i: number, x: number, y: number) => number) {
  const width = cw * 16, height = ch * rows, data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const c = draw(Math.floor(y / ch) * 16 + Math.floor(x / cw), x % cw, y % ch); data.set([c >> 16, (c >> 8) & 255, c & 255, 255], (y * width + x) * 4) }
  return { width, height, data }
}
it('reads a sheet in computer order, from space, without being told the colours', () => {
  const g = readSheet(sheet(8, 12, 6, (i, x, y) => (i && x >= 2 && x < 5 && y >= 1 && y < 10 ? 0xffffff : 0x203040)))
  expect(g.size).toBe(95)
  // Nine tall, so it moves up one to sit level with the built-in letters.
  const a = g.get('A')!, ys = a.px.map(([, y]) => y)
  expect([a.w, a.step, Math.min(...a.px.map(([x]) => x)), Math.min(...ys), Math.max(...ys)]).toEqual([3, 4, 0, -1, 7])
  expect(g.get(' ')!.px).toEqual([])
})
it('keeps shadows drawn by hand, and widths it is given', () => {
  const g = readSheet(sheet(8, 8, 8, (_, x, y) => (y === 7 ? 0 : x === 1 ? 0x383838 : x === 2 && y > 2 ? 0xd8d8d8 : 0)), { cell: [8, 8], letters: { H: [2, 5] }, ink: '#383838' })
  expect([g.size, g.get('H')!.step, g.get('H')!.px.length, g.get('H')!.shade!.length]).toEqual([1, 5, 7, 4])
})
it('refuses pictures that are not letter sheets', () => {
  expect(() => readSheet({ width: 50, height: 20, data: new Uint8ClampedArray(4000) })).toThrow(/16 letters across/)
})
