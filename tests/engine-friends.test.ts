import { describe, expect, it, vi } from 'vitest'
import { Line } from '../desktop/link'
import { internet, readMon, tabs, unpack, type Far, type Invite, type Wire } from '../src/engine/link'
import { Player } from './studio-player'
import { GameDex } from '../src/engine/battle/dex'
import { createMon, type Mon } from '../src/engine/battle/mon'
import { BattleSession, type Action, type Who } from '../src/engine/battle/session'
import { starterProject } from '../src/starter'

const p = starterProject('T'), gd = new GameDex(p)
const roll = (n: number) => () => (n = (n * 16807) % 2147483647) / 2147483647
const team = (r: () => number, n: number): Mon[] => { const ids = Object.keys(p.species); return Array.from({ length: n }, () => createMon(p, ids[Math.floor(r() * ids.length)], 30, gd.ppOf, { random: r })) }
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x))

describe('two people in one battle', () => {
  for (const double of [false, true]) it(`${double ? 'double' : 'single'} battles stay the same on both sides, to the end`, () => {
    for (let game = 1; game <= 6; game++) {
      const r = roll(game * 77), a = team(r, 4), b = team(r, 4), seed: [number, number, number, number] = [game, 2, 3, 4]
      const t = (name: string) => ({ ...Object.values(p.trainers)[0], name, title: '' })
      const x = new BattleSession(p, gd, { party: copy(a), foes: copy(b), trainer: t('B'), double, seed, noExp: true, friend: { seat: 0 } }), y = new BattleSession(p, gd, { party: copy(b), foes: copy(a), trainer: t('A'), double, seed, noExp: true, friend: { seat: 1 } })
      x.start(); y.start()
      const choose = (s: BattleSession) => {
        const taken: number[] = []
        if (!s.picks.length) return
        s.act(s.picks.map((slot): Action => {
          if (s.waiting === 'switch') { const index = s.party.findIndex((_, i) => s.canSwitchTo(i, slot) && !taken.includes(i)); taken.push(index); return { kind: 'switch', index } }
          const moves = s.moves(slot), i = Math.max(0, moves.findIndex((m) => !m.disabled && m.pp !== 0 && r() < 0.6))
          return { kind: 'move', slot: i, ...(moves[i]?.aim ? { target: moves[i].aim === 'ally' ? -((slot ^ 1) + 1) : moves[i].aim === 'mine' ? -(slot + 1) : s.standing('foe')[0] + 1 } : {}) }
        }))
      }
      for (let turn = 0; turn < 400 && x.waiting !== 'over'; turn++) {
        choose(x); choose(y)
        const [mx, my] = [[...x.mine], [...y.mine]], one = x.both(my), two = y.both(mx)
        expect([one.ok, two.ok]).toEqual([true, true])
        expect(x.sum).toBe(y.sum)
        // The same things happen, seen from the other side.
        const flip = (w: Who) => (w === 'you' ? 'foe' : 'you'), seen = (l: any[], turn: boolean) => l.filter((e) => e.t === 'hp' || e.t === 'faint').map((e) => [e.t, turn ? flip(e.who) : e.who, e.slot, e.hp])
        expect(seen(one.events, false)).toEqual(seen(two.events, true))
      }
      expect(x.waiting).toBe('over')
      if (!x.tied) expect([x.result, y.result].sort()).toEqual(['lose', 'win'])
      expect(x.leveled.size).toBe(0)
    }
  })
  it('turns down choices that are not possible', () => {
    const r = roll(5), a = team(r, 1), b = team(r, 1)
    for (const bad of [[], ['skip'], ['move 9'], ['switch 1'], ['move 1', 'move 1'], [{}], ['move 1; rm']]) {
      const x = new BattleSession(p, gd, { party: copy(a), foes: copy(b), trainer: Object.values(p.trainers)[0], seed: [1, 2, 3, 4], friend: { seat: 0 } })
      x.start(); x.act({ kind: 'move', slot: 0 })
      expect(x.both(bad as string[]).ok).toBe(false)
    }
  })
})

