import { describe, expect, it } from 'vitest'
import { gen3EncodeText } from '../src/core/text'
import { pixelsOf } from '../src/import/png'
import { findDecor } from '../src/import/rom-decor'
import { furniturePic, standing, type Half } from '../src/import/tiles'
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
    // Evenly spaced, but the colours don't follow each picture: some other list.
    const other = frames(true)
    for (let i = 0; i < 10; i++) { const o = 0x200 + i * 8 + 4, v = other[o] | (other[o + 1] << 8); other[o] = (v - 0x80) & 255; other[o + 1] = (v - 0x80) >> 8 }
    expect(findFrames(other)).toEqual([])
  })
  it('finds the places behind battles and draws them', () => {
    expect(findScenes(scenes(10))).toHaveLength(10)
    expect(findScenes(scenes(6))).toEqual([])
    const files = new Map<string, Uint8Array>(), said: string[] = [], { art, scenes: s } = readRomArt(scenes(10), 'rom-x', 'Test', files, (_, w) => said.push(w))
    expect(s).toEqual({ field: 'rom-x-scene1', water: 'rom-x-scene5', cave: 'rom-x-scene8', indoor: 'rom-x-scene9' })
    expect(pixelsOf(files.get(art[s.field!].file)!)).toMatchObject({ w: 240, h: 112 })
    expect(said).toEqual(['text box frames', 'fonts'])
  })
  it('reads the older games’ font from their list of fonts', () => {
    const b = new Uint8Array(0x10000), at = 0x2000, w = 0x1200
    ;[0, 1, 2, 4, 1, 2, 3, 0, 1, 2, 0, 1, 2, 3].forEach((k, i) => b.set([k, 0, 0, 0, ...ptr(i === 10 ? at : 0x9000), 0x40, 0, 0x20, 0], 0x1000 + i * 12))
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') { const n = gen3EncodeText(c)![0], wide = c === 'i' ? 2 : 6; for (let x = 0; x < wide; x++) b[at + n * 64 + (x >> 1)] |= 15 << ((x & 1) * 4); b[w + n] = wide }
    expect(findFonts(b)).toMatchObject([{ at, slim: true }])
    const { art } = readRomArt(b, 'rom-x', 'Test', new Map(), () => {})
    expect(art['rom-x-font1'].letters).toMatchObject({ A: [0xbb, 6], i: [0xdd, 2] })
    b.fill(1, w, w + 254)
    expect(findFonts(b)).toEqual([])
  })
  it('believes a font only when its letters are as wide as it says', () => {
    expect(findFonts(font()).map((f) => f.at)).toEqual([0x2000])
    expect(findFonts(font(false))).toEqual([])
    const { art } = readRomArt(font(), 'rom-x', 'Test', new Map(), () => {})
    expect(art['rom-x-font1'].letters).toMatchObject({ A: [0xbb, 6], i: [0xdd, 3] })
  })
})

describe('furniture', () => {
  const list = (rows: number) => {
    const b = new Uint8Array(0x8000)
    b.set([...gen3EncodeText('Nice.')!, 0xff], 0x100); b.set([5, 0, 6, 0], 0x120)
    for (let i = 0; i < rows; i++) {
      const o = 0x1000 + i * 32, wall = i === 2
      b[o] = i; b.set([...gen3EncodeText(`THING ${Math.max(1, i) % 10}`)!, 0xff], o + 1)
      b.set([wall ? 3 : 0, wall ? 1 : 0, 0, 0xb8, 0x0b], o + 17); b.set(ptr(0x100), o + 24); b.set(ptr(0x120), o + 28)
    }
    return b
  }
  it('is a list that counts up from nothing', () => {
    const l = findDecor(list(60))
    expect(l).toHaveLength(60)
    expect(l[2]).toEqual({ name: 'THING 2', desc: 'Nice.', price: 3000, rule: 3, w: 2, h: 1, tiles: [5, 6] })
    expect(findDecor(list(20))).toEqual([])
  })
  it('is drawn from the top layer of its tiles, with an even width kept in line', () => {
    const half: Half = { tiles: new Uint8Array(128).fill(3, 64), meta: Uint16Array.from([1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), attr: new Uint32Array(2), pals: [[0, 1, 2, 3].map((v) => [v * 8, 0, 0])] }
    const pic = pixelsOf(furniturePic(half, half, [0, 1], 2, 1)!)!
    expect([pic.w, pic.h]).toEqual([48, 16])
    expect([pic.px[0], pic.px[16] > 0, pic.px[24], pic.px[48 * 8 + 16], pic.px[48 * 8 + 40] > 0]).toEqual([0, true, 0, 0, true])
    expect(furniturePic(half, half, [9], 1, 1)).toBeNull()
  })
  it('stands, lies flat or hangs as the original has it', () => {
    expect([standing(0, 3, 2), standing(1, 3, 3), standing(2, 1, 2), standing(3, 2, 1)]).toEqual([{ wide: 3, deep: 2 }, { on: 'flat', wide: 3, deep: 3 }, {}, { on: 'wall', wide: 2 }])
  })
})
