import { afterEach, describe, expect, it } from 'vitest'
import { createMon } from '../src/engine/battle/mon'
import { checkProject, emptyMap, kindAt, type Block, type Project } from '../src/engine/project'
import { buildMaze, MAZE } from '../src/engine/series'
import { obtain } from '../src/engine/state'
import { Player } from './studio-player'
import { tinyProject } from './studio-fixture'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), seed / 2 ** 32)

function world(change: (p: Project) => void = () => {}) {
  const p = tinyProject(), base = p.trainers.rival
  for (let i = 0; i < 9; i++) p.trainers[`t${i}`] = { ...structuredClone(base), id: `t${i}`, name: `T${i}`, party: ['emberkit', 'leafling', 'emberkit', 'leafling'].map((species) => ({ species, level: 5, moves: ['tackle'], item: '' })) }
  p.trainers.chief = { ...structuredClone(base), id: 'chief', name: 'Chief', before: 'So you made it.' }
  // Pieces with a wall down one side, open all round the rest.
  for (const id of ['room1', 'room2']) { const m = emptyMap(id, id, 8, 8, 'tiles', 1); for (let y = 1; y < 6; y++) m.solid[y * 8 + (id === 'room1' ? 3 : 5)] = 1; p.maps[id] = m; p.mapOrder.push(id) }
  change(p)
  return p
}
const gentle = (q: Project) => { for (const t of Object.values(q.trainers)) for (const m of t.party) m.moves = ['splash'] }
const block = (over: Partial<Extract<Block, { t: 'series' }>>): Block => ({ t: 'series', battles: 3, team: 2, level: 20, trainers: Array.from({ length: 9 }, (_, i) => `t${i}`), wins: 'streak', then: [{ t: 'var', id: 'end', op: 'set', value: 1 }], else: [{ t: 'var', id: 'end', op: 'set', value: 2 }], ...over })
async function start(p: Project, strong = true) {
  g = new Player(p, { random: rng(3) })
  await g.run(20)
  for (let i = 0; i < 3; i++) obtain(g.game.s, createMon(p, 'thornling', 20, g.game.gd.ppOf, { perfect: true, random: rng(i + 1), moves: [strong ? 'earthquake' : 'splash'] }))
  const { game } = g
  game.battleSpeed = 20
  // Whoever can go next, goes.
  game.ui.party = async (o) => game.s.party.findIndex((m, i) => (!o?.ok || o.ok(m, i)) && (m.hp > 0 || !!o?.ok))
  return game
}

describe('a tournament', () => {
  it('goes to the final, where someone special can wait', async () => {
    const { s } = await start(world(gentle)), mine = structuredClone(s.party)
    await g!.play([block({ shape: 'bracket', bring: 3, bosses: [{ trainer: 'chief', at: 1 }] })], 60000)
    expect([s.vars.end, s.vars.streak]).toEqual([1, 3])
    expect(s.party).toEqual(mine)
    expect(g!.said.filter((x) => /Your opponent is/.test(x))).toHaveLength(3)
    expect(g!.said.find((x) => /The final/.test(x))).toContain('Chief')
  }, 60000)
  it('ends with the first loss', async () => {
    const { s } = await start(world(), false)
    await g!.play([block({ shape: 'bracket', bring: 3 })], 60000)
    expect([s.vars.end, s.vars.streak ?? 0]).toEqual([2, 0])
  }, 60000)
})

describe('rooms with doors', () => {
  it('lead to all sorts of things, and everyone is as before afterwards', async () => {
    const { s } = await start(world(gentle)), mine = structuredClone(s.party)
    await g!.play([block({ shape: 'doors', level: 0, battles: 10, bosses: [{ trainer: 'chief', at: 10 }] })], 90000)
    expect([s.vars.end, s.vars.streak]).toEqual([1, 10])
    expect(s.party).toEqual(mine)
    expect(g!.said.join()).toContain("There's only one way on.")
    expect(g!.said).toContain('So you made it.')
  }, 60000)
})

