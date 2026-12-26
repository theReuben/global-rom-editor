import { afterEach, describe, expect, it } from 'vitest'
import { appeal, contestKind, LINES, payout, PRIZES, REELS, ribbonOf, winsOn } from '../src/engine/attractions'
import { removeMap, paintLook, resizeMap } from '../src/engine/build'
import { createMon } from '../src/engine/battle/mon'
import { checkProject, emptyMap, reform, type Block, type CharacterObject, type Project } from '../src/engine/project'
import { holds, obtain } from '../src/engine/state'
import { Player } from './studio-player'
import { tinyProject } from './studio-fixture'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const patch = (item = ''): CharacterObject => ({ kind: 'character', id: 'soil', name: 'Berry patch', x: 3, y: 2, sprite: 'hero', dir: 'down', movement: 'still', script: [], trainer: null, showIf: null, patch: { item } })
function world(change: (p: Project) => void = () => {}) {
  const p = tinyProject()
  p.items.oran = { id: 'oran', name: 'Oran Berry', desc: '', pocket: 'items', price: 20, icon: '', effect: { kind: 'none' }, grows: { hours: 4, crop: 2 }, flavour: { cute: 10, tough: -4 } }
  p.items.lamp = { id: 'lamp', name: 'Lamp', desc: '', pocket: 'items', price: 20, icon: '', effect: { kind: 'decor', sprite: 'hero' } }
  change(p)
  return p
}
const start = async (p: Project, members: [string, number][] = [['leafling', 12]], random?: () => number) => {
  g = new Player(p, { random })
  await g.run(20)
  for (const [id, lv] of members) obtain(g.game.s, createMon(p, id, lv, g.game.gd.ppOf))
  return g.game
}

describe('games for coins', () => {
  it('reels line up on the rows that were bet on', () => {
    const sevens = REELS.map((r) => r.indexOf(0))
    expect(payout(sevens, 1)).toEqual({ coins: PRIZES[0], lines: [LINES[0][0]] })
    const above = sevens.map((n) => n + 1)
    expect(payout(above, 1).lines.some((l) => l[0] === -1)).toBe(false)
    expect(payout(above, 2).lines).toContainEqual([-1, -1, -1])
  })
  it('slots give back less than they take, but not much less', () => {
    let back = 0, n = 0
    for (let a = 0; a < 18; a++) for (let b = 0; b < 18; b++) for (let c = 0; c < 18; c++) { back += payout([a, b, c], 3).coins; n += 3 }
    expect(back / n).toBeGreaterThan(0.3)
    expect(back / n).toBeLessThan(1)
  })
  it('roulette pays by how likely a bet is', () => {
    const all = (bet: { color: number; mark: number }) => Array.from({ length: 12 }, (_, i) => winsOn(bet, i)).reduce((a, b) => a + b, 0)
    expect([all({ color: 1, mark: -1 }), all({ color: -1, mark: 2 }), all({ color: 3, mark: 0 })]).toEqual([12, 12, 12])
  })
  it('plays both to the end, and coins count as a condition', async () => {
    const { s } = await start(world())
    await g!.play([{ t: 'coins', amount: 5 }])
    expect(holds(s, { kind: 'coins', id: '', op: '>=', value: 5 })).toBe(true)
    for (const game of ['slots', 'roulette'] as const) {
      const before = s.coins!, t = await g!.script([{ t: 'arcade', game, luck: 3 }])
      await g!.press('KeyZ', 30)
      if (game === 'slots') for (let i = 0; i < 3; i++) await g!.press('KeyZ', 40)
      else await g!.run(220)
      expect(s.coins).not.toBe(before)
      await g!.until(() => t.done, 400, 'KeyX')
    }
    await g!.play([{ t: 'coins', amount: -99999 }, { t: 'arcade', game: 'slots', luck: 1 }])
    expect(s.coins).toBe(0)
  })
})

