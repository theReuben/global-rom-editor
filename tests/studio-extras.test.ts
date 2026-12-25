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

describe('people with something to say', () => {
  it('lets a player pick a Pokémon, measures it, and remembers a ribbon', async () => {
    const { s, p } = await start(), size = () => holds(s, { kind: 'size', id: '', op: '>=', value: 1 })
    obtain(s, createMon(p, 'leafling', 9, () => 10))
    p.species.leafling.height = 0.7
    expect(size()).toBe(true)
    await g!.play([{ t: 'pick', text: 'Which?', then: [{ t: 'ribbon', name: 'Effort Ribbon' }, { t: 'var', id: 'big', op: 'set', value: 0, of: 'size' }], else: [] }])
    expect(s.party[0].ribbons).toEqual(['Effort Ribbon'])
    expect(s.vars.big).toBeGreaterThan(300)
    expect([holds(s, { kind: 'ribbon', id: 'Effort Ribbon', value: true }), holds(s, { kind: 'talent', id: '', op: '<=', value: 186 })]).toEqual([true, true])
  })
  it('takes something they like, and only then', async () => {
    const { s, p } = await start(), [item] = Object.keys(p.items)
    s.bag = { [item]: 2 }
    const offer = (likes: string[]) => [{ t: 'offer' as const, text: 'What will you give?', likes, then: [{ t: 'var' as const, id: 'liked', op: 'add' as const, value: 1 }], other: [{ t: 'var' as const, id: 'other', op: 'add' as const, value: 1 }], else: [] }]
    await g!.play(offer([item]))
    await g!.play(offer(['nothing']))
    expect([s.vars.liked, s.vars.other, s.bag[item] ?? 0]).toEqual([1, 1, 0])
  })
  it('keeps what was typed, and nothing when it was left empty', async () => {
    const { s } = await start()
    const ask = [{ t: 'word' as const, id: 'w', text: '' }, { t: 'typeText' as const, id: 'w', text: 'Say it', suggest: '', long: true }]
    const t = await g!.script(ask)
    await g!.until(() => !!(g!.game.input as unknown as { onType: unknown }).onType, 300)
    await g!.type('great battle')
    await g!.until(() => t.done)
    expect([s.texts.w, holds(s, { kind: 'text', id: 'w', word: 'Great Battle', value: true }), holds(s, { kind: 'text', id: 'w', word: '', value: true })]).toEqual(['great battle', true, false])
  })
  it('marks a Pokémon as seen and puts the player on a bike', async () => {
    const { s } = await start()
    delete s.seen.leafling
    await g!.play([{ t: 'seen', species: 'leafling' }])
    expect(s.seen.leafling).toBeTruthy()
  })
})

describe('bringing over the parts code does', () => {
  const read = (script: string, events: StoryPlace['events'] = {}) => {
    const lines = script.trim().split('\n').map((l) => l.trim())
    const place: Partial<StoryPlace> = {
      find: (l) => { const i = lines.findIndex((x) => x === `${l}::`); return i < 0 ? undefined : [lines, i + 1] },
      text: (l, w) => (l.startsWith('Text_') ? l.slice(5).replace(/\[(\w+)\]/g, (_, k) => w?.(k) ?? '') : ''), number: (n) => (/^\d+$/.test(n) ? Number(n) : null), species: (c) => c.replace('SPECIES_', '').toLowerCase(),
      item: (c) => c.replace('ITEM_', '').toLowerCase(), trainer: () => '', move: () => '', sound: () => '', who: () => '', flagOf: () => '', routine: () => null, choices: () => [], badge: () => '', left: () => {}, events, switches: {}, numbers: {},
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
  it('measures a Pokémon against a record the way the original does', () => {
    const j = JSON.stringify(read(`Start::
      special GetSeedotSizeRecordInfo
      msgbox Text_show, MSGBOX_DEFAULT
      chooseboxmon 1
      goto_if_eq VAR_0x8004, 6, No
      special CompareSeedotSize
      goto_if_eq VAR_RESULT, 3, Big
      msgbox Text_small[STR_VAR_3], MSGBOX_DEFAULT
      end
      Big::
      msgbox Text_big[STR_VAR_2], MSGBOX_DEFAULT
      end
      No::
      msgbox Text_no, MSGBOX_DEFAULT
      end`))
    for (const x of ['"t":"pick"', 'big{size}', 'small{size:ex-seedot-record}', '"text":"no"', '"of":"size"', '"value":500']) expect(j).toContain(x)
  })
  it('asks for a phrase and puts an interview on television', () => {
    const events: StoryPlace['events'] = {}
    const j = JSON.stringify(read(`Start::
      setvar VAR_0x8005, TVSHOW_RECENT_HAPPENINGS
      special InterviewBefore
      goto_if_eq VAR_RESULT, TRUE, Later
      setvar VAR_0x8004, EASY_CHAT_TYPE_INTERVIEW
      special ShowEasyChatScreen
      goto_if_eq VAR_RESULT, FALSE, Later
      setvar VAR_0x8005, TVSHOW_RECENT_HAPPENINGS
      special InterviewAfter
      end
      Later::
      msgbox Text_later, MSGBOX_DEFAULT
      end`, events))
    expect(j).toContain('"t":"typeText","id":"ex-said-interview"')
    expect(j).toContain('{"t":"switch","id":"ex-on-air-recent-happenings","on":true}')
    expect(events['ex-tv-recent-happenings'].tv).toMatchObject({ when: { kind: 'switch', id: 'ex-on-air-recent-happenings', value: true } })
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
