import { describe, expect, it } from 'vitest'
import { gen3EncodeText } from '../src/core/text'
import { findCalls, findWords, readRomFrontier, speech, type FrontierNames } from '../src/import/rom-frontier'

/* Everything here is invented; only the shapes are the games'. */
const half = (v: number) => [v & 255, v >> 8], ptr = (o: number) => [...half(o & 0xffff), (o >> 16) & 255, 8], text = (s: string) => [...gen3EncodeText(s)!, 0xff]
const word = (g: number, i: number) => half((g << 9) | i)

/** Lays things down one after the other and says where each went. */
class Layout {
  b = new Uint8Array(0x60000)
  at = 0x200
  put(d: number[]) { this.at = (this.at + 3) & ~3; const o = this.at; this.b.set(d, o); this.at += d.length; return o }
}
const names: FrontierNames = {
  species: (n) => (n > 0 && n < 40 ? `mon${n}` : ''), move: (n) => (n > 0 && n < 90 ? `move${n}` : ''), held: (n) => (n > 200 && n < 260 ? `item${n}` : ''),
  pairs: new Set(Array.from({ length: 50 }, (_, i) => `${i + 7}.${i + 90}`)), speciesName: (n) => `Mon ${n}`, moveName: (n) => `Move ${n}`,
}
function sayings(l: Layout) {
  const list = ['HELLO', 'I', 'AM', 'READY', '!'], at = list.map((s) => l.put(text(s)))
  const rows = l.put(at.flatMap((p, i) => [...ptr(p), i, 0, 0, 0, 1, 0, 0, 0])), values = l.put(Array.from({ length: 5 }, (_, i) => half(i + 1)).flat())
  return l.put(Array.from({ length: 22 }, (_, g) => [...ptr([0, 18, 19, 21].includes(g) ? values : rows), 5, 0, 5, 0]).flat())
}
function rom(change?: (l: Layout) => void, gap: number[] = [0, 0]) {
  const l = new Layout()
  sayings(l)
  const mons = l.put(Array.from({ length: 60 }, (_, i) => [...half(1 + (i % 39)), ...half(1 + i), 0, 0, 0, 0, 0, 0, 1 + (i % 24), 0b000011, i % 25, 0, 0, 0]).flat())
  l.put([0xee, 0xee, 0xee, 0xee])
  l.put([0, 0, ...Array.from({ length: 24 }, (_, i) => half(201 + i)).flat(), 0xee, 0xee])
  const picks = l.put([...Array.from({ length: 60 }, (_, i) => half(i)).flat(), 0xff, 0xff])
  l.put(Array.from({ length: 120 }, (_, i) => { const n = text(`KIM`); return [i % 50, 0, 0, 0, ...n, ...Array(8 - n.length).fill(0), ...word(4, 0), ...word(4, 4), ...Array(4).fill([0xff, 0xff]).flat(), ...word(4, 1), ...word(4, 2), ...word(4, 3), ...Array(3).fill([0xff, 0xff]).flat(), ...word(4, 0), ...Array(5).fill([0xff, 0xff]).flat(), ...ptr(picks)] }).flat())
  l.put([0xee, 0xee, 0xee, 0xee])
  // Pictures, then classes, and nothing that also fits further on.
  l.put([...Array.from({ length: 50 }, (_, i) => i + 90), 0xee, 0xee, ...Array.from({ length: 50 }, (_, i) => i + 7), 0xee, 0xee])
  l.put([...Array.from({ length: 30 }, (_, i) => i), ...gap, ...Array.from({ length: 20 }, (_, i) => i + 30), ...Array.from({ length: 30 }, (_, i) => i + 100), ...gap, ...Array.from({ length: 20 }, (_, i) => i + 130)])
  l.put(Array.from({ length: 7 }, (_, i) => [i + 2, i + 9, 1, 1]).flat())
  l.put(Array.from({ length: 42 }, (_, i) => (Math.floor(i / 6) === 4 ? Array(20).fill(0) : [...half(1 + (i % 39)), ...half(201), 31, 3, 255, 0, 255, 0, 0, 0, ...half(1), ...half(2), ...half(3), ...half(4)])).flat())
  l.put(Array.from({ length: 10 }, (_, r) => [4, 2, 2, 1, 2, 1, 1].flatMap((n, k) => [0, 1, 2, 3].map((j) => (j < n ? 1 + r + k + j : 0)))).flat())
  const says = Array.from({ length: 28 }, (_, i) => l.put(text(`LINE ${i}`)))
  l.at = (l.at + 3) & ~3
  l.put([...Array.from({ length: 7 }, (_, i) => half(800 + i)).flat(), 0, 0, ...says.flatMap(ptr)])
  change?.(l)
  return { b: l.b, mons }
}

