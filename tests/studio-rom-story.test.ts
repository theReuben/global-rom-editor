import { describe, expect, it } from 'vitest'
import { gen3EncodeText } from '../src/core/text'
import { findMenus, findStarters, findTutors, RomLines } from '../src/import/rom-story'
import { FAMILIES } from '../src/import/rom-tables'
import { GATE_MAPS, OLDER, PUZZLES, TRIPS } from '../src/import/rom-puzzles'

const half = (v: number) => [v & 255, v >> 8], ptr = (o: number) => [o & 255, (o >> 8) & 255, (o >> 16) & 255, 8]
const text = (s: string) => [...gen3EncodeText(s)!, 0xff], F = FAMILIES.emerald
const op = (name: string) => F.commands.findIndex((c) => c.split(' ')[0] === name)

describe('a ROM\'s scripts as lines', () => {
  const b = new Uint8Array(0x1000)
  // Invented: a check, some words, a walk, and a jump.
  b.set([op('checkflag'), ...half(0x50), op('goto_if'), 1, ...ptr(0x200), op('loadword'), 0, ...ptr(0x300), op('callstd'), 4, op('applymovement'), ...half(3), ...ptr(0x400), op('waitmovement'), ...half(0), op('setvar'), ...half(0x4001), ...half(7), op('end')], 0x100)
  b.set([op('setflag'), ...half(0x51), op('end')], 0x200)
  b.set(text('GOOD DAY'), 0x300)
  b.set([F.steps.indexOf('walk_up'), F.steps.indexOf('walk_left'), 0xfe], 0x400)
  const l = new RomLines(b, F, false, [])
  it('writes them the way source files do', () => {
    const [lines, at] = l.find(l.script(0x100))!, all = lines.slice(at).join('\n')
    expect(at).toBe(0)
    for (const want of [/goto_if_set FLAG_\w+, S_200/, /msgbox T_300/, /applymovement 3, M_400/, /setvar VAR_TEMP_1, 7/, /\bend\b/]) expect(all).toMatch(want)
    expect(l.find('M_400')![0]).toEqual(['walk_up', 'walk_left', 'step_end'])
    expect(l.text('T_300')).toBe('GOOD DAY')
  })
  it('goes everywhere a script can, and looks only there', () => {
    expect([...l.reach([0x100])].sort()).toEqual([0x100, 0x200])
    l.find(l.script(0x100))
    expect(l.at([0x100]).said(/GOOD (\w+)/)).toBe('DAY')
    expect(l.at([0x200]).said(/GOOD (\w+)/)).toBe('')
  })
  it('stops where there is no command, instead of guessing', () => {
    expect(l.read(0x1000)).toBeNull()
    b[0x500] = 0xfd
    expect(l.read(0x500)).toBeNull()
  })
})

describe('what a ROM keeps in tables', () => {
  const menus = (after: boolean) => {
    const b = new Uint8Array(0x4000), n = 50, table = after ? 0x400 : 0x2000, rows = after ? 0x1000 : 0x800
    b.set(text('YES'), 0x100); b.set(text('NO'), 0x110)
    for (let i = 0; i < n; i++) { b.set([...ptr(rows + i * 16), 2, 0, 0, 0], table + i * 8); b.set([...ptr(0x100), 0, 0, 0, 0, ...ptr(0x110), 0, 0, 0, 0], rows + i * 16) }
    return b
  }
  it('finds menus with their choices before or after the table', () => {
    for (const after of [false, true]) { const m = findMenus(menus(after)); expect([m.size, m.get('0')]).toEqual([50, ['YES', 'NO']]) }
    expect(findMenus(new Uint8Array(0x4000)).size).toBe(0)
  })
  const balls = [60, 64, 120, 88, 180, 64], names = [0, 9, 16, 10, 8, 4], mons = [...half(5), ...half(8), ...half(11)]
  it('finds the first Pokémon in either order, and needs both signs', () => {
    const old = new Uint8Array(0x200); old.set([...balls, ...names, ...mons], 0x80)
    const now = new Uint8Array(0x200); now.set([...mons, 0, 0, 9, 9, 9, 9, 9, 9, 9, 9, ...balls], 0x80); now.set(names, 0xc0)
    const lone = new Uint8Array(0x200); lone.set([...mons, 0, 0, 9, 9, 9, 9, 9, 9, 9, 9, ...balls], 0x80)
    expect([findStarters(old), findStarters(now), findStarters(lone)]).toEqual([[5, 8, 11], [5, 8, 11], null])
  })
})

it('puzzle facts are whole', () => {
  expect(OLDER.beams!.switches).toHaveLength(3)
  expect(OLDER.beams!.toggle).toEqual(PUZZLES.beams!.toggle)
  expect(PUZZLES.beams!.switches).toHaveLength(4)
  expect(Object.keys(PUZZLES.doors!.rooms)).toHaveLength(8)
  expect(PUZZLES.arrows.every((a) => typeof a === 'number')).toBe(true)
  expect(Object.keys(PUZZLES.gates).sort()).toEqual(Object.keys(GATE_MAPS).sort())
  expect(TRIPS.emerald.CableCarWarp).toHaveLength(2)
})

it('older names for a routine mean the same thing', () => {
  const old = FAMILIES.ruby, b = new Uint8Array(0x400), at = old.specials.findIndex((n) => n === 'StartRayquazaBattle'), sp = old.commands.findIndex((c) => c.split(' ')[0] === 'special')
  b.set([sp, ...half(at), old.commands.findIndex((c) => c.split(' ')[0] === 'end')], 0x100)
  const l = new RomLines(b, old, false, [])
  expect(at).toBeGreaterThan(0)
  expect(l.find(l.script(0x100))![0].join('\n')).toMatch(/special BattleSetup_StartLegendaryBattle/)
})

describe('tutors', () => {
  const rom = (honest: boolean, gap = 0) => {
    const b = new Uint8Array(0x2000), moves = [5, 14, 25, 34, 38, 68, 69, 102, 118, 135, ...(gap ? [138] : [])]
    moves.forEach((m, i) => b.set(half(m), 0x400 + i * 2))
    for (let i = 1; i < 412; i++) b.set(half(honest ? 1 + (i % 1000) : 0xffff), 0x400 + moves.length * 2 + gap + i * 2)
    return b
  }
  it('finds their moves by who can learn them, or not at all', () => {
    const t = findTutors(rom(true), (n) => n > 0 && n < 355)!
    expect(t.moves).toHaveLength(10)
    expect(t.of(4)).toEqual([5, 25])
    // Eleven moves end off a multiple of four, where some compilers leave a gap.
    expect(findTutors(rom(true, 2), (n) => n > 0 && n < 355)!.of(4)).toEqual([5, 25])
    expect(findTutors(rom(false), (n) => n > 0 && n < 355)).toBeNull()
  })
})
