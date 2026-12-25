import { afterEach, expect, it } from 'vitest'
import { starterProject } from '../src/starter'
import { Player } from './studio-player'

let g: Player | null = null
afterEach(() => { g?.stop(); g = null })
const open = () => {
  const p = starterProject('T'), m = p.maps[p.start.map]
  m.objects = []; m.encounters = { rate: 0, list: [] }; m.solid.fill(2); m.indoor = false
  p.items.bike = { ...Object.values(p.items)[0], id: 'bike', name: 'Bicycle', effect: { kind: 'bike' } }
  p.start.x = 1; p.start.y = 3
  return p
}
const far = async (p: ReturnType<typeof open>, ride: boolean) => {
  g = new Player(p, {})
  await g.run(30)
  if (ride) { expect(g.game.fieldItem(p.items.bike)).toBeNull(); await g.until(() => !!g!.game.s.riding && !(g!.game as any).busy) }
  const x = g.game.world.player.x
  ;(g as any).key('keydown', 'ArrowRight'); await g.run(50); (g as any).key('keyup', 'ArrowRight'); await g.run(20)
  const n = g.game.world.player.x - x
  g.stop()
  return n
}
it('a bicycle is faster than walking', async () => {
  expect(await far(open(), true)).toBeGreaterThan(await far(open(), false) + 1)
})
it('stays outside', async () => {
  const p = open()
  p.maps[p.start.map].indoor = true
  g = new Player(p, {})
  await g.run(30)
  expect(g.game.fieldItem(p.items.bike)).toMatch(/can't ride/)
})
it('testing can go through walls and skip battles', async () => {
  const go = async (on: boolean) => {
    const p = open(), m = p.maps[p.start.map]
    m.solid.fill(1)
    m.encounters = { rate: 100, list: [{ species: Object.keys(p.species)[0], min: 2, max: 2, weight: 100 }] }
    g = new Player(p, { testing: { ghost: on, calm: on } })
    await g.run(30)
    const x = g.game.world.player.x
    ;(g as any).key('keydown', 'ArrowRight'); await g.run(60); (g as any).key('keyup', 'ArrowRight')
    const n = g.game.world.player.x - x
    g.stop()
    return n
  }
  expect(await go(false)).toBe(0)
  expect(await go(true)).toBeGreaterThan(1)
})
