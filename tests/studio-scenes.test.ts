import { afterEach, describe, expect, it } from 'vitest'
import { emptyMap, type Block, type MapObject, type Project } from '../src/engine/project'
import { holds, newState } from '../src/engine/state'
import { starterProject } from '../src/starter'
import { Player } from './studio-player'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const person = (id: string, x: number, y: number, more = {}): MapObject => ({ kind: 'character', id, name: id, x, y, sprite: 'hero', dir: 'down', movement: 'still', script: [], trainer: null, showIf: null, ...more })
const event = (id: string, when: 'step' | 'arrive' | 'before', script: Block[], more = {}): MapObject => ({ kind: 'trigger', id, name: id, x: 0, y: 0, w: 1, h: 1, once: false, when, script, showIf: null, ...more })
function game(objects: MapObject[], more?: (p: Project) => void) {
  const p = starterProject('T'), set = Object.keys(p.tilesets)[0]
  p.maps.stage = { ...emptyMap('stage', 'Stage', 9, 5, set), objects }
  p.maps.away = emptyMap('away', 'Away', 5, 5, set)
  p.maps.stage.solid.fill(2); p.maps.away.solid.fill(2)
  p.mapOrder.push('stage', 'away')
  Object.assign(p.start, { map: 'stage', x: 4, y: 4, intro: undefined })
  more?.(p)
  g = new Player(p, {})
  return g.game
}
const where = (id: string) => { const e = g!.game.world.entities.find((x) => x.id === id)!; return [e.x, e.y] }

describe('scenes', () => {
  it('several people walk at once, and the event waits for them', async () => {
    game([person('a', 0, 0), person('b', 0, 1)])
    const t = await g!.script([{ t: 'move', who: 'a', steps: ['right', 'right', 'right'], meanwhile: true }, { t: 'move', who: 'b', steps: ['fast right', 'fast right', 'look up'], meanwhile: true }, { t: 'settle' }, { t: 'switch', id: 'done', on: true }])
    await g!.run(20)
    expect(where('a')[0]).toBeGreaterThan(0)
    expect(where('b')[0]).toBe(2)
    expect(g!.game.s.switches.done).toBeUndefined()
    await g!.until(() => t.done)
    expect([where('a'), where('b'), g!.game.s.switches.done]).toEqual([[3, 0], [2, 1], true])
  })
  it('people can hop, jump, hide and walk through things', async () => {
    game([person('a', 0, 0), person('b', 1, 0)])
    await g!.play([{ t: 'move', who: 'a', steps: ['hop', 'right', 'jump right', 'hide', 'show'], through: true }])
    expect(where('a')).toEqual([2, 0])
  })
  it('sets the map up before it is seen, then greets, one event leading to the next', async () => {
    const at = { kind: 'var' as const, id: 'n', op: '=' as const }
    game([person('a', 0, 0), event('set', 'before', [{ t: 'place', who: 'a', x: 6, y: 2, dir: 'up' }]),
      event('one', 'arrive', [{ t: 'var', id: 'n', op: 'set', value: 1 }], { showIf: { ...at, value: 0 } }), event('two', 'arrive', [{ t: 'var', id: 'n', op: 'set', value: 2 }], { showIf: { ...at, value: 1 } })])
    await g!.run(40)
    expect(where('a')).toEqual([6, 2])
    expect(g!.game.s.vars.n).toBe(2)
  })
  it('changes a tile until the player leaves, or for good', async () => {
    const G = game([]), c = 1
    await g!.play([{ t: 'tile', x: 1, y: 1, cells: [c, 0, 0, 1] }, { t: 'tile', x: 2, y: 1, cells: [c, 0, 0, 1], keep: true }])
    expect([G.world.map.solid[10], G.world.map.solid[11]]).toEqual([1, 1])
    await g!.play([{ t: 'warp', map: 'away', x: 1, y: 1, dir: 'down' }, { t: 'warp', map: 'stage', x: 4, y: 4, dir: 'down' }])
    expect([G.world.map.solid[10], G.world.map.solid[11]]).toEqual([2, 1])
    expect(G.p.maps.stage.solid[11]).toBe(2)
  })
  it('someone sent away for a scene is back next time, and someone brought in goes', async () => {
    const G = game([person('a', 0, 0), person('b', 1, 0, { showIf: { kind: 'switch', id: 'never', value: true } })])
    const here = (id: string) => G.world.present(G.world.entities.find((e) => e.id === id)!)
    await g!.play([{ t: 'vanish', who: 'a', gone: true, brief: true }, { t: 'vanish', who: 'b', gone: false, brief: true }])
    expect([here('a'), here('b')]).toEqual([false, true])
    await g!.play([{ t: 'warp', map: 'away', x: 1, y: 1, dir: 'down' }, { t: 'warp', map: 'stage', x: 4, y: 4, dir: 'down' }])
    expect([here('a'), here('b')]).toEqual([true, false])
  })
  it('looks change with the story, and switches can start on', async () => {
    const G = game([person('a', 0, 0, { looks: [{ when: { kind: 'switch', id: 'old', value: true }, sprite: 'granny' }] })], (p) => { p.start.switches = ['old']; p.characters.granny = { ...p.characters.hero, id: 'granny' } })
    await g!.run(20)
    const o = G.world.entities[0].obj!
    expect(G.world.spriteOf(o)).toBe('granny')
    G.s.switches.old = false
    expect(G.world.spriteOf(o)).toBe('hero')
  })
  it('hands over eggs, marks trainers and rolls numbers', async () => {
    const G = game([]), sp = Object.keys(G.p.species)[0], t = Object.keys(G.p.trainers)[0]
    await g!.play([{ t: 'givePokemon', species: sp, level: 5, egg: true }, { t: 'beat', trainer: t, on: true }, { t: 'var', id: 'r', op: 'random', value: 4 }])
    expect(G.s.party[G.s.party.length - 1].egg).toBeGreaterThan(0)
    expect(G.s.beaten[t]).toBe(true)
    expect(G.s.vars.r).toBe(2)
    expect(holds({ ...newState(G.p), dir: 'up' }, { kind: 'facing', id: 'up' })).toBe(true)
  })
})