describe('Pokémon from someone else', () => {
  const good = () => createMon(p, Object.keys(p.species)[0], 20, gd.ppOf, { random: roll(3) })
  it('come through whole', () => { const m = good(); m.nickname = 'Bud'; expect(readMon(p, gd, copy(m))).toEqual(m) })
  it('are kept to what this game has', () => {
    const m = readMon(p, gd, { ...good(), level: 9999, exp: 1e12, nickname: '{player}\nA very long name indeed', item: 'constructor', ability: 'wonderguard', nature: '__proto__', ivs: { atk: 900, hp: -4 }, evs: { hp: 255, atk: 255, def: 255 }, hp: 1e9, uid: '../x', moves: [{ id: 'nosuchmove', pp: 3 }, { id: good().moves[0].id, pp: 99999, ups: 40 }], extra: 1, status: 'oops' })!
    expect(m).toMatchObject({ level: 100, nickname: 'playerA very', item: '', status: '' })
    expect([m.ivs.atk, m.ivs.hp, m.evs.hp, m.moves.length, 'extra' in m]).toEqual([31, 0, 0, 1, false])
    expect(p.species[m.species].abilities).toContain(m.ability)
    expect(m.uid).toMatch(/^[a-z0-9]+$/)
  })
  it('or turned away', () => { for (const bad of [null, 5, 'x', {}, { species: 'toString' }, { ...good(), species: '__proto__' }, { ...good(), moves: [] }]) expect(readMon(p, gd, bad)).toBeNull() })
})

