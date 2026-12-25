import { describe, expect, it } from 'vitest'
import { gen3EncodeText } from '../src/core/text'
import { pixelsOf } from '../src/import/png'
import { findFonts, findFrames, findScenes, readRomArt } from '../src/import/rom-screens'

/* Invented pictures in the games' shapes. */
const ptr = (o: number) => [o & 255, (o >> 8) & 255, (o >> 16) & 255, 8]
/** Squeezed data that only has plain bytes in it. */
const squeeze = (d: number[]) => { const out = [0x10, d.length & 255, (d.length >> 8) & 255, 0]; for (let i = 0; i < d.length; i += 8) out.push(0, ...d.slice(i, i + 8)); return out }
const frames = (turns: boolean, count = 10) => {
  const b = new Uint8Array(0x8000), at = Array.from({ length: count }, (_, i) => (turns ? [0x1000 + i * 320, 0x1000 + i * 320 + 288] : [0x1000 + i * 288, 0x4000 + i * 32]))
  at.forEach(([g, p], i) => { b.fill(0x21, g, g + 288); b[g] = 0x30 + i; for (let k = 0; k < 16; k++) b.set([k * 7 + i, k], p + k * 2); b.set([...ptr(g), ...ptr(p)], 0x200 + i * 8) })
  return b
}
const scenes = (rows: number) => {
  const b = new Uint8Array(0x20000); let at = 0x1000
  const put = (d: number[]) => { const o = at; b.set(d, at); at = (at + d.length + 3) & ~3; return o }
  const tiles = put(squeeze(Array.from({ length: 0x800 }, (_, i) => (i < 32 ? 0 : 0x11)))), map = put(squeeze(Array.from({ length: 0x800 }, (_, i) => (i % 2 ? 0x20 : 1)))), pal = put(squeeze(Array.from({ length: 96 }, (_, i) => (i === 2 ? 31 : 0)))), rush = put(squeeze(Array(32).fill(1)))
  for (let i = 0; i < rows; i++) b.set([tiles, map, rush, rush, pal].flatMap(ptr), 0x200 + i * 20)
  return b
}
const font = (honest = true) => {
  const b = new Uint8Array(0x10000), at = 0x2000
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') {
    const n = gen3EncodeText(c)![0], w = c === 'i' ? 3 : 6, g = at + n * 64
    for (let y = 0; y < 8; y++) { let v = 0; for (let x = 0; x < (honest ? w : 2); x++) v |= (x === 1 ? 1 : 3) << (14 - x * 2); b.set([v & 255, v >> 8], g + y * 2) }
    b[at + 0x8000 + n] = w
  }
  return b
}

describe('screens in a ROM', () => {
  it('finds box frames laid out either way, and only when enough of them line up', () => {
    for (const turns of [false, true]) expect(findFrames(frames(turns))).toHaveLength(10)
    expect(findFrames(frames(false))[2]).toEqual({ gfx: 0x1000 + 576, pal: 0x4040 })
    expect(findFrames(frames(false, 6))).toEqual([])
  })
  it('finds the places behind battles and draws them', () => {
    expect(findScenes(scenes(10))).toHaveLength(10)
    expect(findScenes(scenes(6))).toEqual([])
    const files = new Map<string, Uint8Array>(), said: string[] = [], { art, scenes: s } = readRomArt(scenes(10), 'rom-x', 'Test', files, (_, w) => said.push(w))
    expect(s).toEqual({ field: 'rom-x-scene1', water: 'rom-x-scene5', cave: 'rom-x-scene8', indoor: 'rom-x-scene9' })
    expect(pixelsOf(files.get(art[s.field!].file)!)).toMatchObject({ w: 240, h: 112 })
    expect(said).toEqual(['text box frames', 'fonts'])
  })
  it('believes a font only when its letters are as wide as it says', () => {
    expect(findFonts(font()).map((f) => f.at)).toEqual([0x2000])
    expect(findFonts(font(false))).toEqual([])
    const { art } = readRomArt(font(), 'rom-x', 'Test', new Map(), () => {})
    expect(art['rom-x-font1'].letters).toMatchObject({ A: [0xbb, 6], i: [0xdd, 3] })
  })
})
