import { describe, expect, it } from 'vitest'
import { findRegionMap, findSectionNames } from '../src/core/gba/regionmap'
import { lz77Compress } from '../src/core/gba/lz77'
import { buildSpriteViewer } from '../src/core/gba/sprites'
import { Rom } from '../src/core/rom'
import { findTrainerTable } from '../src/core/gba/trainers'
import { itemStrideKnown } from '../src/core/gba/expansion-items'
import { gen3EncodeText } from '../src/core/text'
import { addFromPack, everything } from '../src/import/library'
import { once } from '../src/import/gifts'
import { importRom, isRom } from '../src/import/rom'
import { newGameFlags, unpackRuns, words } from '../src/import/rom-bytes'
import { RomScripts } from '../src/import/rom-scripts'
import { FAMILIES } from '../src/import/rom-tables'
import { walkBlocks, type Block } from '../src/engine/project'
import { holds, type GameState } from '../src/engine/state'
import { makeGen3ExpansionRom, makeGen3Rom } from './fixtures'
import { tinyProject } from './studio-fixture'

const half = (v: number) => [v & 255, v >> 8], ptr = (o: number) => [o & 255, (o >> 8) & 255, (o >> 16) & 255, 8]
const text = (s: string) => [...gen3EncodeText(s)!, 0xff]
/** Invented scripts, with labels for where each part lands. */
function scripts(parts: Record<string, (at: (l: string) => number[]) => number[]>) {
  const where = new Map(Object.keys(parts).map((k, i) => [k, 0x100 + i * 0x80])), b = new Uint8Array(0x2000)
  for (const [k, f] of Object.entries(parts)) b.set(f((l) => ptr(where.get(l)!)), where.get(k)!)
  const reader = (set: number[] = [], received = -1) => new RomScripts(b, FAMILIES.emerald.commands, new Set(set), (i) => (i ? `item${i}` : ''), received)
  return { reader, at: (l: string) => where.get(l)! }
}
const say = (l: number[]) => [0x0f, 0, ...l, 9, 4], give = (item: number, qty: number) => [0x1a, ...half(0x8000), ...half(item), 0x1a, ...half(0x8001), ...half(qty), 9, 0]

describe('reading what people do in a ROM', () => {
  const s = scripts({
    gift: (at) => [0x2b, ...half(0x50), 6, 1, ...at('later'), ...say(at('hello')), ...give(13, 2), 0x29, ...half(0x50), 2],
    later: (at) => [...say(at('again')), 2],
    ask: (at) => [0x0f, 0, ...at('q'), 9, 5, 0x21, ...half(0x800d), ...half(1), 6, 1, ...at('later'), ...say(at('hello')), 2],
    shop: (at) => [0x86, ...at('stock'), 2], stock: () => [...half(4), ...half(5), 0, 0],
    fight: (at) => [0x5c, 0, ...half(9), 0, 0, ...at('hello'), ...at('again'), ...say(at('q')), 2],
    loop: (at) => [5, ...at('loop')], cut: () => [0xfe],
    hello: () => text('HELLO'), again: () => text('AGAIN'), q: () => text('SURE'),
  })
  it('follows the first visit, and the next one', () => {
    const r = s.reader(), first = r.play(s.at('gift'))
    expect(first.blocks).toEqual([{ t: 'say', text: 'HELLO' }, { t: 'giveItem', item: 'item13', qty: 2 }])
    expect(first.flags).toEqual([0x50])
    expect(r.play(s.at('gift'), first.flags).blocks).toEqual([{ t: 'say', text: 'AGAIN' }])
    expect(s.reader([0x50]).play(s.at('gift')).blocks).toEqual([{ t: 'say', text: 'AGAIN' }])
  })
  it('reads questions, shops and fights', () => {
    const r = s.reader()
    expect(r.play(s.at('ask')).blocks).toEqual([{ t: 'ask', text: 'SURE', yes: [{ t: 'say', text: 'AGAIN' }], no: [{ t: 'say', text: 'HELLO' }] }])
    expect(r.play(s.at('shop')).blocks).toEqual([{ t: 'shop', items: ['item4', 'item5'] }])
    expect(r.play(s.at('fight'))).toMatchObject({ fight: { trainer: 9, before: 'HELLO', defeat: 'AGAIN' }, blocks: [{ t: 'say', text: 'SURE' }] })
  })
  it('stops at loops and at bytes that are not commands', () => {
    expect(s.reader().play(s.at('loop')).blocks).toEqual([])
    expect(s.reader().play(s.at('cut')).blocks).toEqual([])
    expect(s.reader().play(0x1ffe).blocks).toEqual([])
  })
})

