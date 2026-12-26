import { afterEach, describe, expect, it } from 'vitest'
import { addFromPack, byJourney, emptyPack, mainland, told, updateFromPack } from '../src/import/library'
import type { Pack } from '../src/import/pack'
import { Story, unstick, type StoryPlace } from '../src/import/story'
import { emptyMap, type Block, type MapObject, type SharedEvent } from '../src/engine/project'
import { Player } from './studio-player'
import { tinyProject } from './studio-fixture'

/** A made-up place: scripts by label, and texts that say their own name. */
function place(src: string) {
  const lines = src.split('\n').map((l) => l.trim()), left: string[] = [], events: Record<string, SharedEvent> = {}
  const constants: Record<string, number> = { TRUE: 1, FALSE: 0, YES: 1, NO: 0, MALE: 0, FEMALE: 1, MON_GIVEN_TO_PARTY: 0 }
  const t: StoryPlace = {
    find: (l) => { const i = lines.indexOf(`${l}:`); return i < 0 ? undefined : [lines, i + 1] },
    text: (l, fill) => (l.startsWith('T_') ? l.slice(2).replace(/\{(\w+)\}/g, (_, k) => fill?.(k) || '…') : ''), number: (n) => (/^-?\d+$/.test(n) ? Number(n) : (constants[n] ?? null)),
    species: (c) => c.replace('SPECIES_', '').toLowerCase(), item: (c) => c.replace('ITEM_', '').toLowerCase(), trainer: (c) => (c.startsWith('TRAINER_') ? c.slice(8).toLowerCase() : ''), sound: (c) => c.toLowerCase(),
    who: (i) => (i === 'PLAYER' ? 'player' : i === 'CAMERA' ? 'camera' : i === 'VAR_LAST_TALKED' ? 'self' : i.toLowerCase()), flagOf: (w) => (w === 'guard' ? 'FLAG_HIDE_GUARD' : ''), tile: () => [5, 0, 0, 1],
    warp: (map, x, y) => ({ map, x: Number(x), y: Number(y ?? 0), dir: 'down' }), choices: (i) => (i === 'MULTI_TWO' || i === 'scroll-1' ? ['One', 'Two'] : []), form: (l) => (l === 'LAYOUT_OTHER' ? 'other' : null), badge: (f) => (f === 'FLAG_BADGE01_GET' ? 'first' : ''), boy: 'boy', sky: () => 'rain', left: (w) => { left.push(w) }, loses() {}, later: () => 1, routine: () => null, safari: () => ({ balls: 30, steps: 500, exit: { map: 'gate', x: 1, y: 2, dir: 'down' } }),
    events, switches: {}, numbers: {}, move: (c) => c.replace('MOVE_', '').toLowerCase(), rest: (i) => (i === 'HEAL_TOWN' ? { map: 'town', x: 3, y: 4, dir: 'down' } : null), ferry: ['Port', 'Isle', 'Rock'].map((name, k) => ({ name, to: { map: name, x: k, y: 5, dir: 'down' } })), bins: () => 'bins', trade: (c) => (c === 'TRADE_ONE' ? { want: 'ralts', species: 'seedot', nickname: 'Dots', words: ['Ralts', 'Seedot'] } : null),
  }
  return { t, left, play: (l: string) => new Story(t).event(l) }
}
const say = (text: string): Block => ({ t: 'say', text })

