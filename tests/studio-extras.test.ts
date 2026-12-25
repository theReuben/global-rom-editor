import { afterEach, describe, expect, it } from 'vitest'
import { createMon, idOf } from '../src/engine/battle/mon'
import type { Condition, Project } from '../src/engine/project'
import { holds, obtain } from '../src/engine/state'
import { Story, type StoryPlace } from '../src/import/story'
import { Player } from './studio-player'
import { tinyProject } from './studio-fixture'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const start = async (random = () => 0.5, p: Project = tinyProject()) => {
  g = new Player(p, { random })
  await g.run(20)
  const { game } = g
  obtain(game.s, createMon(game.p, 'leafling', 5, game.gd.ppOf))
  return game
}

describe('checks about the party', () => {
  it('reads the Pokémon in front, how many can battle, types and the hour', async () => {
    const game = await start(), { s } = game, m = s.party[0]
    const is = (c: Partial<Condition>) => holds(s, { id: '', ...c } as Condition)
    m.friendship = 160
    expect([is({ kind: 'friendship', op: '>=', value: 150 }), is({ kind: 'friendship', op: '>=', value: 200 })]).toEqual([true, false])
    m.evs.atk = 252; m.evs.spe = 252
    expect(is({ kind: 'trained', op: '=', value: 504 })).toBe(true)
    m.flair = { cool: 210 }
    expect([is({ kind: 'flair', id: 'cool', op: '>=', value: 200 }), is({ kind: 'flair', id: 'cute', op: '>=', value: 1 })]).toEqual([true, false])
    expect([is({ kind: 'type', id: 'Grass', value: true }), is({ kind: 'type', id: 'Ghost', value: true })]).toEqual([true, false])
    expect(is({ kind: 'able', op: '>=', value: 2 })).toBe(false)
    obtain(s, createMon(game.p, 'leafling', 5, game.gd.ppOf))
    expect(is({ kind: 'able', op: '>=', value: 2 })).toBe(true)
    m.hp = 0
    expect(is({ kind: 'able', op: '>=', value: 2 })).toBe(false)
    s.vars.a = 3; s.vars.b = 4
    expect([is({ kind: 'var', id: 'a', op: '<=', than: 'b' }), is({ kind: 'var', id: 'b', op: '<=', than: 'a' })]).toEqual([true, false])
    s.fastDays = true; s.seconds = 0
    expect([is({ kind: 'hour', op: '=', value: 8 }), game.fill('{time} {caught}')]).toEqual([true, '08:00 1'])
  })
})

describe('steps', () => {
  it('times a challenge and counts bumps on a bike', async () => {
    const { s } = await start()
    await g!.play([{ t: 'clock', go: true, id: '' }])
    s.clock!.from = s.seconds - 12.5
    s.clock!.bumps = 2
    await g!.play([{ t: 'clock', go: false, id: 'secs', bumps: 'bumps' }])
    expect([s.vars.secs, s.vars.bumps, s.clock]).toEqual([12, 2, undefined])
  })
  it('draws a lottery number against every Pokémon', async () => {
    const { s } = await start()
    const mine = idOf(s.party[0]), drawn = Number(`${(Number(mine[0]) + 1) % 10}${mine.slice(1)}`)
    g!.stop()
    const again = await start(() => (drawn + 0.5) / 100000)
    again.s.party[0].uid = s.party[0].uid
    await g!.play([{ t: 'lottery', id: 'hits', ticket: 'ticket' }])
    expect([again.s.vars.hits, again.s.texts.ticket]).toEqual([4, String(drawn).padStart(5, '0')])
  })
  it('gives one of several items, and changes friendship within its limits', async () => {
    const { s, p } = await start(() => 0.99), items = Object.keys(p.items).slice(0, 3)
    await g!.play([{ t: 'giveItem', item: items[0], qty: 1, any: items }, { t: 'befriend', amount: 500 }])
    expect([s.bag[items[items.length - 1]], s.party[0].friendship]).toEqual([1, 255])
  })
  it('shows how catching works without touching what the player has', async () => {
    const { s } = await start(), before = JSON.stringify([s.party, s.box, s.bag, s.money])
    await g!.play([{ t: 'wildBattle', species: 'leafling', level: 5, demo: { name: 'Bo', species: 'leafling', level: 7 } }])
    expect(s.last).toBe('caught')
    expect(JSON.stringify([s.party, s.box, s.bag, s.money])).toBe(before)
  })
})

describe('bringing over the parts code does', () => {
  const read = (script: string) => {
    const lines = script.trim().split('\n').map((l) => l.trim())
    const place: Partial<StoryPlace> = {
      find: (l) => { const i = lines.findIndex((x) => x === `${l}::`); return i < 0 ? undefined : [lines, i + 1] },
      text: (l, w) => (l.startsWith('Text_') ? l.slice(5).replace(/\[(\w+)\]/g, (_, k) => w?.(k) ?? '') : ''), number: (n) => (/^\d+$/.test(n) ? Number(n) : null), species: (c) => c.replace('SPECIES_', '').toLowerCase(),
      item: (c) => c.replace('ITEM_', '').toLowerCase(), trainer: () => '', move: () => '', sound: () => '', who: () => '', flagOf: () => '', routine: () => null, choices: () => [], badge: () => '', left: () => {}, events: {}, switches: {}, numbers: {},
    }
    return new Story(place as StoryPlace).event('Start')
  }
  it('asks for the right friendship', () => {
    const l = read(`Start::
      specialvar VAR_RESULT, GetLeadMonFriendshipScore
      goto_if_ge VAR_RESULT, 4, Happy
      goto_if_eq VAR_RESULT, 1, Wary
      msgbox Text_other, MSGBOX_DEFAULT
      end
      Happy::
      msgbox Text_happy, MSGBOX_DEFAULT
      end
      Wary::
      msgbox Text_wary, MSGBOX_DEFAULT
      end`)
    expect(l[0]).toMatchObject({ t: 'if', cond: { kind: 'friendship', op: '>=', value: 150 }, then: [{ t: 'say', text: 'happy' }] })
    expect((l[0] as { else: unknown[] }).else[0]).toMatchObject({ cond: { kind: 'friendship', op: '>=', value: 1, and: [{ op: '<=', value: 49 }] }, then: [{ text: 'wary' }] })
  })
  it('keeps two for a double battle, lottery prizes, and berries by chance', () => {
    expect(read(`Start::
      special HasEnoughMonsForDoubleBattle
      goto_if_ne VAR_RESULT, 0, Few
      msgbox Text_go, MSGBOX_DEFAULT
      end
      Few::
      msgbox Text_few, MSGBOX_DEFAULT
      end`)[0]).toMatchObject({ t: 'if', cond: { kind: 'able', op: '>=', value: 2 }, then: [{ text: 'go' }], else: [{ text: 'few' }] })
    const l = read(`Start::
      special RetrieveLotteryNumber
      special PickLotteryCornerTicket
      giveitem VAR_0x8005
      giverandomberry BERRY_ID_CHERI, BERRY_ID_PECHA
      end`)
    expect(l[0]).toMatchObject({ t: 'lottery' })
    expect(JSON.stringify(l)).toContain('master_ball')
    expect(l[l.length - 1]).toMatchObject({ t: 'giveItem', any: ['cheri_berry', 'chesto_berry', 'pecha_berry'] })
  })
})