describe('presents', () => {
  const first: Block[] = [{ t: 'ask', text: 'Want it?', yes: [{ t: 'giveItem', item: 'a', qty: 1 }, { t: 'say', text: 'Enjoy' }], no: [] }]
  it('are given once, and only marked when taken', () => {
    const names: Record<string, string> = {}, [b] = once(first, () => [{ t: 'giveItem', item: 'a', qty: 1 }, { t: 'say', text: 'Hi again' }], 'g', 'Ann', names)
    if (b.t !== 'if') throw new Error('expected a check')
    expect(names).toEqual({ g: "Got Ann's present" })
    expect(b.then).toEqual([{ t: 'say', text: 'Hi again' }])
    expect(b.else).toEqual([{ t: 'ask', text: 'Want it?', yes: [{ t: 'giveItem', item: 'a', qty: 1 }, { t: 'switch', id: 'g', on: true }, { t: 'say', text: 'Enjoy' }], no: [] }])
    const at = (on: boolean) => holds({ switches: { g: on } } as unknown as GameState, b.cond)
    expect([at(false), at(true)]).toEqual([false, true])
  })
  it('leaves everything else alone', () => { const plain: Block[] = [{ t: 'say', text: 'x' }], names = {}; expect(once(plain, () => [], 'g', 'Ann', names)).toBe(plain); expect(names).toEqual({}) })
})

describe('ROM bytes', () => {
  it('reads words, names and gaps', () => {
    const b = Uint8Array.from([...text('AB').slice(0, -1), 0xfe, ...text('CD'), 0xfd, 1, 0xff, 0xfd, 2, 0xff])
    expect([words(b, 0), words(b, 0, true), words(b, 6), words(b, 9)]).toEqual(['AB CD', 'AB\nCD', '{player}', ''])
  })
  it('unpacks run-length frames, or says it cannot', () => {
    // One tile, two frames: 4 bytes then a gap of 28; then 32 bytes in full.
    const b = Uint8Array.from([0, 2, ...half(4), ...half(10), ...half((1 << 9) | (14 << 1) | 1), 1, 2, 3, 4, ...half((15 << 9) | 1), ...Array(32).fill(7)])
    b.set(half(10 - 0), 4)
    const out = unpackRuns(b, 0, 32)
    expect(out && [[...out.subarray(0, 6)], out[32], out[63]]).toEqual([[1, 2, 3, 4, 0, 0], 7, 7])
    expect(unpackRuns(b, 0, 64)).toBeNull()
    expect(unpackRuns(b.subarray(0, 20), 0, 32)).toBeNull()
  })
  it('finds what a new game hides, and does not guess', () => {
    const list = Array.from({ length: 30 }, (_, i) => [0x29, ...half(0x300 + i)]).flat()
    expect(newGameFlags(Uint8Array.from([0, 0, ...list, 2, 0, 0, 0, 0, 0])).size).toBe(30)
    expect(newGameFlags(Uint8Array.from([0, 0, ...list.slice(0, 30), 2, 0, 0, 0, 0, 0])).size).toBe(0)
  })
})