describe('contests', () => {
  it('moves suit a kind; repeating bores and a full crowd cheers', () => {
    expect(contestKind({ type: 'Fire' })).toBe('beauty')
    expect(contestKind({ type: 'Fire', contest: 'Clever' })).toBe('smart')
    const m = { power: 80, category: 'Special', kind: 'cute' as const }
    expect(appeal(m, 'cute', 0, 0)).toEqual({ hearts: 5, crowd: 1 })
    expect(appeal(m, 'cute', 1, 0).hearts).toBe(3)
    expect(appeal(m, 'cool', 0, 0).crowd).toBe(-1)
    expect(appeal(m, 'cute', 0, 4).hearts).toBe(11)
  })
  it('a well-prepared Pokémon wins a ribbon, which opens the next rank', async () => {
    const game = await start(world()), { s } = game
    s.party[0].flair = { tough: 255 }
    const show = (rank: 1 | 2): Block => ({ t: 'contest', kind: 'tough', rank, then: [{ t: 'var', id: 'won', op: 'set', value: rank }], else: [{ t: 'var', id: 'won', op: 'set', value: -rank }] })
    await g!.play([show(2)])
    expect(s.vars.won).toBe(-2)
    await g!.play([show(1)], 12000)
    if (s.vars.won === 1) expect(s.party[0].ribbons).toEqual([ribbonOf('tough', 1)])
    else expect(s.party[0].ribbons).toBeUndefined()
    s.party[0].ribbons = [ribbonOf('tough', 1)]
    g!.said.length = 0
    await g!.play([show(2)], 12000)
    expect(g!.said.some((x) => x.startsWith('Welcome'))).toBe(true)
  }, 20000)
  it('blending uses up a berry and makes its eater better at some kinds', async () => {
    const { s } = await start(world())
    s.bag = { oran: 1 }
    await g!.play([{ t: 'blend' }])
    expect(s.bag.oran).toBeUndefined()
    expect(s.party[0].flair!.cute).toBeGreaterThan(0)
    expect(s.party[0].flair!.tough).toBe(0)
  })
})

describe('berries and rooms', () => {
  it('soil is planted, watered and picked, and time does the rest', async () => {
    const game = await start(world((p) => { p.maps.town.objects = [patch()] })), { s } = game, o = game.world.map.objects[0] as CharacterObject
    s.bag = { oran: 1 }
    const talk = async () => { await g!.walk('Right', 2); const t = { done: false }; game.next = () => (game as any).tend(o).then(() => { t.done = true }); await g!.until(() => t.done) }
    expect(game.growing(o)).toBeNull()
    await talk()
    expect([s.bag.oran, s.patches!['town/soil'].item]).toEqual([undefined, 'oran'])
    expect(game.growing(o)!.part).toBeLessThan(0.01)
    await talk()
    expect(s.patches!['town/soil'].wet).toBe(1)
    s.patches!['town/soil'].at -= 5 * 3600_000
    expect(game.growing(o)!.part).toBe(1)
    await talk()
    expect(s.bag.oran).toBe(2)
    expect(game.growing(o)).toBeNull()
  })
  it('one that starts ripe can be picked once', async () => {
    const game = await start(world((p) => { p.maps.town.objects = [patch('oran')] })), o = game.world.map.objects[0] as CharacterObject
    expect(game.growing(o)!.part).toBe(1)
    const t = { done: false }; game.next = () => (game as any).tend(o).then(() => { t.done = true }); await g!.until(() => t.done)
    expect([game.s.bag.oran, game.growing(o)]).toEqual([2, null])
  })
  it('furniture is put down, blocks the way, stays, and goes back in the bag', async () => {
    const game = await start(world()), { s } = game
    s.bag = { lamp: 1 }
    let t = await g!.script([{ t: 'decorate' }])
    await g!.press('KeyZ', 12); await g!.press('KeyZ', 12)
    await g!.press('ArrowRight', 6); await g!.press('KeyZ', 12)
    await g!.until(() => t.done, 600, 'KeyX')
    expect(s.decor).toEqual({ town: [{ item: 'lamp', x: 3, y: 2 }] })
    expect(s.bag.lamp).toBeUndefined()
    expect(game.world.entityAt(3, 2)?.id).toBe('decor 3 2')
    game.world.enter('town', true)
    expect(game.world.tryStep(game.world.player, 'right').kind).not.toBe('ok')
    t = await g!.script([{ t: 'decorate' }])
    await g!.press('ArrowDown', 6); await g!.press('KeyZ', 12)
    await g!.press('ArrowRight', 6); await g!.press('KeyZ', 12)
    await g!.until(() => t.done, 600, 'KeyX')
    expect([s.bag.lamp, s.decor!.town, game.world.entityAt(3, 2) ?? null]).toEqual([1, [], null])
  })
})

