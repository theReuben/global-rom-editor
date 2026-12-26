import { describe, expect, it } from 'vitest'
import { calcStats, expForLevel, levelForExp, NATURES, throwBall } from '../src/engine/battle/formulas'
import { GameDex, builtinMoves } from '../src/engine/battle/dex'
import { createMon, monStats, movesAt } from '../src/engine/battle/mon'
import { BattleSession, type BattleEvent } from '../src/engine/battle/session'
import { tinyProject } from './studio-fixture'

const rng = (seed = 1) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), seed / 2 ** 32)
const text = (e: BattleEvent[]) => e.flatMap((x) => (x.t === 'msg' ? [x.text] : [])).join('\n')

function battle(over: { level?: number; foe?: number; trainer?: boolean; mechanics?: 3 | 9; party?: number } = {}) {
  const p = tinyProject()
  p.rules.mechanics = over.mechanics ?? 9
  const gd = new GameDex(p)
  const random = rng(7)
  const party = Array.from({ length: over.party ?? 1 }, () => createMon(p, 'leafling', over.level ?? 20, gd.ppOf, { random }))
  const foes = [createMon(p, 'emberkit', over.foe ?? 5, gd.ppOf, { random })]
  const s = new BattleSession(p, gd, { party, foes, trainer: over.trainer ? p.trainers.rival : null, seed: [1, 2, 3, 4], random })
  return { p, gd, s, party, foes }
}

describe('level formulas', () => {
  it('matches known totals at level 100', () => {
    expect(expForLevel('fast', 100)).toBe(800000)
    expect(expForLevel('mediumFast', 100)).toBe(1000000)
    expect(expForLevel('mediumSlow', 100)).toBe(1059860)
    expect(expForLevel('slow', 100)).toBe(1250000)
    expect(expForLevel('erratic', 100)).toBe(600000)
    expect(expForLevel('fluctuating', 100)).toBe(1640000)
  })
  it('inverts', () => {
    for (const l of [1, 2, 15, 50, 99, 100]) expect(levelForExp('mediumSlow', expForLevel('mediumSlow', l))).toBe(l)
  })
  it('agrees with the simulator on stats, for every nature', () => {
    const { p, gd } = battle()
    for (const nature of Object.keys(NATURES)) {
      const m = { ...createMon(p, 'leafling', 37, gd.ppOf), nature }
      const s = new BattleSession(p, gd, { party: [m], foes: [createMon(p, 'emberkit', 5, gd.ppOf)] })
      const sim = (s as any).sim('you', 0)
      const st = calcStats(p.species.leafling.stats, 37, m.ivs, m.evs, nature)
      expect({ hp: sim.maxhp, ...sim.baseStoredStats }).toEqual(st)
    }
  })
  it('a guaranteed ball always catches, a hopeless one never does', () => {
    const o = { catchRate: 3, bonus: 255, hp: 100, maxHp: 100, status: '' as const, mechanics: 9 }
    expect(throwBall(o, () => 0.99)).toBe(4)
    expect(throwBall({ ...o, bonus: 1 }, () => 0.99)).toBe(0)
  })
})

