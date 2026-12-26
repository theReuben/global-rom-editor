/** Furniture for Secret Bases inside a ROM: a list where every row says its own number. */
import { gen3DecodeText } from '../core/text'
import { ptr, u16, u32, words } from './rom-bytes'
import { SHAPES } from './tiles'

/** `rule`: 0 solid, 1 walked on, 2 only its foot is solid, 3 on a wall, 4 a doll, whose one tile is a sprite's number. */
export interface RomDecor { name: string; desc: string; price: number; rule: number; w: number; h: number; tiles: number[] }
const ROW = 32
export function findDecor(b: Uint8Array): RomDecor[] {
  // Row 0 is a stand-in that looks like row 1.
  const row = (o: number, n: number) => o + ROW <= b.length && b[o] === n && b[o + 1] !== 0xff && b[o + 17] <= 4 && b[o + 18] < SHAPES.length && b[o + 19] <= 7 && ptr(b, o + 24) !== null && ptr(b, o + 28) !== null && !(ptr(b, o + 28)! & 1)
  for (let o = 0; o + ROW * 40 <= b.length; o += 4) {
    if (b[o] !== 0 || b[o + ROW] !== 1 || b[o + ROW * 2] !== 2 || b[o + ROW * 3] !== 3 || !row(o, 0) || u32(b, o + 28) !== u32(b, o + ROW + 28)) continue
    let n = 0
    while (n < 255 && row(o + n * ROW, n)) n++
    if (n < 40) continue
    const out = Array.from({ length: n }, (_, i): RomDecor => {
      const at = o + i * ROW, [w, h] = SHAPES[b[at + 18]], rule = b[at + 17], t = ptr(b, at + 28)!
      return { name: gen3DecodeText(b.subarray(at + 1, at + 17)), desc: words(b, ptr(b, at + 24)!) ?? '', price: u16(b, at + 20), rule, w, h, tiles: Array.from({ length: rule === 4 ? 1 : w * h }, (_, k) => u16(b, t + k * 2)) }
    })
    // Its tiles come out of one half of a tileset, and the names are words.
    if (out.every((d) => /[A-Za-z]{2}/.test(d.name) && (d.rule === 4 || d.tiles.every((v) => v < 512)))) return out
  }
  return []
}