describe('turning scripts into events', () => {
  it('jumps become ifs, and what happens either way is written once', () => {
    const { play, t } = place('A:\nlock\ngoto_if_set FLAG_MET, B\nmsgbox T_first\nsetflag FLAG_MET\ngoto C\nB:\nmsgbox T_again\ngoto C\nC:\nmsgbox T_bye\nrelease\nend')
    expect(play('A')).toEqual([{ t: 'if', cond: { kind: 'switch', id: 'ex-met', value: true }, then: [say('again')], else: [say('first'), { t: 'switch', id: 'ex-met', on: true }] }, say('bye')])
    expect(t.switches['ex-met']).toBe('Met')
  })
  it('answers to questions and menus are followed to their ends', () => {
    const { play } = place('A:\nmsgbox T_ready, MSGBOX_YESNO\ngoto_if_eq VAR_RESULT, NO, N\nmsgbox T_go\nend\nN:\nmsgbox T_ok\nend\nM:\nmessage T_which\nmultichoice 0, 0, MULTI_TWO, FALSE\nswitch VAR_RESULT\ncase 0, X\ncase 1, Y\nend\nX:\nmsgbox T_x\nend\nY:\nmsgbox T_y\nend')
    expect(play('A')).toEqual([{ t: 'ask', text: 'ready', yes: [say('go')], no: [say('ok')] }])
    expect(play('M')).toEqual([{ t: 'choose', text: 'which', options: [{ label: 'One', then: [say('x')] }, { label: 'Two', then: [say('y')] }] }])
  })
  it('calls come back, bring their answers, and can stop everything', () => {
    const { play } = place('A:\ncall Q\ngoto_if_eq VAR_RESULT, 1, W\nmsgbox T_zero\nend\nW:\nmsgbox T_one\nend\nQ:\nsetvar VAR_RESULT, 1\nreturn\nS:\ncall_if_set FLAG_NO, Z\nmsgbox T_on\nend\nZ:\nmsgbox T_stop\nend')
    expect(play('A')).toEqual([say('one')])
    expect(play('S')).toEqual([{ t: 'if', cond: { kind: 'switch', id: 'ex-no', value: true }, then: [say('stop'), { t: 'end' }], else: [] }, say('on')])
  })
  it('people move together, and are only waited for where the original waits', () => {
    const { play } = place('A:\napplymovement GUARD, G\napplymovement PLAYER, P\nwaitmovement 0\napplymovement GUARD, E\nwaitmovement 0\nremoveobject GUARD\nend\nG:\nwalk_fast_left\nwalk_in_place_faster_up\nstep_end\nP:\nwalk_up\njump_2_down\nstep_end\nE:\nemote_exclamation_mark\nstep_end')
    expect(play('A')).toEqual([
      { t: 'move', who: 'guard', steps: ['fast left', 'look up'], through: true, meanwhile: true }, { t: 'move', who: 'player', steps: ['up', 'jump down', 'jump down'], through: true, meanwhile: true }, { t: 'settle' },
      { t: 'emote', who: 'guard', emote: '!' }, { t: 'vanish', who: 'guard', gone: true, brief: true }, { t: 'switch', id: 'ex-hide-guard', on: true }])
  })
  it('battles go on after a win, and beaten trainers say something else', () => {
    const { play } = place('A:\ntrainerbattle_single TRAINER_JO, T_hey, T_ow, Won\nmsgbox T_later\nend\nWon:\nsetflag FLAG_BADGE01_GET\nend')
    expect(play('A')).toEqual([{ t: 'if', cond: { kind: 'beaten', id: 'jo', value: true }, then: [say('later')], else: [say('hey'), { t: 'trainerBattle', trainer: 'jo' }, { t: 'badge', id: 'first', on: true, quiet: true }] }])
  })
  it('asks who the player is once, and nothing it already knows', () => {
    const { play } = place('A:\ncheckplayergender\ncall_if_eq VAR_RESULT, MALE, B\ncall_if_eq VAR_RESULT, FEMALE, G\ngoto_if_set FLAG_X, X\nend\nB:\nmsgbox T_boy\nreturn\nG:\nmsgbox T_girl\nreturn\nX:\ngoto_if_unset FLAG_X, B\nmsgbox T_x\nend')
    expect(play('A')).toEqual([{ t: 'if', cond: { kind: 'look', id: 'boy', value: true }, then: [say('boy')], else: [say('girl')] }, { t: 'if', cond: { kind: 'switch', id: 'ex-x', value: true }, then: [say('x')], else: [] }])
  })
  it('trades, tutors, coins and partners become steps of their own', () => {
    const { play } = place('A:\ningame_trade TRADE_ONE, T_want, No, Wrong, T_thanks\nsetflag FLAG_DONE\nend\nNo:\nmsgbox T_no\nend\nWrong:\nmsgbox T_wrong\nend\nB:\nmove_tutor MOVE_SWIFT, T_learn, T_who, No, Yes, FLAG_TAUGHT\nend\nYes:\nmsgbox T_yes\nend\nC:\ncheckcoins VAR_TEMP_1\ngoto_if_ge VAR_TEMP_1, 50, Yes\naddcoins 50\nplayslotmachine VAR_RESULT\nend\nD:\nmulti_2_vs_2 TRAINER_JO, T_a, TRAINER_BO, T_b, TRAINER_PAL, 1\nmsgbox T_after\nend\nE:\ncheckfieldmove FIELD_MOVE_x\ngoto_if_eq VAR_RESULT, 6, No\nmsgbox T_go\nend')
    expect(play('A')).toEqual([{ t: 'ask', text: 'want', yes: [{ t: 'trade', want: 'ralts', species: 'seedot', nickname: 'Dots', then: [say('thanks'), { t: 'switch', id: 'ex-done', on: true }], else: [say('wrong')] }], no: [say('no')] }])
    expect(play('B')).toEqual([{ t: 'if', cond: { kind: 'switch', id: 'ex-taught', value: true }, then: [say('yes')], else: [{ t: 'ask', text: 'learn', yes: [{ t: 'teach', move: 'swift', then: [{ t: 'switch', id: 'ex-taught', on: true }, say('yes')] }], no: [say('no')] }] }])
    expect(play('C')).toMatchObject([{ t: 'if', cond: { kind: 'coins' } }])
    expect(JSON.stringify(play('C'))).toContain('"arcade"')
    expect(play('D')).toEqual([{ t: 'trainerBattle', trainer: 'jo', second: 'bo', partner: 'pal' }, say('after')])
    expect(play('E')).toMatchObject([{ t: 'if', cond: { kind: 'knows' } }])
  })
  it('numbers between two others, and places that change their look', () => {
    const { play } = place('A:\ngoto_if_between VAR_STATE, 3, 4, X\nsetmaplayoutindex LAYOUT_OTHER\nend\nX:\nmsgbox T_x\nend')
    const [b] = play('A')
    expect(b).toMatchObject({ t: 'if', cond: { kind: 'var', id: 'ex-state', and: [{ kind: 'var', id: 'ex-state' }] } })
    expect(JSON.stringify(b)).toContain('"form"')
  })
  it('what a step counts is asked again afterwards', () => {
    const { play } = place('A:\nsetvar VAR_COUNT, 0\ncall_if_set FLAG_ONE, Add\ngoto_if_eq VAR_COUNT, 1, X\nend\nAdd:\naddvar VAR_COUNT, 1\nreturn\nX:\nmsgbox T_x\nend')
    expect(play('A')[2]).toEqual({ t: 'if', cond: { kind: 'var', id: 'ex-count', op: '=', value: 1 }, then: [say('x')], else: [] })
  })
  it('ferries, long menus, copied numbers and places to wake up', () => {
    const { play } = place('A:\nsetvar VAR_0x8004, 0\nmsgbox T_where\nspecial DrawSeagallopDestinationMenu\nwaitstate\nspecialvar VAR_0x8006, GetSelectedSeagallopDestination\ngoto_if_eq VAR_0x8006, 127, No\nspecial DoSeagallopFerryScene\nend\nNo:\nend\nB:\nsetvar VAR_0x8004, 1\nmsgbox T_which\nspecial ShowScrollableMultichoice\nwaitstate\nswitch VAR_RESULT\ncase 1, X\nend\nX:\nmsgbox T_x\nend\nC:\nspecial SetVermilionTrashCans\ncopyvar VAR_KEEP, VAR_0x8005\nsetrespawn HEAL_TOWN\nspecial HealPlayerParty\nend')
    expect(play('A')).toMatchObject([{ t: 'choose', text: 'where', options: [{ label: 'Isle', then: [{ t: 'warp', map: 'Isle' }] }, { label: 'Rock', then: [{ t: 'warp', map: 'Rock' }] }, { label: 'Exit', then: [] }] }])
    expect(play('B')).toEqual([{ t: 'choose', text: 'which', options: [{ label: 'One', then: [] }, { label: 'Two', then: [say('x')] }] }])
    expect(play('C')).toEqual([{ t: 'shared', id: 'bins' }, { t: 'var', id: 'ex-keep', op: 'set', value: 0, from: 'ex-second-bin' }, { t: 'rest', map: 'town', x: 3, y: 4, dir: 'down' }, { t: 'heal', stay: true }])
  })
  it('loops become events that play again, and nothing runs away', () => {
    const { play, t } = place('A:\nmsgbox T_more, MSGBOX_YESNO\ngoto_if_eq VAR_RESULT, YES, A\nend')
    const again = play('A')
    expect(again[0]).toMatchObject({ t: 'ask', yes: [{ t: 'shared', id: 'ex-a' }], no: [] })
    expect(t.events['ex-a'].script[0]).toMatchObject({ t: 'ask' })
  })
  it('events that could only ever start again stop instead', () => {
    const ev = (id: string, script: Block[]): SharedEvent => ({ id, name: id, script }), again: Block = { t: 'shared', id: 'a' }
    const events = { a: ev('a', [say('x'), { t: 'shared', id: 'b' }]), b: ev('b', [say('y'), again]), c: ev('c', [{ t: 'ask', text: '?', yes: [{ t: 'shared', id: 'c' }], no: [] }]) }
    unstick(events)
    expect([events.a.script, events.b.script]).toEqual([[say('x'), { t: 'end' }], [say('y'), again]])
    expect(events.c.script[0]).toMatchObject({ yes: [{ t: 'shared', id: 'c' }] })
  })
  it('fills in names it knows and says what it had to leave out', () => {
    const { play, left } = place('A:\nbufferspeciesname STR_VAR_1, SPECIES_BLOOM\nmsgbox T_a_{STR_VAR_1}\nspecial MakeCoffee\nend')
    expect(play('A')).toEqual([say('a_Bloom')])
    expect(left).toEqual(['“make coffee”'])
  })
  it('safaris end the way the original says they do', () => {
    const { play } = place('A:\nsafari_enter ONE\nend\nSafariZone_EventScript_TimesUp:\nmessage T_over\ngoto X\nX:\nsafari_exit\nend')
    expect(play('A')).toEqual([{ t: 'safari', balls: 30, steps: 500, then: [say('over'), { t: 'safari', balls: 0, steps: 0, then: [] }, { t: 'warp', map: 'gate', x: 1, y: 2, dir: 'down' }] }])
  })
  it('a dark screen brightens again after a screen the original would have shown', () => {
    const { play } = place('A:\nfadescreen FADE_TO_BLACK\nspecial ShowClock\nwaitstate\nend')
    expect(play('A').map((b) => b.t === 'fade' && b.to)).toEqual(['black', 'clear'])
  })
})

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const p0 = tinyProject(), set = Object.keys(p0.tilesets)[0], sprite = Object.keys(p0.characters)[0]
const guard = (script: Block[], showIf: MapObject['showIf'] = null): MapObject => ({ kind: 'character', id: 'g', name: 'Guard', x: 1, y: 1, sprite, dir: 'down', movement: 'still', script, trainer: null, showIf })
const pack = (): Pack => ({ ...emptyPack('ex', 'Ex'), tilesets: { [set]: p0.tilesets[set] }, characters: { [sprite]: p0.characters[sprite] }, maps: { a: { ...emptyMap('a', 'A', 6, 6, set), solid: Array(36).fill(2), objects: [guard([say('hello')])] } },
  story: { objects: { a: [guard([{ t: 'shared', id: 'talk' }], { kind: 'switch', id: 'gone', value: false })] }, events: { talk: { id: 'talk', name: 'Talk', script: [{ t: 'var', id: 'n', op: 'add', value: 1 }, { t: 'badge', id: 'b', on: true, quiet: true }] }, begin: { id: 'begin', name: 'Begin', script: [{ t: 'word', id: 'ex-rival', text: 'Sam' }] } },
    switches: { gone: 'Guard has gone' }, variables: { n: 'Times' }, on: ['gone', 'elsewhere'], badges: [{ id: 'b', name: 'B', icon: '' }], start: { map: 'a', x: 3, y: 3, dir: 'up', intro: 'begin' } } })