describe('bigger furniture', () => {
  const start2 = () => start(world((p) => {
    p.items.mat = { ...p.items.lamp, id: 'mat', name: 'Mat', effect: { kind: 'decor', sprite: 'hero', on: 'flat', wide: 3 } }
    p.items.desk = { ...p.items.lamp, id: 'desk', name: 'Desk', effect: { kind: 'decor', sprite: 'hero', wide: 2, deep: 2 } }
  }))
  it('fills all its squares, and flat things can be walked on', async () => {
    const { world: w } = await start2(), at = (item: string, x: number, y: number) => w.furniture({ item, x, y })[0]
    w.entities.push(at('desk', 3, 3), at('mat', 1, 1))
    expect([[3, 3], [4, 3], [3, 2], [4, 2]].map(([x, y]) => w.entityAt(x, y)?.obj?.name)).toEqual(['Desk', 'Desk', 'Desk', 'Desk'])
    expect([w.entityAt(5, 3), w.entityAt(3, 1), w.entityAt(1, 1)]).toEqual([null, null, null])
  })
})

describe('people who help with moves', () => {
  it('forgotten moves come back, for a price', async () => {
    const { s } = await start(world())
    s.party[0].moves = s.party[0].moves.filter((m) => m.id !== 'growl').slice(0, 2)
    await g!.play([{ t: 'moves', how: 'remember', cost: 'oran' }])
    expect(g!.said.some((x) => x.includes('Oran Berry'))).toBe(true)
    s.bag = { oran: 2 }
    const before = s.party[0].moves.length
    await g!.play([{ t: 'moves', how: 'remember', cost: 'oran' }])
    expect([s.party[0].moves.length, s.bag.oran]).toEqual([before + 1, 1])
    await g!.play([{ t: 'moves', how: 'forget' }])
    expect(s.party[0].moves.length).toBe(before)
    expect(holds(s, { kind: 'knows', id: s.party[0].moves[0].id, value: true })).toBe(true)
    expect(holds(s, { kind: 'knows', id: 'surf', value: true })).toBe(false)
  })
  it('a lesson can lead on to something, but only once learned', async () => {
    const { s } = await start(world())
    s.party[0].moves = s.party[0].moves.slice(0, 1)
    await g!.play([{ t: 'teach', move: 'swift', then: [{ t: 'switch', id: 'taught', on: true }] }])
    expect([s.switches.taught, s.party[0].moves.some((m) => m.id === 'swift')]).toEqual([true, true])
  })
})

describe('battles with rules of their own', () => {
  const series = (over: object): Block => ({ t: 'series', battles: 2, team: 1, level: 10, trainers: ['rival'], wins: 'streak', then: [{ t: 'var', id: 'end', op: 'set', value: 1 }], else: [{ t: 'var', id: 'end', op: 'set', value: 2 }], ...over })
  it('borrowed Pokémon fight, and the real party comes back untouched', async () => {
    const { s } = await start(world(), [['leafling', 40]]), mine = structuredClone(s.party)
    await g!.play([series({ borrow: true })], 30000)
    expect(s.party).toEqual(mine)
    expect([1, 2]).toContain(s.vars.end)
  }, 30000)
  it('judged battles end in time, and Pokémon can choose for themselves', async () => {
    for (const rule of ['judged', 'instinct'] as const) {
      const { s } = await start(world(), [['leafling', 40]])
      await g!.play([series({ rule })], 30000)
      expect([1, 2]).toContain(s.vars.end)
      if (s.vars.end === 1) expect(s.vars.streak).toBe(2)
      g!.stop()
    }
  }, 40000)
})

