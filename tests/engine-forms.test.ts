import { describe, expect, it } from 'vitest'
import { GameDex } from '../src/engine/battle/dex'
import { createMon, monStats, type Mon } from '../src/engine/battle/mon'
import { BattleSession, type BattleEvent, type BattleSetup } from '../src/engine/battle/session'
import type { BattleForm, Project } from '../src/engine/project'
import { tinyProject } from './studio-fixture'

const rng = (seed = 1) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), seed / 2 ** 32)

const text = (ev: BattleEvent[]) => ev.flatMap((e) => (e.t === 'msg' ? [e.text] : [])).join('\n')
const shapes = (ev: BattleEvent[]) => ev.flatMap((e) => (e.t === 'form' && e.who === 'you' ? [e.species] : []))

function battle(forms: Omit<BattleForm, 'to'>[], o: { mechanics?: 3 | 6 | 8 | 9; moves?: string[]; foe?: string[]; back?: Omit<BattleForm, 'to'>[]; change?: (p: Project, m: Mon) => void; setup?: Partial<BattleSetup>; hp?: number; level?: number } = {}) {
  const p = tinyProject(), leaf = p.species.leafling
  p.rules.mechanics = o.mechanics ?? 9
  // An id the simulator has a nickname for: this game's own Pokémon has to win.
  p.species.morpekofullbelly = { ...structuredClone(leaf), id: 'morpekofullbelly', name: 'Shifty', evolutions: [], forms: forms.map((f) => ({ to: 'bigleaf', ...f })) }
  p.species.bigleaf = { ...structuredClone(leaf), id: 'bigleaf', name: 'Bigleaf', evolutions: [], stats: { ...leaf.stats, hp: 200, def: 200 }, ...(o.back ? { forms: o.back.map((f) => ({ to: 'morpekofullbelly', ...f })) } : {}) }
  const random = rng(5), gd = new GameDex(p)
  const m = createMon(p, 'morpekofullbelly', o.level ?? 50, gd.ppOf, { random, moves: o.moves ?? ['splash', 'tackle', 'kingsshield', 'raindance'] }), pal = createMon(p, 'leafling', 50, gd.ppOf, { random, moves: ['splash'] })
  o.change?.(p, m)
  if (o.hp) m.hp = Math.floor(m.hp * o.hp)
  const s = new BattleSession(p, new GameDex(p), { party: [m, pal], foes: [createMon(p, 'emberkit', 60, gd.ppOf, { random, moves: o.foe ?? ['splash'] })], seed: [1, 2, 3, 4], random, ...o.setup })
  return { p, m, s, first: s.start(), turn: (slot: number, power?: 'tera' | 'dynamax') => s.act({ kind: 'move', slot, power }), sim: () => (s as any).sim('you', 0) }
}

describe('battle forms', () => {
  it('come and go with the weather', () => {
    const b = battle([{ when: 'weather', weather: 'rain' }])
    expect(shapes(b.turn(3))).toEqual(['bigleaf'])
    expect(shapes([1, 2, 3, 4].flatMap(() => b.turn(0)))).toEqual(['morpekofullbelly'])
    expect(b.m.species).toBe('morpekofullbelly')
  })
  it('follow its health, from the right level and with the right ability', () => {
    expect(shapes(battle([{ when: 'hpBelow', percent: 50 }], { hp: 0.4 }).first)).toEqual(['bigleaf'])
    expect(shapes(battle([{ when: 'hpBelow', percent: 50 }]).first)).toEqual([])
    expect(shapes(battle([{ when: 'hpAbove', percent: 50, level: 60 }]).first)).toEqual([])
    expect(shapes(battle([{ when: 'start', ability: 'levitate' }]).first)).toEqual([])
  })
  it('switch between attacking and guarding', () => {
    const b = battle([{ when: 'attack' }], { back: [{ when: 'move', move: 'kingsshield' }] })
    expect([shapes(b.turn(0)), shapes(b.turn(1)), shapes(b.turn(2)), shapes(b.turn(1))]).toEqual([[], ['bigleaf'], ['morpekofullbelly'], ['bigleaf']])
  })
  it('take turns', () => {
    const b = battle([{ when: 'turn' }], { back: [{ when: 'turn' }] })
    expect([shapes(b.turn(0)), shapes(b.turn(0))]).toEqual([['bigleaf'], ['morpekofullbelly']])
  })
  it('take one hit for free', () => {
    const b = battle([{ when: 'hit', blocks: true }], { foe: ['swift'] }), full = b.m.hp
    expect(shapes(b.turn(0))).toEqual(['bigleaf'])
    expect(b.m.hp).toBe(full)
    b.turn(0)
    expect(b.m.hp).toBeLessThan(full)
  })
  it('need the item they ask for', () => {
    const held = (item: string) => battle([{ when: 'start', item: 'charm', keep: true }], { change: (p, m) => { p.items.charm = { id: 'charm', name: 'Charm', desc: '', pocket: 'items', price: 0, icon: '', effect: { kind: 'held', as: 'leftovers' } }; m.item = item } })
    expect([shapes(held('charm').first), shapes(held('').first)]).toEqual([['bigleaf'], []])
  })
  it('show after coming back in, and leave the right HP behind', () => {
    const b = battle([{ when: 'out' }])
    b.s.act({ kind: 'switch', index: 1 })
    expect(shapes(b.s.act({ kind: 'switch', index: 0 }))).toEqual(['bigleaf'])
    expect(b.sim().maxhp).toBeGreaterThan(monStats(b.p, b.m).hp)
    b.s.act({ kind: 'run' })
    expect(b.m.hp).toBe(monStats(b.p, b.m).hp)
  })
})