describe('adding a story to a game', () => {
  it('only when asked, with its events, names and starting switches', () => {
    const plain = addFromPack(tinyProject(), pack(), new Map(), { maps: ['a'] }).project
    expect([plain.events?.talk, plain.packs!.ex.story, (plain.maps.a.objects[0] as { script: Block[] }).script]).toEqual([undefined, undefined, [say('hello')]])
    const p = addFromPack(tinyProject(), pack(), new Map(), { maps: ['a'] }, { story: true }).project
    expect(p.events!.talk.name).toBe('Talk')
    expect([p.switches.gone, p.variables.n, p.start.switches, p.badges?.map((b) => b.id)]).toEqual(['Guard has gone', 'Times', ['gone'], ['b']])
    expect(p.start.map).toBe(tinyProject().start.map)
  })
  it('can begin where the story begins, and plays', async () => {
    const p = addFromPack(tinyProject(), pack(), new Map(), {}, { story: true, begin: true }).project
    expect([p.start.map, p.start.intro, p.start.name]).toEqual(['a', 'begin', tinyProject().start.name])
    g = new Player(p, {})
    await g.run(20)
    const { game } = g
    expect(game.world.present(game.world.entities[0])).toBe(false)
    game.s.switches.gone = false
    await g.play((p.maps.a.objects[0] as { script: Block[] }).script)
    expect([game.s.vars.n, game.s.badges.b]).toEqual([1, true])
  })
  it('lists places in the order they are come across', () => {
    const p = tinyProject(), m = (id: string, name: string, over = {}) => ({ ...emptyMap(id, name, 2, 2, set), ...over })
    p.maps = { z: m('z', 'Z'), room: m('room', 'Room', { indoor: true }), a: m('a', 'A', { connections: { north: { map: 'b', offset: 0 } }, objects: [{ kind: 'door', id: 'd', name: 'D', x: 0, y: 0, to: { map: 'room', x: 0, y: 0, dir: 'up' } }] }), b: m('b', 'B') }
    p.mapOrder = ['z', 'b', 'room', 'a']
    expect(byJourney(p, 'a')).toEqual(['a', 'room', 'b', 'z'])
    const x = pack(); x.maps = { a: m('a', 'A'), u: m('u', 'Unused Cave'), kfrlg: m('kfrlg', 'K') }
    expect(mainland(x)).toEqual(['a'])
  })
  it('updates keep to the story, and to what the maker changed', () => {
    const p = addFromPack(tinyProject(), pack(), new Map(), { maps: ['a'] }, { story: true }).project, next = { ...pack(), hash: '1'.repeat(64) }
    next.story!.events.talk.script = [{ t: 'shared', id: 'more' }]; next.story!.events.more = { id: 'more', name: 'More', script: [say('new')] }
    const u = updateFromPack(p, next, new Map())
    expect([u.changed, u.project.events!.more?.script, u.project.packs!.ex.story]).toEqual([['Talk'], [say('new')], true])
    const mine = { ...p, events: { ...p.events, talk: { ...p.events!.talk, script: [say('mine')] } } }
    expect(updateFromPack(mine, next, new Map()).project.events!.talk.script).toEqual([say('mine')])
    expect(told(next).maps!.a.objects[0].showIf).toBeTruthy()
  })
})

