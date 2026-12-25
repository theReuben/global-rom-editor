import { afterEach, describe, expect, it } from 'vitest'
import { createMon } from '../src/engine/battle/mon'
import type { Project, SharedEvent } from '../src/engine/project'
import { contacts, incoming } from '../src/engine/phone'
import { obtain } from '../src/engine/state'
import { usesOf } from '../src/studio/uses'
import { Player } from './studio-player'
import { tinyProject } from './studio-fixture'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const event = (id: string, over: Partial<SharedEvent>): SharedEvent => ({ id, name: id, script: [{ t: 'say', text: `${id} here.` }], ...over })
const start = async (events: SharedEvent[], random = () => 0.5) => {
  const p: Project = tinyProject()
  p.events = Object.fromEntries(events.map((e) => [e.id, e]))
  g = new Player(p, { random })
  await g.run(20)
  return g.game
}
const met = { kind: 'switch' as const, id: 'met', value: true }

describe('the phone', () => {
  it('lists people once you know them, and calls them from the menu', async () => {
    const game = await start([event('mum', { phone: { when: null, about: 'Kind.' } }), event('ann', { phone: { when: met } }), event('other', {})])
    expect(contacts(game).map((e) => e.id)).toEqual(['mum'])
    game.s.switches.met = true
    expect(contacts(game).map((e) => e.id)).toEqual(['mum', 'ann'])
    let menu: string[] = []
    const choose = game.ui.choose.bind(game.ui)
    game.ui.choose = async (items, o) => { if (items.includes('Phone')) { menu = items; return items.indexOf('Phone') } return items.includes('ann') ? 1 : items.includes('Call') ? 0 : choose(items, o) }
    await g!.press('KeyM', 5)
    await g!.until(() => g!.said.includes('ann here.'), 600)
    expect(menu).toContain('Phone')
    expect(usesOf(game.p, 'switches', 'met').map((u) => u.event)).toEqual(['ann'])
  })
  it('rings by itself now and then, never twice in a row by the same person', async () => {
    const game = await start([event('mum', { phone: { when: null, rings: true } }), event('ann', { phone: { when: null, rings: true } }), event('shy', { phone: { when: null } })], () => 0)
    for (let i = 1; i < 300; i++) expect(incoming(game)).toBeNull()
    expect(incoming(game)).not.toBeNull()
    const first = game.s.caller
    game.s.quiet = 299
    incoming(game)
    expect([first, game.s.caller].sort()).toEqual(['ann', 'mum'])
  })
  it('a call that is part of the story comes once, some steps later', async () => {
    const game = await start([event('news', { script: [{ t: 'call', name: 'Ann', text: 'Guess what!' }, { t: 'switch', id: 'told', on: true }], phone: { when: met, soon: 3 } })])
    for (let i = 0; i < 9; i++) expect(incoming(game)).toBeNull()
    game.s.switches.met = true
    expect([incoming(game), incoming(game), incoming(game)]).toEqual([null, null, null])
    const go = incoming(game)!
    game.next = go
    await g!.until(() => !!game.s.switches.told, 600)
    expect(g!.said).toContain('Guess what!')
    expect(contacts(game)).toEqual([])
    for (let i = 0; i < 9; i++) expect(incoming(game)).toBeNull()
  })
})

describe('television', () => {
  it('shows what is on, and something about the player otherwise', async () => {
    const game = await start([event('quiz', { tv: { when: met } })])
    obtain(game.s, createMon(game.p, 'leafling', 5, game.gd.ppOf))
    await g!.play([{ t: 'tv' }])
    expect(g!.said).toHaveLength(1)
    expect(g!.said[0]).not.toContain('quiz')
    game.s.switches.met = true
    await g!.play([{ t: 'tv' }, { t: 'switch', id: 'after', on: true }])
    expect([g!.said[1], game.s.switches.after]).toEqual(['quiz here.', true])
  })
})