describe('Terastallizing and Dynamaxing', () => {
  const allow = (p: Project) => { p.rules.tera = {}; p.rules.dynamax = {} }
  for (const mechanics of [3, 6, 8, 9] as const) it(`work once a battle with generation ${mechanics} rules`, () => {
    const b = battle([{ when: 'dynamax' }], { mechanics, moves: ['splash', 'tackle'], change: (p, m) => { allow(p); m.tera = 'Water' } })
    expect([b.s.powersAt(0), b.s.teraAt(0)]).toEqual([['tera', 'dynamax'], 'Water'])
    const ev = b.turn(0, 'tera')
    expect(text(ev)).toContain('Shifty Terastallized into the Water type!')
    expect(ev).toContainEqual({ t: 'tera', who: 'you', slot: 0, type: 'Water' })
    expect([b.sim().getTypes(), b.s.powersAt(0)]).toEqual([['Water'], ['dynamax']])
    const full = monStats(b.p, b.m).hp, big = b.turn(0, 'dynamax')
    expect([big.some((e) => e.t === 'huge' && e.on), shapes(big)]).toEqual([true, ['bigleaf']])
    expect([b.sim().maxhp, b.m.hp, b.s.powersAt(0)]).toEqual([full * 2, full, []])
    expect(b.s.moves(0)[1].name).toMatch(/^Max /)
    const rest = [b.turn(0), b.turn(0)].flat()
    expect([rest.some((e) => e.t === 'huge' && !e.on), shapes(rest), b.sim().maxhp]).toEqual([true, ['morpekofullbelly'], full])
  })
  it('wait for the item that allows them', () => {
    const with_ = (powers: string[]) => { const b = battle([], { change: (p) => { p.rules.tera = { item: 'orb' } }, setup: { powers } }); return b.s.powersAt(0) }
    expect([with_([]), with_(['orb'])]).toEqual([[], ['tera']])
    expect(battle([]).s.powersAt(0)).toEqual([])
  })
  it('are used by trainers whose Pokémon are set to', () => {
    const p = tinyProject(), gd = new GameDex(p), random = rng(2), t = { ...p.trainers.rival, party: [{ species: 'emberkit', level: 30, moves: ['splash'], item: '', tera: 'Grass' }] }
    const s = new BattleSession(p, gd, { party: [createMon(p, 'leafling', 30, gd.ppOf, { random })], foes: [createMon(p, 'emberkit', 30, gd.ppOf, { random, moves: ['splash'] })], trainer: t, seed: [1, 2, 3, 4], random })
    s.start()
    expect(s.powersAt(0)).toEqual([])
    expect(s.act({ kind: 'move', slot: 0 })).toContainEqual({ t: 'tera', who: 'foe', slot: 0, type: 'Grass' })
  })
})