describe('what the original does in code', () => {
  it('knows what a number picked at random stands for', () => {
    const { play, t, left } = place('A:\nrandom 3\naddvar VAR_RESULT, 20\naddvar VAR_RESULT, 133\nsetorcopyvar VAR_0x8000, VAR_RESULT\ngiveitem VAR_0x8000\nend')
    t.bare = true
    expect(play('A')).toContainEqual({ t: 'giveItem', item: '153', qty: 1, any: ['153', '154', '155'] })
    expect(left).toEqual([])
  })
  it('teaches the move a tutor counts by itself, and tells whether it was learned', () => {
    const { play, t } = place('A:\nsetvar VAR_0x8005, 4\ncall Pick\ngoto_if_eq VAR_RESULT, 0, No\nmsgbox T_done\nend\nPick:\nspecial ChooseMonForMoveTutor\nreturn\nNo:\nmsgbox T_no\nend')
    t.tutor = (n) => ['', '', '', '', 'swift'][n] ?? ''
    const l = play('A')
    expect(l).toMatchObject([{ t: 'teach', move: 'swift', then: [{ t: 'var', value: 1 }], else: [{ t: 'var', value: 0 }] }, { t: 'if', cond: { kind: 'var', op: '=', value: 0 }, then: [say('no')], else: [say('done')] }])
  })
  it('turns price lists into a shop or lessons', () => {
    const { play, t, left } = place('A:\nmessage T_which\nsetvar VAR_0x8004, 9\nspecial ShowScrollableMultichoice\nswitch VAR_RESULT\ncase 0, X\ncase 127, Bye\nend\nX:\nend\nBye:\nmsgbox T_bye\nend')
    let menu = ['SWIFT16BP', 'SNORE24BP', 'ROLLOUT24BP', 'MIMIC48BP', 'EXIT']
    t.choices = () => menu
    t.spelled = (l) => l.toLowerCase().replace(/ /g, '')
    const [lessons] = play('A') as Extract<Block, { t: 'choose' }>[]
    expect(lessons.options.map((o) => o.label)).toEqual(['SWIFT 16 BP', 'SNORE 24 BP', 'ROLLOUT 24 BP', 'MIMIC 48 BP', 'Exit'])
    expect(lessons.options[0].then[0]).toMatchObject({ t: 'if', cond: { id: 'ex-battle-points', value: 16 }, then: [{ t: 'teach', move: 'swift', then: [{ t: 'var', value: -16 }] }] })
    menu = ['HEAL POWDER50', 'ENERGY ROOT80', 'IRON1,000', 'ZINC1,000', 'CANCEL']
    expect(play('A')).toMatchObject([{ t: 'ask', yes: [{ t: 'crush', id: 'ex-berry-powder' }] }, say('which'), { t: 'shop', items: ['healpowder', 'energyroot', 'iron', 'zinc'], points: { id: 'ex-berry-powder', cost: { iron: 1000 } } }, say('bye')])
    expect(left).toEqual([])
  })
  it('lights up a gym by counting who is beaten', () => {
    const { play, t } = place('A:\ncall Glow\nend\nGlow:\ncall Count\ngoto_if_eq VAR_0x8000, 0, Dark\nsetflashlevel 1\nreturn\nDark:\nsetflashlevel 7\nreturn\nCount:\nsetvar VAR_0x8000, 0\ngoto_if_not_defeated TRAINER_A, C2\naddvar VAR_0x8000, 1\nC2:\ngoto_if_not_defeated TRAINER_B, C3\naddvar VAR_0x8000, 1\nC3:\ngoto_if_not_defeated TRAINER_C, C4\naddvar VAR_0x8000, 1\nC4:\nreturn')
    expect(play('A')).toEqual([{ t: 'shared', id: 'ex-glow' }])
    const l = t.events['ex-glow'].script
    expect(l.filter((b) => b.t === 'if' && b.cond.kind === 'beaten')).toHaveLength(3)
    expect(l[l.length - 1]).toMatchObject({ t: 'if', then: [{ t: 'light', percent: 8, now: true }], else: [{ t: 'light', percent: 25, now: true }] })
  })
  it('shows paintings, and what there is to brag about', () => {
    const { play } = place('A:\ngoto_if_set FLAG_CUTE_PAINTING_MADE, B\nend\nB:\nshowcontestpainting 11\nend\nC:\nspecialvar VAR_RESULT, StickerManGetBragFlags\ngoto_if_eq VAR_RESULT, 3, D\nend\nD:\nmsgbox T_wow\nend')
    expect(play('A')).toMatchObject([{ t: 'if', cond: { kind: 'painting', id: 'cute', value: true }, then: [{ t: 'fade' }, { t: 'painting', of: 'cute' }] }])
    expect(play('C').filter((b) => b.t === 'if' && b.cond.kind === 'tally')).toHaveLength(3)
  })
})
