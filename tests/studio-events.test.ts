import { afterEach, describe, expect, it } from 'vitest'
import { checkProject, conditions, walkBlocks, type Block, type Project } from '../src/engine/project'
import { holds, newState } from '../src/engine/state'
import { usesOf } from '../src/studio/uses'
import { tinyProject } from './studio-fixture'
import { Player } from './studio-player'

let on: Player | null = null
const play = (p: Project, o?: ConstructorParameters<typeof Player>[1]) => (on = new Player(p, o))
afterEach(() => { on?.stop(); on = null })
const say = (text: string): Block => ({ t: 'say', text })

function story(): Project {
  const p = tinyProject()
  p.badges = [{ id: 'stone', name: 'Stone Badge', icon: '' }]
  p.events = { hello: { id: 'hello', name: 'Hello', script: [say('Shared hello')] } }
  p.texts = { rival: "Rival's name" }
  p.rules.nicknames = false
  return p
}

describe('story steps', () => {
  it('runs the chosen branch of a question', async () => {
    const g = play(story())
    const t = await g.script([{ t: 'choose', text: 'Which?', options: [{ label: 'A', then: [say('first')] }, { label: 'B', then: [say('second')] }, { label: 'C', then: [say('third')] }] }])
    await g.run(40)
    await g.press('ArrowDown')
    await g.until(() => t.done)
    expect(g.said).toEqual(['Which?', 'second'])
  })

  it('remembers badges, words and shared events', async () => {
    const g = play(story())
    const t = await g.script([{ t: 'badge', id: 'stone', on: true }, { t: 'typeText', id: 'rival', text: 'Name?', suggest: 'Sam' }, { t: 'shared', id: 'hello' }, say('Hi {text:rival}, {player}!')])
    await g.until(() => !!g.game.input.onType)
    await g.clear()
    await g.type('Robin')
    await g.until(() => t.done)
    expect(g.game.s.badges).toEqual({ stone: true })
    expect(g.said.slice(-2)).toEqual(['Shared hello', 'Hi Robin, Alex!'])
  })

  it('gives, trades and takes Pokémon', async () => {
    const g = play(story())
    await g.play([{ t: 'givePokemon', species: 'leafling', level: 5, nickname: 'Bud', shiny: true }, { t: 'trade', want: 'leafling', species: 'emberkit', nickname: 'Ash', then: [say('traded')], else: [] }])
    expect(g.game.s.party.map((m) => [m.species, m.nickname, m.level])).toEqual([['emberkit', 'Ash', 5]])
    expect(g.said[g.said.length - 1]).toBe('traded')
    await g.play([{ t: 'takePokemon', species: 'emberkit' }])
    expect(g.game.s.party).toEqual([])
  })

  it('always hands the screen back after a cutscene', async () => {
    const g = play(story())
    const t = await g.script([{ t: 'fade', to: 'black', ms: 200 }, { t: 'camera', dx: 3, dy: 0, ms: 200 }, { t: 'picture', species: 'leafling' }, { t: 'wait', ms: 500 }])
    await g.run(40)
    expect(g.game.stage).toMatchObject({ veil: 1, cam: [3, 0], picture: 'pokemon/leafling/front.png' })
    await g.until(() => t.done)
    expect(g.game.stage).toMatchObject({ veil: 0, cam: [0, 0], picture: '' })
  })

  it('sends people away for good and brings them back', async () => {
    const p = story()
    p.maps.town.objects.push({ kind: 'character', id: 'ann', name: 'Ann', x: 5, y: 2, sprite: 'hero', dir: 'down', movement: 'still', script: [] })
    const g = play(p)
    await g.play([{ t: 'place', who: 'ann', x: 3, y: 3, dir: 'left' }])
    expect(g.game.world.entityAt(3, 3)?.id).toBe('ann')
    await g.play([{ t: 'vanish', who: 'ann', gone: true }])
    g.game.world.enter('town', true)
    expect(g.game.world.entityAt(5, 2)).toBeNull()
    await g.play([{ t: 'vanish', who: 'ann', gone: false }])
    expect(g.game.world.entityAt(5, 2)?.id).toBe('ann')
  })

  it('carries on after a battle that may be lost, and knows how it ended', async () => {
    const p = story()
    p.trainers.rival.party = [{ species: 'emberkit', level: 90, moves: ['flamethrower'], item: '' }]
    const g = play(p)
    await g.play([{ t: 'givePokemon', species: 'leafling', level: 3 }, { t: 'trainerBattle', trainer: 'rival', canLose: true }, { t: 'if', cond: { kind: 'result', id: 'lose' }, then: [say('Better luck next time')], else: [say('Wow')] }], 20000)
    expect(g.said[g.said.length - 1]).toBe('Better luck next time')
    expect(g.game.s.party[0].hp).toBeGreaterThan(0)
    expect(g.game.s.money).toBe(500)
  })

  it('plays events on arrival, once when asked', async () => {
    const p = story()
    p.maps.town.objects.push({ kind: 'trigger', id: 't', name: 'Welcome', x: 0, y: 0, w: 1, h: 1, once: true, when: 'arrive', script: [say('Welcome!')] })
    const g = play(p)
    await g.until(() => g.said.length > 0)
    await g.run(200)
    await g.play([{ t: 'warp', map: 'town', x: 1, y: 1, dir: 'down' }])
    await g.run(60)
    expect(g.said).toEqual(['Welcome!'])
  })

  it('opens a new game with a name, a look and the opening event', async () => {
    const p = story()
    p.characters.other = { ...p.characters.hero, id: 'other', name: 'Other' }
    p.start.looks = ['hero', 'other']
    p.start.intro = 'hello'
    const g = play(p, { fromTitle: true })
    await g.until(() => !!g.game.input.onType)
    await g.clear()
    await g.type('Kit')
    await g.press('ArrowRight')
    await g.press('KeyZ')
    await g.until(() => g.said.length > 0)
    expect([g.game.s.name, g.game.s.sprite, g.said[0]]).toEqual(['Kit', 'other', 'Shared hello'])
  })

  it('rolls the credits and goes back to the title', async () => {
    const g = play(story(), { fromTitle: true })
    await g.until(() => !!g.game.input.onType)
    await g.type('')
    await g.until(() => !!g.game.world, 300, null)
    await g.run(40)
    const t = await g.script([{ t: 'credits' }, say('never')])
    await g.until(() => t.done, 8000)
    expect(g.said).not.toContain('never')
    expect(g.saved).not.toBeNull()
  })
})