describe('a maze', () => {
  it('can always be finished', () => {
    const p = world()
    for (let seed = 1; seed <= 40; seed++) {
      const { map, start, exit } = buildMaze(p, [p.maps.room1, p.maps.room2], rng(seed), { trainers: ['t0', 't1', 't2'], items: ['potion', 'potion'] })!, w = map.w
      expect([map.w, map.h]).toEqual([32, 32])
      const blocked = new Set(map.objects.filter((o) => o.kind === 'character').map((o) => o.y * w + o.x)), seen = new Set([start.y * w + start.x]), queue = [...seen]
      for (const i of queue) for (const j of [i - w, i + w, i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1]) if (j >= 0 && j < w * w && !seen.has(j) && !blocked.has(j) && kindAt(p, map, j % w, Math.floor(j / w)) !== 'wall') { seen.add(j); queue.push(j) }
      expect(seen.has(exit.y * w + exit.x)).toBe(true)
      expect(new Set(map.objects.map((o) => `${o.x},${o.y}`)).size).toBe(map.objects.length)
    }
  })
  /** Puts the player beside the way up, then steps onto it. */
  const climb = async (game: Player['game']) => {
    const { exit } = game.s.maze!, me = game.world.player, m = game.world.map
    const [dir, dx, dy] = ([['Left', 1, 0], ['Right', -1, 0], ['Up', 0, 1], ['Down', 0, -1]] as const).find(([, x, y]) => kindAt(game.p, m, exit.x + x, exit.y + y) === 'floor' && !m.objects.some((o) => o.x === exit.x + x && o.y === exit.y + y))!
    Object.assign(me, { x: exit.x + dx, y: exit.y + dy, mv: null })
    game.sync()
    await g!.walk(dir)
  }
  it('is climbed floor by floor, and everything is given back', async () => {
    const p = world(gentle), game = await start(p), { s } = game, mine = structuredClone(s.party), bag = { ...s.bag }, at = { x: game.world.player.x, y: game.world.player.y }
    ;(game as any).o.testing = { ghost: false, calm: true }
    await g!.play([block({ shape: 'maze', pieces: ['room1', 'room2'], bosses: [{ trainer: 'chief', at: 3 }] })], 9000)
    for (let floor = 1; floor <= 3; floor++) {
      await g!.until(() => s.maze?.floor === floor && s.map === MAZE && !(game as any).busy, 9000)
      expect([s.bag, s.party.length]).toEqual([{}, 2])
      await climb(game)
    }
    await g!.until(() => s.vars.end !== undefined, 20000)
    expect([s.vars.end, s.vars.streak, s.map, s.maze]).toEqual([1, 3, 'town', undefined])
    expect([s.party, s.bag, { x: game.world.player.x, y: game.world.player.y }]).toEqual([mine, bag, at])
    expect(g!.said).toContain('So you made it.')
    expect([game.p.maps[MAZE], p.maps[MAZE]]).toEqual([undefined, undefined])
  }, 60000)
  it('losing to someone inside ends it, with no money lost', async () => {
    const game = await start(world(), false), { s } = game, money = s.money
    await g!.play([block({ shape: 'maze', pieces: ['room1', 'room2'] })], 9000)
    await g!.until(() => s.map === MAZE && !(game as any).busy, 9000)
    const foe = game.world.entities.find((e) => e.obj?.kind === 'character' && e.obj.trainer)!, me = game.world.player
    const [x, y, dir] = ([[foe.x + 1, foe.y, 'left'], [foe.x - 1, foe.y, 'right'], [foe.x, foe.y + 1, 'up'], [foe.x, foe.y - 1, 'down']] as const).find(([a, b]) => kindAt(game.p, game.world.map, a, b) === 'floor')!
    Object.assign(me, { x, y, dir, mv: null })
    game.sync()
    await g!.until(() => s.vars.end !== undefined, 30000)
    expect([s.vars.end, s.map, s.money, s.maze, s.party.length]).toEqual([2, 'town', money, undefined, 3])
    expect(Object.keys(s.beaten)).toEqual([])
  }, 60000)
  it('asks for maps to build from', () => {
    const p = world((q) => { q.start.intro = 'x'; q.events = { x: { id: 'x', name: 'X', script: [block({ shape: 'maze' })] } } })
    expect(checkProject(p).map((x) => x.text).join()).toMatch(/a map to build floors from/)
  })
})

describe('shops', () => {
  it('can take points instead of money', async () => {
    const { s } = await start(world())
    s.vars.points = 9
    await g!.script([{ t: 'shop', items: ['potion'], points: { id: 'points', cost: { potion: 4 } } }])
    await g!.until(() => s.vars.points !== 9, 900)
    expect([s.vars.points, s.bag.potion, s.money]).toEqual([5, 1, 500])
  })
})
