import { afterEach, describe, expect, it } from 'vitest'
import { emptyMap, type Block, type Project } from '../src/engine/project'
import { landingOf, regionOf } from '../src/engine/region'
import { connect } from '../src/engine/build'
import { tinyProject } from './studio-fixture'
import { Player } from './studio-player'

let on: Player | null = null
afterEach(() => { on?.stop(); on = null })
const play = (p: Project, o?: ConstructorParameters<typeof Player>[1]) => (on = new Player(p, o))
const mons = (...ids: string[]): Block[] => ids.map((species) => ({ t: 'givePokemon', species, level: 5, nickname: species.slice(0, 4) }))

/** Two towns side by side, one with a place that heals, and an island. */
function world(): Project {
  const p = tinyProject()
  p.rules.nicknames = false
  for (const [id, w] of [['east', 10], ['island', 6]] as const) { p.maps[id] = emptyMap(id, id, w, 6, 'tiles', 1); p.mapOrder.push(id) }
  connect(p, 'town', 'east', 'east', 1)
  p.maps.clinic = { ...emptyMap('clinic', 'Clinic', 6, 6, 'tiles', 1), indoor: true }
  p.mapOrder.push('clinic')
  p.maps.clinic.objects.push({ kind: 'sign', id: 'n', name: 'Nurse', x: 2, y: 2, script: [{ t: 'heal' }] })
  p.maps.east.objects.push({ kind: 'door', id: 'd', name: 'Door', x: 4, y: 2, to: { map: 'clinic', x: 2, y: 5, dir: 'up' } })
  return p
}

describe('the region map', () => {
  it('keeps joined maps in place and sets others beside them', () => {
    const r = regionOf(world())
    expect(r.maps.map((m) => [m.map.id, m.x, m.y])).toEqual([['town', 0, 0], ['east', 8, 1], ['island', 24, 0]])
  })
  it('lands outside a place that heals, or wherever the maker says', () => {
    const p = world()
    expect(landingOf(p, p.maps.east)).toEqual({ x: 4, y: 3 })
    expect(landingOf(p, p.maps.town)).toBeNull()
    p.maps.town.landing = { x: 1, y: 1 }
    expect(landingOf(p, p.maps.town)).toEqual({ x: 1, y: 1 })
    p.maps.east.landing = null
    expect(landingOf(p, p.maps.east)).toBeNull()
  })
  it('flies to a place visited before', async () => {
    const p = world()
    p.maps.town.landing = { x: 6, y: 4 }
    const g = play(p)
    await g.play([...mons('leafling'), { t: 'warp', map: 'east', x: 6, y: 5, dir: 'down' }])
    g.game.s.party[0].moves = [{ id: 'fly', pp: 15 }]
    await g.press('Escape', 6)
    await g.press('ArrowDown') // Pokédex, then Pokémon
    await g.press('KeyZ', 6)
    await g.press('KeyZ', 6)
    await g.press('KeyZ', 10) // Fly
    await g.press('ArrowLeft', 6)
    await g.press('KeyZ', 10)
    await g.until(() => g.game.s.map === 'town', 600, null)
    await g.run(60)
    expect([g.game.s.x, g.game.s.y]).toEqual([6, 4])
  })
  it('asks for the badge a move needs', () => {
    const p = world()
    p.badges = [{ id: 'sky', name: 'Sky Badge', icon: '' }]
    p.rules.fieldBadges = { fly: 'sky' }
    const g = play(p)
    return g.run(10).then(() => {
      expect(g.game.fieldMove('fly', null, 'Flute')).toMatch('Sky Badge')
      g.game.s.badges.sky = true
      expect(g.game.fieldMove('fly', null, 'Flute')).toBeNull()
    })
  })
})

describe('storage', () => {
  it('moves Pokémon between boxes and the party but never strands the player', async () => {
    const g = play(world())
    await g.play(mons('leafling', 'emberkit', 'leafling', 'emberkit', 'leafling', 'emberkit', 'thornling'))
    expect([g.game.s.party.length, g.game.s.box.length]).toEqual([6, 1])
    const t = await g.script([{ t: 'storage' }])
    await g.press('KeyZ', 4) // the one in the box
    await g.press('KeyZ', 4) // Move
    await g.press('ArrowLeft', 4)
    await g.press('KeyZ', 4) // onto a party member: they swap
    expect(g.game.s.party.map((m) => m.species)).toContain('thornling')
    expect(g.game.s.box).toHaveLength(1)
    await g.press('KeyX', 4)
    expect(t.done).toBe(true)
    g.game.s.party = [g.game.s.party[0]]
    const u = await g.script([{ t: 'storage' }])
    await g.press('ArrowLeft', 4); await g.press('ArrowLeft', 4)
    await g.press('KeyZ', 4); await g.press('ArrowDown'); await g.press('KeyZ', 4) // Put away
    await g.until(() => g.said[g.said.length - 1].startsWith("That's your last"), 60, null)
    expect(g.game.s.party).toHaveLength(1)
    await g.until(() => u.done, 400, 'KeyX')
  })
})

describe('after dark', () => {
  it('brings out other wild Pokémon only when there are some', async () => {
    const p = world()
    p.maps.town.encounters = { rate: 100, list: [{ species: 'leafling', min: 2, max: 2, weight: 1 }] }
    p.maps.town.night = { rate: 100, list: [{ species: 'emberkit', min: 2, max: 2, weight: 1 }] }
    const g = play(p)
    await g.run(5)
    const met = (h: number) => { const real = Date.prototype.getHours; Date.prototype.getHours = () => h; try { return g.game.world.rollEncounter('grass', () => 0)?.species } finally { Date.prototype.getHours = real } }
    expect([met(12), met(23)]).toEqual(['leafling', 'emberkit'])
  })
})