describe('conditions', () => {
  it('tests everything they can ask about', () => {
    const s = newState(story(), { badges: { stone: true }, last: 'caught', beaten: { rival: true }, owned: { leafling: true } })
    expect(holds(s, { kind: 'badge', id: 'stone' })).toBe(true)
    expect(holds(s, { kind: 'badges', id: '', op: '>=', value: 2 })).toBe(false)
    expect(holds(s, { kind: 'money', id: '', op: '<=', value: 500, and: [{ kind: 'beaten', id: 'rival' }, { kind: 'result', id: 'caught' }] })).toBe(true)
    expect(holds(s, { kind: 'money', id: '', op: '<=', value: 500, and: [{ kind: 'look', id: 'nobody' }] })).toBe(false)
    expect(holds(s, { kind: 'owned', id: '', op: '=', value: 1 })).toBe(true)
  })
})

describe('looking after a story', () => {
  it('finds broken references inside any nesting, and in shared events', () => {
    const p = story()
    p.events!.hello.script = [{ t: 'choose', text: '', options: [{ label: 'x', then: [{ t: 'random', percent: 5, then: [{ t: 'badge', id: 'none', on: true }], else: [] }] }] }]
    expect([...walkBlocks(p.events!.hello.script)]).toHaveLength(3)
    expect(checkProject(p).filter((x) => x.severity === 'error').map((x) => x.text)).toEqual(["The event in the shared event Hello uses a badge that isn't in the game."])
  })
  it('lists where things are used', () => {
    const p = story()
    p.switches.met = 'Met'
    p.maps.town.objects.push({ kind: 'sign', id: 's', name: 'Sign', x: 1, y: 1, script: [{ t: 'if', cond: { kind: 'badge', id: 'stone', and: [{ kind: 'switch', id: 'met' }] }, then: [say('{text:rival}')], else: [] }] })
    expect(usesOf(p, 'switches', 'met')).toEqual([{ text: 'Sign in Town', map: 'town', object: 's', event: undefined }])
    expect(usesOf(p, 'texts', 'rival')).toHaveLength(1)
    expect(usesOf(p, 'badges', 'stone')).toHaveLength(1)
    expect(conditions(null)).toEqual([])
  })
})