describe('the Battle Frontier in a ROM', () => {
  const { b } = rom(), f = readRomFrontier(b, names)!
  it('finds who fights, what they look like and what they say', () => {
    expect(f.fighters).toHaveLength(120)
    expect(f.fighters[3]).toMatchObject({ name: 'KIM', cls: 10, pic: 93, walk: 103, before: 'Hello!', defeat: expect.stringMatching(/^Hello/) })
    expect(f.fighters[33].walk).toBe(133)
  })
  it('reads the lists just as well without gaps between them', () => {
    const g = readRomFrontier(rom(undefined, []).b, names)!
    expect([g.fighters[3].walk, g.fighters[33].walk]).toEqual([103, 133])
  })
  it('gives them six different Pokémon, trained as listed', () => {
    const t = f.fighters[0].team
    expect(t).toHaveLength(6)
    expect(new Set(t.map((m) => m.species)).size).toBe(6)
    expect(t[0]).toMatchObject({ level: 50, item: expect.stringMatching(/^item2/), evs: { hp: 255, atk: 255, def: 0 } })
  })
  it('finds the seven in charge and what a win pays', () => {
    expect(f.heads!.size).toBe(7)
    const all = [...f.heads!.values()]
    expect(all[0]).toMatchObject({ trainer: 800, at: [2, 9] })
    expect(all.map((h) => h.party.length)).toEqual([6, 6, 6, 6, 0, 6, 6])
    const first = [...f.heads!.keys()][0]
    expect([f.award(first, false).slice(0, 3), f.award(first, true)[0], f.award(first, false).length]).toEqual([[1, 2, 3], 2, 10])
  })
  it('leaves out what it can’t be sure of', () => {
    expect(readRomFrontier(new Uint8Array(0x8000), names)).toBeNull()
    // No Trainer elsewhere bears the pictures out.
    const lost = readRomFrontier(b, { ...names, pairs: new Set() })!
    expect([lost.fighters[0].pic, lost.fighters[0].cls]).toEqual([-1, -1])
    // Two lists that fit equally well.
    const twice = readRomFrontier(rom((l) => { l.at += 400; l.put([...Array.from({ length: 50 }, (_, i) => i + 90), 0xee, 0xee, ...Array.from({ length: 50 }, (_, i) => i + 7)]) }).b, names)!
    expect(twice.fighters[0].pic).toBe(-1)
  })
})

describe('words from the list', () => {
  it('are found by their twenty-two groups', () => {
    const l = new Layout(); sayings(l)
    const w = findWords(l.b)!
    expect([w((4 << 9) | 3)?.text, w(0xffff), w((18 << 9) | 2)]).toEqual(['READY', null, { group: 18, index: 2, text: '' }])
    expect(findWords(new Uint8Array(0x1000))).toBeNull()
  })
  it('read like speech', () => { expect([speech(['HELLO', '!', 'I', 'WIN']), speech([])]).toEqual(['Hello! I win.', '']) })
})

describe('people on the phone', () => {
  const book = (rivals: number) => {
    const l = new Layout(), about = l.put(text('OLD FRIEND')), name = l.put(text('PAT')), line = l.put(text('HI THERE'))
    const lines = l.put([...ptr(line), 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0xff, 0xff, 0, 0]), kinds = [0, 0, 0, 0, 0, 0, 0, 0, 3, ...Array(rivals).fill(4)]
    const all = kinds.map((t) => l.put([t, 9, ...half(0x123), ...ptr(about), ...ptr(name), ...ptr(lines), 0, 0, 0, 0, 0, 0, 0, 0]))
    l.put([...all.flatMap(ptr), 0, 0, 0, 0])
    return findCalls(l.b)
  }
  it('are found with what they say and when', () => {
    const calls = book(2)
    expect(calls).toHaveLength(11)
    expect(calls[0]).toMatchObject({ type: 0, who: 9, flag: 0x123, name: 'PAT', about: 'OLD FRIEND', lines: [[expect.any(Number), 0xffff, 0xffff]] })
  })
  it('aren’t guessed at', () => { expect([book(1), findCalls(new Uint8Array(0x1000))]).toEqual([[], []]) })
})