describe('battles', () => {
  for (const mechanics of [3, 9] as const)
    it(`plays to a win with EXP under Gen ${mechanics} rules`, () => {
      const { s, party } = battle({ mechanics })
      const exp = party[0].exp
      let log = text(s.start())
      expect(log).toContain('A wild Emberkit appeared!')
      for (let i = 0; i < 20 && s.waiting === 'action'; i++) log += '\n' + text(s.act({ kind: 'move', slot: 0 }))
      expect(s.result).toBe('win')
      expect(log).toContain('used Tackle!')
      expect(log).toContain('The wild Emberkit fainted!')
      expect(party[0].exp).toBeGreaterThan(exp)
      expect(party[0].moves[0].pp).toBeLessThan(35)
      expect(log).not.toMatch(/undefined|\{|\[|m0|f0/)
    })

  it('levels up, learns a move and evolves', () => {
    const { s, party } = battle({ level: 7, foe: 30 })
    s.foes[0].hp = 1
    ;(s as any).sim('foe', 0).hp = 1
    ;(s as any).sim('foe', 0).storedStats.spe = 1
    ;(s as any).sim('foe', 0).speed = 1
    s.start()
    const ev = s.act({ kind: 'move', slot: 0 })
    expect(s.result).toBe('win')
    expect(party[0].level).toBeGreaterThan(8)
    expect(party[0].moves.map((m) => m.id)).toContain('vinewhip')
    expect(ev.some((e) => e.t === 'level')).toBe(true)
    party[0].hp = 10
    party[0].level = 16
    expect(s.evolutions()).toMatchObject([{ index: 0, evo: { to: 'thornling' } }])
  })

  it('catches, and a failed throw costs a turn', () => {
    const { p, s } = battle()
    s.start()
    p.species.emberkit.catchRate = 0
    const miss = s.act({ kind: 'ball', item: 'ball' })
    expect(miss.find((e) => e.t === 'ball')).toMatchObject({ caught: false })
    expect(miss.some((e) => e.t === 'move' && e.who === 'foe')).toBe(true)
    p.species.emberkit.catchRate = 255
    s.act({ kind: 'move', slot: 1 })
    p.items.ball.effect = { kind: 'ball', bonus: 255 }
    s.act({ kind: 'ball', item: 'ball' })
    expect(s.result).toBe('caught')
  })

  it('refuses to run from, or catch in, a trainer battle', () => {
    const { s } = battle({ trainer: true })
    s.start()
    expect(text(s.act({ kind: 'run' }))).toContain("can't run")
    expect(text(s.act({ kind: 'ball', item: 'ball' }))).toContain("can't catch")
    expect(s.result).toBeNull()
  })

  it('makes the player replace a fainted Pokémon and remembers damage', () => {
    const { s, party } = battle({ level: 5, foe: 60, party: 2 })
    s.start()
    let ev: BattleEvent[] = []
    for (let i = 0; i < 9 && s.waiting === 'action'; i++) ev = s.act({ kind: 'move', slot: 0 })
    expect(ev.some((e) => e.t === 'faint' && e.who === 'you')).toBe(true)
    expect(s.waiting).toBe('switch')
    expect(party[0].hp).toBe(0)
    s.act({ kind: 'switch', index: 1 })
    expect(s.activeIndex('you')).toBe(1)
    expect(s.waiting).toBe('action')
    for (let i = 0; i < 9 && s.waiting === 'action'; i++) s.act({ kind: 'move', slot: 0 })
    expect(s.result).toBe('lose')
  })

  it('carries HP, status and fainted members into the next battle', () => {
    const { p, gd, party } = battle({ party: 2 })
    party[0].hp = 0
    party[1].hp = 7
    party[1].status = 'par'
    const s = new BattleSession(p, gd, { party, foes: [createMon(p, 'emberkit', 3, gd.ppOf)] })
    const send = s.start().find((e) => e.t === 'send' && e.who === 'you')
    expect(send).toMatchObject({ index: 1, hp: 7, status: 'par' })
    expect(s.canSwitchTo(0)).toBe(false)
  })

  it('heals with an item and lets the foe act', () => {
    const { s, party } = battle()
    s.start()
    s.act({ kind: 'move', slot: 1 })
    party[0].hp = (s as any).sim('you', 0).hp = 5
    const ev = s.act({ kind: 'item', item: 'potion', index: 0 })
    expect(text(ev)).toContain('recovered 20 HP')
    expect(ev.some((e) => e.t === 'move' && e.who === 'foe')).toBe(true)
  })

  it('runs custom moves with the effect they borrow', () => {
    const { p, gd } = battle()
    const m = createMon(p, 'leafling', 60, gd.ppOf, { moves: ['petalstorm'] })
    const s = new BattleSession(p, gd, { party: [m], foes: [createMon(p, 'emberkit', 40, gd.ppOf)], seed: [1, 2, 3, 4] })
    s.start()
    const log = text(s.act({ kind: 'move', slot: 0 }))
    expect(log).toContain('used Petal Storm!')
  })

  it('offers a sensible move list', () => {
    const list = builtinMoves(9)
    expect(list.length).toBeGreaterThan(700)
    expect(list.find((m) => m.id === 'tackle')).toMatchObject({ power: 40, type: 'Normal', category: 'Physical' })
  })

  it('learns the most recent four moves', () => {
    const p = tinyProject()
    expect(movesAt(p.species.leafling, 100)).toHaveLength(4)
    expect(monStats(p, createMon(p, 'leafling', 5, () => 5)).hp).toBeGreaterThan(15)
  })

  // Long soak: every move in the game used by both sides, no crashes and no
  // template placeholders leaking into the text.
  it('survives every move without broken text', () => {
    const p = tinyProject()
    const gd = new GameDex(p)
    const random = rng(3)
    const bad: string[] = []
    const moves = builtinMoves(9)
    for (let i = 0; i < moves.length; i += 4) {
      const four = moves.slice(i, i + 4).map((m) => m.id)
      const mk = (sp: string) => createMon(p, sp, 50, gd.ppOf, { moves: four, random })
      const s = new BattleSession(p, gd, { party: [mk('leafling'), mk('emberkit')], foes: [mk('emberkit'), mk('leafling')], trainer: p.trainers.rival, seed: [i, 2, 3, 4], random })
      let log = text(s.start())
      for (let t = 0; t < 12 && s.waiting !== 'over'; t++) {
        if (s.waiting === 'switch') {
          const to = s.canSwitchTo(1) ? 1 : 0
          log += '\n' + text(s.act({ kind: 'switch', index: to }))
          continue
        }
        const n = s.moves().length
        log += '\n' + text(s.act({ kind: 'move', slot: t % n }))
      }
      for (const l of log.split('\n')) if (/undefined|\{|\}|\[|\bm\d\b|\bf\d\b|NaN|^#/.test(l)) bad.push(`${four}: ${l}`)
    }
    expect(bad).toEqual([])
  }, 60000)
})

describe('changing form', () => {
  const setup = (mechanics: 3 | 9, by: { item?: string; move?: string }) => {
    const p = tinyProject()
    p.rules.mechanics = mechanics
    p.species.megaleaf = { ...structuredClone(p.species.leafling), id: 'megaleaf', name: 'Mega Leafling', stats: { ...p.species.leafling.stats, atk: 200, spe: 180 }, evolutions: [] }
    p.species.leafling.mega = [{ to: 'megaleaf', ...by }]
    p.items.leafstone = { id: 'leafstone', name: 'Leaflingite', desc: '', pocket: 'items', price: 0, icon: '', effect: { kind: 'mega' } }
    const gd = new GameDex(p), random = rng(3)
    const m = createMon(p, 'leafling', 50, gd.ppOf, { random, item: by.item ?? '' }), other = createMon(p, 'leafling', 50, gd.ppOf, { random })
    const foe = createMon(p, 'emberkit', 50, gd.ppOf, { random })
    foe.level = 60
    return { p, gd, m, s: new BattleSession(p, gd, { party: [m, other], foes: [foe, createMon(p, 'emberkit', 5, gd.ppOf, { random })], trainer: p.trainers.rival, seed: [1, 2, 3, 4], random }) }
  }
  for (const mechanics of [3, 9] as const) it(`a mega stone works with generation ${mechanics} rules`, () => {
    const { p, s, m } = setup(mechanics, { item: 'leafstone' })
    s.start()
    expect(s.powersAt(0).includes('mega')).toBe(true)
    const ev = s.act({ kind: 'move', slot: 0, power: 'mega' })
    expect(ev).toContainEqual({ t: 'form', who: 'you', slot: 0, species: 'megaleaf' })
    expect(text(ev)).toContain('Mega Evolved!')
    const sim = (s as any).sim('you', 0)
    expect(sim.baseStoredStats.atk).toBe(monStats(p, { ...m, species: 'megaleaf' }).atk)
    expect(s.powersAt(0).includes('mega')).toBe(false)
    expect(m.species).toBe('leafling')
    expect(m.item).toBe('leafstone')
  })
  it('knowing the right move is enough where the game says so', () => {
    const { s, m } = setup(9, { move: 'growl' })
    expect(m.moves.map((x) => x.id)).toContain('growl')
    s.start()
    expect(s.powersAt(0).includes('mega')).toBe(true)
  })
  it('stays unavailable without the item', () => {
    const { s } = setup(9, { item: 'nothing' })
    s.start()
    expect(s.powersAt(0).includes('mega')).toBe(false)
  })
})

describe('items used in battle', () => {
  it('raises stats, sharpens aim and gets away', () => {
    const { p, s } = battle({ foe: 20 })
    const item = (id: string, effect: any) => { p.items[id] = { id, name: id, desc: '', pocket: 'items', price: 0, icon: '', effect } }
    item('xattack', { kind: 'boost', stat: 'atk', stages: 2 }); item('direhit', { kind: 'boost', stat: 'crit', stages: 1 }); item('doll', { kind: 'flee' })
    s.start()
    expect(text(s.act({ kind: 'item', item: 'xattack', index: 0 }))).toMatch(/Attack/)
    expect((s as any).activeSim('you').boosts.atk).toBeGreaterThan(0)
    s.act({ kind: 'item', item: 'direhit', index: 0 })
    expect(s.boosts('direhit')).toBe(false)
    s.act({ kind: 'item', item: 'doll', index: 0 })
    expect(s.result).toBe('run')
  })
})