describe('two copies of the game', () => {
  const start = async (name: string, species: string) => {
    const x = new Player(copy(p), { door: tabs()!, state: (s) => { s.name = name; s.options.textSpeed = 3; s.party = [createMon(p, species, 15, gd.ppOf, { random: roll(9) }), createMon(p, species, 5, gd.ppOf, { random: roll(8) })] } })
    await x.run(30)
    return x
  }
  const pick = async (x: Player, n: number) => { for (let i = 0; i < n; i++) await x.press('ArrowDown', 2); await x.press('KeyZ', 2) }
  /** Runs both until something is true; `keys` are tapped by either while waiting. */
  const both = async (a: Player, b: Player, ok: () => boolean, keys = false) => {
    for (let i = 0; i < 9000; i++) { if (ok()) return; if (keys && i % 8 === 0) { await a.press('KeyZ', 0); await b.press('KeyZ', 0) } else { await a.run(1); await b.run(1) } if (i % 20 === 0) await new Promise((r) => setTimeout(r, 1)) }
    throw new Error(`Stuck. ${a.said.slice(-4).join(' / ')} || ${b.said.slice(-4).join(' / ')}`)
  }
  const last = (x: Player) => x.said[x.said.length - 1] ?? ''
  const meet = async (a: Player, b: Player) => {
    const done = [await a.script([{ t: 'friends' }]), await b.script([{ t: 'friends' }])]
    await pick(a, 0); await a.run(10)
    await pick(b, 1)
    await both(a, b, () => /Who would you/.test(last(b)))
    await b.run(20); await pick(b, 0)
    await both(a, b, () => /What would you like to do/.test(last(a)) && /What would you like to do/.test(last(b)), true)
    expect(a.said.join()).toContain("You're playing with Bo!")
    await a.run(30); await b.run(30)
    return done
  }
  const [one, two] = Object.keys(p.species)
  it('find each other, trade, and part', async () => {
    const a = await start('Ann', one), b = await start('Bo', two)
    const done = await meet(a, b), [ua, ub] = [a.game.s.party[0].uid, b.game.s.party[0].uid]
    await pick(a, 2); await pick(b, 2)
    await both(a, b, () => /and received/.test(last(a)) && /and received/.test(last(b)), true)
    expect([a.game.s.party[0].uid, b.game.s.party[0].uid]).toEqual([ub, ua])
    expect(a.game.s.owned[two]).toBe(true)
    await both(a, b, () => /What would you like to do/.test(last(a)) && /What would you like to do/.test(last(b)), true)
    // Saved without being asked.
    expect(a.saved?.party[0].uid).toBe(ub)
    await a.run(30); await b.run(30)
    await pick(a, 3)
    await b.run(5); await pick(b, 0)
    await both(a, b, () => done.every((d) => d.done), true)
    expect(b.said.join()).toContain('Ann left.')
    a.stop(); b.stop()
  }, 60000)
  it('meet over the internet by swapping codes', async () => {
    const pipe = (from: unknown[], to: unknown[]): Wire => ({ take: () => from.shift() ?? null, send: (m) => { to.push(copy(m)) }, open: true, close: () => {} })
    const l: unknown[] = [], r: unknown[] = []
    let clip = ''
    const inv = (code: string, x: Partial<Invite> = {}): Invite => ({ code, wire: null, reply: async () => false, stop: () => {}, ...x })
    const guest = inv('REPLY'), host = inv('INVITE')
    host.reply = async (c) => { if (c !== 'REPLY') return false; host.wire = pipe(l, r); guest.wire = pipe(r, l); return true }
    const far: Far = { copy: async (t) => { clip = t; return true }, paste: async () => clip, invite: async () => host, answer: async (c) => (c === 'INVITE' ? guest : null) }
    const a = await start('Ann', one), b = await start('Bo', two)
    ;(a.game as any).o.door.far = (b.game as any).o.door.far = far
    const early = await b.script([{ t: 'friends' }]); await b.run(20)
    // Pasting before there's anything to paste is explained, and can be tried again.
    await pick(b, 1); await b.run(10); await pick(b, 1)
    await both(b, b, () => early.done, true)
    expect(last(b)).toMatch(/isn't an invitation/)
    await a.script([{ t: 'friends' }]); await a.run(20)
    await b.script([{ t: 'friends' }]); await b.run(20)
    await pick(a, 1); await a.run(10); await pick(a, 0)
    await both(a, a, () => /has been copied/.test(last(a)))
    expect(clip).toBe('INVITE')
    for (let i = 0; i < 9 && a.said.length < 3; i++) await a.press('KeyZ', 5)
    await pick(b, 1); await b.run(10); await pick(b, 1)
    await both(a, b, () => /What would you like to do/.test(last(a)) && /What would you like to do/.test(last(b)), true)
    expect(a.said.join()).toContain("You're playing with Bo!")
    a.stop(); b.stop()
  }, 60000)
  it('codes are found in whatever surrounds them, and nothing else is taken for one', () => {
    expect([unpack('i', 'hello'), unpack('r', `game-i-${'a'.repeat(60)}`), unpack('i', `game-i-${'a'.repeat(60)}`)]).toEqual([null, null, null])
    // Where the page can't make such calls, the choice isn't offered.
    expect(internet({ copy: async () => true, paste: async () => '' })).toBeUndefined()
  })
  it('battle to the end, and everyone is as before', async () => {
    const a = await start('Ann', one), b = await start('Bo', two)
    a.game.battleSpeed = b.game.battleSpeed = 20
    // Whoever can go next, goes.
    for (const x of [a, b]) x.game.ui.party = async (o) => x.game.s.party.findIndex((m, i) => !o?.ok || o.ok(m, i))
    const done = await meet(a, b), before = copy([a.game.s.party, b.game.s.party])
    await pick(a, 0); await pick(b, 0)
    await both(a, b, () => /What would you like to do/.test(last(a)) && a.said.length > 6 && a.game.s.party[0].uid === before[0][0].uid && b.game.s.party[0].uid === before[1][0].uid && a.said.filter((t) => /What would/.test(t)).length > 1 && b.said.filter((t) => /What would/.test(t)).length > 1, true)
    expect([a.game.s.party, b.game.s.party]).toEqual(before)
    void done
    a.stop(); b.stop()
  }, 120000)
})

describe('the home network', () => {
  it('finds, joins and talks, and only for the same game', async () => {
    const got: string[][] = [[], []], a = new Line((w, t) => got[0].push(`${w}:${t}`)), b = new Line((w, t) => got[1].push(`${w}:${t}`)), c = new Line(() => {}), wait = (f: () => boolean) => vi.waitFor(() => { if (!f()) throw new Error(JSON.stringify(got)) }, 4000)
    await a.host('game1', 'Ann')
    expect(await b.find('game2')).toEqual([])
    const [f] = await b.find('game1')
    expect(f).toMatchObject({ name: 'Ann' })
    await expect(b.join('game2', f.at)).rejects.toThrow()
    await expect(b.join('game1', 'example.com:80')).rejects.toThrow(/address/)
    await b.join('game1', f.at)
    b.send('{"hi":"é"}'); a.send('one'); a.send('two')
    await wait(() => got[0].length === 2 && got[1].length === 3)
    expect(got).toEqual([['open:', 'text:{"hi":"é"}'], ['open:', 'text:one', 'text:two']])
    // Nobody else can come in now.
    await expect(c.join('game1', f.at)).rejects.toThrow()
    b.close()
    await wait(() => got[0].length === 3)
    expect(got[0][2]).toBe('closed:')
    a.close()
  }, 20000)
})