describe('tables in ROMs built from the sources', () => {
  it('counts trainers from the nameless ones at the front', () => {
    const b = new Uint8Array(0x4000), base = 0x400, n = 80
    b.set([0, 0, ...half(5), ...half(1), 0, 0], 0x2000)
    for (let i = 0; i < n; i++) {
      const o = base + i * 40
      b[o + 4] = 0xff
      if (!i) continue
      b[o + 1] = 1; b[o + 32] = 1; b.set(ptr(0x2000), o + 36)
      if (i > 5) b.set(text(`TR${i}`), o + 4)
    }
    b.fill(0xee, base - 40, base)
    expect(findTrainerTable(b)).toEqual({ offset: base, count: n })
  })
  const names = (n: number) => { const b = new Uint8Array(0x4000); for (let i = 0; i < n; i++) b.set(text(`PLACE ${String.fromCharCode(65 + (i % 26))}`), 0x1000 + i * 16); return b }
  it('tells places from a longer menu, by their size', () => {
    const b = names(120)
    for (let i = 0; i < 90; i++) b.set([1, 2, 1, 1, ...ptr(0x1000 + i * 16)], 0x2000 + i * 8)
    for (let i = 0; i < 110; i++) b.set([0, 0, 0, 0, ...ptr(0x1000 + i * 16)], 0x2800 + i * 8)
    expect(findRegionMap(b, [3, 80])).toMatchObject({ offset: 0x2000, count: 90 })
    expect(findRegionMap(b, [3, 95])).toBeNull()
  })
  it('names a hideout after the team each game puts there', () => {
    for (const [code, team] of [['AXVE', 'MAGMA'], ['AXPE', 'AQUA']]) {
      const b = names(120)
      b.set([...code].map((c) => c.charCodeAt(0)), 0xac)
      b.set([0xfd, 8, ...text(' BASE')], 0x1000 + 3 * 16)
      for (let i = 0; i < 90; i++) b.set([1, 2, 1, 1, ...ptr(0x1000 + i * 16)], 0x2000 + i * 8)
      expect(findRegionMap(b, [3, 80])!.name(3).toUpperCase()).toBe(`${team} BASE`)
    }
  })
  it('knows shiny colours from the colours of battle effects', () => {
    const b = new Uint8Array(0x20000), pal = (at: number, c: number) => b.set(lz77Compress(Uint8Array.from({ length: 32 }, (_, i) => (i === 2 ? c : 0))), at)
    b.set(lz77Compress(new Uint8Array(0x800).fill(0x11)), 0x1000)
    pal(0x3000, 1); pal(0x3100, 2); pal(0x3200, 3)
    const list = (at: number, to: number, base: number, n: number, size?: number) => { for (let i = 0; i < n; i++) b.set([...ptr(to), ...(size ? [size & 255, size >> 8] : []), (base + i) & 255, (base + i) >> 8], at + i * 8) }
    list(0x5000, 0x3200, 10048, 241); list(0x8000, 0x1000, 0, 300, 0x800); list(0xa000, 0x3000, 0, 300); list(0xa000 + 2400, 0x3100, 500, 300)
    const v = buildSpriteViewer(new Rom('x.gba', b), 299)!
    expect(v.front(250, false)!.pixels[0] >> 3).toBe(1)
    expect(v.front(250, true)!.pixels[0] >> 3).toBe(2)
  })
  it('reads plain lists of place names only when the length fits', () => {
    const b = names(100), used = Array.from({ length: 100 }, (_, i) => 88 + i)
    for (let i = 0; i < 100; i++) b.set(ptr(0x1000 + i * 16), 0x2000 + i * 4)
    const r = findSectionNames(b, used)
    expect([r?.name(88), r?.name(89), r?.name(87)]).toEqual(['PLACE A', 'PLACE B', ''])
    expect(findSectionNames(b, used.slice(0, 60))).toBeNull()
  })
  it('trusts the longer item entry only when its last word is a pointer or empty', () => {
    const b = new Uint8Array(0x1000), t = { base: 0, stride: 48 }
    b.set(ptr(0x10), 48 + 44)
    expect(itemStrideKnown(b, t, 10)).toBe(true)
    b[96 + 44] = 9
    expect([itemStrideKnown(b, t, 10), itemStrideKnown(b, { base: 0, stride: 52 }, 10)]).toEqual([false, false])
  })
})

describe('importing a ROM', () => {
  it('refuses other files', async () => {
    expect(isRom(new Uint8Array(100))).toBe(false)
    await expect(importRom(new Uint8Array(0x1000), 'a.txt')).rejects.toThrow(/isn't a Game Boy Advance ROM/)
  })
  for (const [name, make, most] of [['an original game', makeGen3Rom, 2], ['an emerald-expansion hack', makeGen3ExpansionRom, 159]] as const) it(`reads ${name}, and says what is missing`, async () => {
    const { pack, files } = await importRom(make(), 'My hack.gba')
    expect(Object.keys(pack.species)).toHaveLength(most)
    expect(pack.species.bulbasaur).toMatchObject({ num: 1, types: ['Grass', 'Poison'], stats: { hp: 45, spe: 45 } })
    expect(files.has(pack.species.bulbasaur.sprites.front)).toBe(true)
    expect(pack.id).toMatch(/^rom-/)
    expect(pack.credits.some((c) => /Nintendo/.test(c.who))).toBe(true)
    expect(pack.notes.join()).toMatch(/Not found in this ROM/)
    const r = addFromPack({ ...tinyProject(), species: {} }, pack, files, everything(pack))
    expect(Object.values(r.project.species).every((s) => s.evolutions.every((e) => r.project.species[e.to]))).toBe(true)
    for (const m of Object.values(r.project.maps)) for (const o of m.objects) if ('script' in o) for (const b of walkBlocks(o.script)) if (b.t === 'giveItem') expect(r.project.items[b.item]).toBeTruthy()
    // The same file gives the same pack.
    expect((await importRom(make(), 'My hack.gba')).pack.hash).toBe(pack.hash)
  })
})
