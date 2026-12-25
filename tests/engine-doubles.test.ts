import { describe, expect, it } from 'vitest'
import { GameDex } from '../src/engine/battle/dex'
import { createMon, monStats, type Mon } from '../src/engine/battle/mon'
import { BattleSession, type Action, type BattleEvent, type BattleSetup } from '../src/engine/battle/session'
import { starterProject } from '../src/starter'

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const p = starterProject('T'), gd = new GameDex(p), ids = Object.keys(p.species)
const mon = (species: string, level: number, r = rng(1)) => createMon(p, species, level, gd.ppOf, { random: r })
const trainer = (name: string, o = {}) => ({ ...p.trainers.rival, id: name, name, title: '', ...o })
const words = (ev: BattleEvent[]) => ev.flatMap((e) => (e.t === 'msg' ? [e.text] : [])).join('\n')
function session(o: Partial<BattleSetup> & { you: Mon[]; foes: Mon[] }, seed = 3) {
  const s = new BattleSession(p, gd, { party: o.you, random: rng(seed), seed: [seed, 2, 3, 4], double: true, ...o })
  return { s, first: s.start() }
}

describe('double battles', () => {
  it('put two on each side and ask about both', () => {
    const { s, first } = session({ you: [mon(ids[0], 20), mon(ids[1], 20)], foes: [mon(ids[2], 5), mon(ids[3], 5)] })
    expect(first.filter((e) => e.t === 'send').map((e) => e.t === 'send' && [e.who, e.slot, e.index])).toEqual(expect.arrayContaining([['you', 0, 0], ['you', 1, 1], ['foe', 0, 0], ['foe', 1, 1]]))
    expect(s.picks).toEqual([0, 1])
    const slot = s.moves(0).findIndex((m) => m.aim === 'any')
    const ev = s.act([{ kind: 'move', slot, target: 2 }, { kind: 'move', slot: s.moves(1).findIndex((m) => m.aim === 'any'), target: 2 }])
    expect(ev.some((e) => e.t === 'move' && e.who === 'you' && e.at?.[1] === 1)).toBe(true)
    expect(ev.some((e) => e.t === 'hp' && e.who === 'foe' && e.slot === 0 && e.hit)).toBe(false)
  })

  it('fall back to one each when either side is short', () => {
    expect(session({ you: [mon(ids[0], 20)], foes: [mon(ids[2], 5), mon(ids[3], 5)] }).s.double).toBe(false)
    expect(session({ you: [mon(ids[0], 20), mon(ids[1], 20)], foes: [mon(ids[2], 5)] }).s.double).toBe(false)
    const down = mon(ids[1], 20); down.hp = 0
    expect(session({ you: [mon(ids[0], 20), down], foes: [mon(ids[2], 5), mon(ids[3], 5)] }).s.double).toBe(false)
  })

  it('start with those who can fight', () => {
    const down = mon(ids[0], 20); down.hp = 0
    const { s } = session({ you: [mon(ids[1], 20), down, mon(ids[2], 20)], foes: [mon(ids[2], 5), mon(ids[3], 5)] })
    expect([s.activeIndex('you', 0), s.activeIndex('you', 1)]).toEqual([0, 2])
  })

  it('let you catch the last one, but not aim at two', () => {
    const { s } = session({ you: [mon(ids[0], 60), mon(ids[1], 60)], foes: [mon(ids[2], 3), mon(ids[3], 95)] })
    expect(s.problem({ kind: 'ball', item: 'ball' }, 0)).toMatch(/two/)
    const hit = (n: number, target: number): Action => ({ kind: 'move', slot: s.moves(n).findIndex((m) => m.aim === 'any' && m.category !== 'Status'), target })
    for (let i = 0; i < 6 && s.standing('foe').length > 1; i++) s.act([hit(0, 1), hit(1, 1)])
    expect(s.standing('foe')).toEqual([1])
    expect(s.problem({ kind: 'ball', item: 'ball' }, 0)).toBeNull()
    for (let i = 0; i < 40 && !s.result; i++) s.act([{ kind: 'ball', item: 'ball' }, { kind: 'item', item: 'potion', index: 0 }].slice(0, 1) as Action[])
    if (s.result === 'caught') expect(s.caught).toBe(s.foes[1])
  })

  it('two trainers can stand against you, and one beside you', () => {
    const a = trainer('Ann'), b = trainer('Bob'), c = trainer('Cat')
    const { s, first } = session({ you: [mon(ids[0], 20)], foes: [mon(ids[1], 5)], trainer: a, second: { trainer: b, mons: [mon(ids[2], 5)] }, partner: { trainer: c, mons: [mon(ids[3], 20)] } })
    expect(s.double).toBe(true)
    expect(words(first)).toMatch(/Ann sent out[\s\S]*Bob sent out/)
    expect(words(first)).toMatch(/Cat sent out/)
    expect(s.picks).toEqual([0])
    expect(words(s.act({ kind: 'run' }))).toMatch(/can't run/)
  })

  it('trainers use their medicine once', () => {
    const foe = mon(ids[2], 60)
    const { s } = session({ double: false, you: [mon(ids[0], 20)], foes: [foe], trainer: trainer('Ann', { items: ['potion'] }) })
    const sim = (s as any).battle.sides[1].active[0]
    sim.hp = 5
    const text = words(s.act({ kind: 'move', slot: 0 }))
    expect(text).toMatch(/Ann used/)
    sim.hp = 5
    expect(words(s.act({ kind: 'move', slot: 0 }))).not.toMatch(/Ann used/)
  })

  it('always come to an end, whatever happens', () => {
    const ends = new Map<string, number>()
    for (let n = 0; n < 150; n++) {
      const r = rng(n * 7 + 1), some = (k: number, lv: number) => Array.from({ length: k }, () => mon(ids[Math.floor(r() * ids.length)], lv + Math.floor(r() * 8), r)), t = (x: string) => trainer(x, { skill: (['easy', 'normal', 'smart'] as const)[n % 3], items: ['potion'] })
      const you = some(1 + (n % 4), 12), { s } = session({
        you, foes: some(1 + (n % 3), 10), trainer: n % 5 ? t('Ann') : null,
        second: n % 5 && n % 2 ? { trainer: t('Bob'), mons: some(1 + (n % 2), 10) } : null, partner: n % 7 === 1 ? { trainer: t('Cat'), mons: some(2, 12) } : null,
      }, n + 1)
      let turns = 0
      while (s.waiting !== 'over' && turns++ < 400) {
        const sent: number[] = [], acts = s.picks.map((slot): Action => {
          const free = you.findIndex((_, i) => s.canSwitchTo(i, slot) && !sent.includes(i))
          if (s.waiting === 'switch' || (r() < 0.08 && free >= 0)) { const a: Action = { kind: 'switch', index: free }; if (!s.problem(a, slot)) { sent.push(free); return a } }
          if (r() < 0.05) { const a: Action = { kind: 'item', item: 'potion', index: Math.floor(r() * you.length) }; if (!s.problem(a, slot)) return a }
          const ok = s.moves(slot).flatMap((m, i) => (m.disabled || m.pp === 0 ? [] : [{ m, i }])), c = ok[Math.floor(r() * ok.length)]
          const at = c?.m.aim ? (c.m.aim === 'ally' || c.m.aim === 'mine' ? -((slot ^ (c.m.aim === 'ally' ? 1 : 0)) + 1) : s.standing('foe')[Math.floor(r() * s.standing('foe').length)] + 1) : undefined
          return { kind: 'move', slot: c?.i ?? 0, target: at }
        })
        expect(acts.length).toBeGreaterThan(0)
        const said = words(s.act(acts))
        expect(said).not.toMatch(/can't do that right now|undefined|NaN|p[12][ab]?: /)
        for (const m of [...you, ...s.foes]) { expect(m.hp).toBeGreaterThanOrEqual(0); expect(m.hp).toBeLessThanOrEqual(monStats(p, m).hp) }
      }
      expect(s.result, `battle ${n}`).toBeTruthy()
      ends.set(s.result!, (ends.get(s.result!) ?? 0) + 1)
      if (s.result === 'win') expect(s.foes.every((m) => m.hp === 0)).toBe(true)
      if (s.result === 'lose') expect(you.every((m) => m.hp === 0)).toBe(true)
    }
    expect(ends.get('win')).toBeGreaterThan(5)
    expect(ends.get('lose')).toBeGreaterThan(5)
  }, 60000)
})