describe('places that change', () => {
  const look = (p: Project) => {
    const m = p.maps.town, id = paintLook(p, m), painted = p.maps[id]
    painted.solid[2 * 8 + 3] = 1
    painted.layers.ground[2 * 8 + 3] = 5
    return { form: m.forms![0], id }
  }
  it('another look is painted on its own map, played, asked about, and undone', async () => {
    const p = world(), { form } = look(p)
    expect(reform(p, p.maps.town, form.id).solid[19]).toBe(1)
    const game = await start(p)
    expect(game.world.tryStep(game.world.player, 'right').kind).toBe('ok')
    await g!.play([{ t: 'form', id: form.id }])
    expect(game.world.tryStep(game.world.player, 'right').kind).toBe('blocked')
    expect(holds(game.s, { kind: 'form', id: form.id, value: true })).toBe(true)
    await g!.play([{ t: 'form', id: '' }])
    expect(game.world.tryStep(game.world.player, 'right').kind).toBe('ok')
  })
  it('looks move with the map, and go when their painting does', () => {
    const p = world(), m = p.maps.town
    m.forms = [{ id: 'f', name: 'F', cells: [[1, 1, 5, 0, 0, 1]] }]
    resizeMap(p, m, m.w + 2, m.h, 2, 0)
    expect(p.maps.town.forms![0].cells[0].slice(0, 2)).toEqual([3, 1])
    const q = world(), { id } = look(q)
    removeMap(q, id)
    expect(q.maps.town.forms?.length ?? 0).toBe(0)
  })
  it('a shut door is a wall until an event opens it', async () => {
    const game = await start(world((p) => { p.maps.inside = emptyMap('inside', 'Inside', 4, 4, 'tiles', 1); p.mapOrder.push('inside'); p.maps.town.objects = [{ kind: 'door', id: 'd', name: 'Door', x: 3, y: 2, to: { map: 'inside', x: 1, y: 1, dir: 'down' }, exit: null, shut: true, showIf: null }] }))
    expect(game.world.tryStep(game.world.player, 'right').kind).toBe('blocked')
    await g!.play([{ t: 'tile', x: 3, y: 2, cells: [6, 0, 0, 0] }])
    await g!.walk('Right')
    await g!.run(60)
    expect(game.s.map).toBe('inside')
  })
  it('thin floor counts the steps, for doors that wait for a number', async () => {
    const game = await start(world((p) => { p.tilesets.tiles.kinds[6] = 'thin'; p.maps.town.cracks = 'steps'; p.maps.town.layers.ground[2 * 8 + 3] = 7 }))
    await g!.walk('Right'); await g!.run(20)
    expect(game.s.vars.steps).toBe(1)
  })
})

it('says what an unfinished piece is missing', () => {
  const p = world((q) => { q.maps.town.objects = [patch('potion'), { kind: 'sign', id: 's', name: 'Helper', x: 1, y: 1, script: [{ t: 'moves', how: 'remember', cost: 'gone' }, { t: 'form', id: 'gone' }], showIf: null }] })
  const text = checkProject(p).map((x) => x.text).join('\n')
  for (const x of ["can't be planted", 'an item', 'a look for a place']) expect(text).toContain(x)
})

describe('powder, paintings and light', () => {
  it('berries become powder, and winners are painted', async () => {
    const { s } = await start(world())
    s.bag.oran = 3
    const t = await g!.script([{ t: 'crush', id: 'powder' }])
    await g!.until(() => t.done, 600, 'KeyZ')
    expect(s.vars.powder).toBeGreaterThanOrEqual(10)
    expect(s.bag.oran ?? 0).toBeLessThan(3)
    expect(holds(s, { kind: 'painting', id: 'cute', value: true })).toBe(false)
    s.paintings = [{ kind: 'cute', rank: 4, species: 'leafling', name: 'Leaf', shiny: false }]
    expect(holds(s, { kind: 'painting', id: 'cute', value: true })).toBe(true)
    await g!.play([{ t: 'painting', of: 'cute' }, { t: 'painting', of: 3 }])
  })
  it('light lasts until the player leaves', async () => {
    const game = await start(world())
    await g!.play([{ t: 'light', percent: 8, now: true }])
    expect(game.s.light).toEqual({ map: game.world.map.id, percent: 8 })
    await g!.play([{ t: 'light', percent: 50 }])
    expect(game.s.light!.percent).toBe(50)
    expect(holds(game.s, { kind: 'tally', id: 'fame', op: '>=', value: 1 })).toBe(false)
    await g!.play([{ t: 'fame' }])
    expect(holds(game.s, { kind: 'tally', id: 'fame', op: '=', value: 1 })).toBe(true)
  })
})
