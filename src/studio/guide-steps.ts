/** The walkthrough for a first game: what each step asks for, and how to tell that it's done. */
import { cellSlot, cellTile, walkBlocks, type CharacterObject, type Project } from '../engine/project'

export interface GuideFlags { played?: boolean; shared?: boolean; skipped: string[]; shut?: boolean }
export interface GuideStep {
  id: string
  title: string
  text: string
  /** Controls to point at, as CSS selectors. Several can be on screen at different times. */
  at: string[]
  done(p: Project, f: GuideFlags): boolean
}

/** How many tiles of a map were painted with a terrain. */
export function painted(p: Project, terrain: string): number {
  let n = 0
  for (const m of Object.values(p.maps)) {
    if (m.indoor) continue
    const own = m.tilesets.map((id) => new Set(p.tilesets[id]?.terrains.find((t) => t.id === terrain)?.tiles))
    for (const l of [m.layers.ground, m.layers.detail]) for (const v of l) if (v && own[cellSlot(v)]?.has(cellTile(v))) n++
  }
  return n
}
const people = (p: Project) => Object.values(p.maps).flatMap((m) => m.objects.filter((o): o is CharacterObject => o.kind === 'character'))
const has = (o: CharacterObject, t: string) => [...walkBlocks(o.script)].some((b) => b.t === t)
const speaks = (o: CharacterObject) => [...walkBlocks(o.script)].some((b) => b.t === 'say' && !!b.text.trim() && b.text.trim() !== 'Hello!')
/** A tab or button that only needs pointing at while it isn't already chosen. */
const tab = (id: string) => `[data-g="tab-${id}"][aria-selected="false"]`, maps = '[data-g="nav-maps"]:not([aria-current])', build = '[data-g="build"][aria-pressed="false"]', back = '.side .back'

export const GUIDE: GuideStep[] = [
  { id: 'path', title: 'Paint a path', text: 'Choose Path on the right, then drag across the map. The edges join up by themselves.', at: [maps, back, build, tab('terrain'), '[data-g="terrain-path"]'], done: (p) => painted(p, 'path') >= 3 },
  { id: 'house', title: 'Put down a house', text: 'Open Buildings and drag any house onto the grass. It comes with a door and a room inside.', at: [maps, back, build, tab('objects'), '[data-g="stamp-redhouse"]'], done: (p) => Object.values(p.maps).some((m) => m.objects.some((o) => o.kind === 'door' && !!o.to && !!p.maps[o.to.map]?.indoor)) },
  { id: 'person', title: 'Add someone to talk to', text: 'Open People & events and drag a person onto the map. Then change “Hello!” to whatever they should say.', at: [maps, build, tab('people'), '[data-g="person"]'], done: (p) => people(p).some(speaks) },
  { id: 'gift', title: 'Let them give you a Pokémon', text: 'Click the person on the map. Under what they say, press Add a step and choose Give a Pokémon.', at: [maps, '[data-g="tool-select"][aria-pressed="false"]', '.side .addstep'], done: (p) => people(p).some((o) => has(o, 'givePokemon')) },
  { id: 'grass', title: 'Paint some tall grass', text: 'Go back to Terrain, choose Tall grass and paint a patch. Wild Pokémon will live there.', at: [maps, back, build, tab('terrain'), '[data-g="terrain-tallgrass"]'], done: (p) => painted(p, 'tallgrass') >= 4 },
  { id: 'wild', title: 'Choose the wild Pokémon', text: 'Open Map settings and scroll down to Wild Pokémon. Add one or two.', at: [maps, back, '[data-g="mapsettings"][aria-pressed="false"]', '[aria-label^="Add a wild Pokémon"]'], done: (p) => Object.values(p.maps).some((m) => m.encounters.list.length > 0) },
  { id: 'play', title: 'Play it', text: 'Press Play and choose New game. Talk to your person with Z to get your Pokémon, then walk through the tall grass.', at: ['[data-g="play"]'], done: (_, f) => !!f.played },
  { id: 'share', title: 'Share it', text: 'Export turns your game into an app that friends can open on Windows, Mac or Linux.', at: ['[data-g="export"]'], done: (_, f) => !!f.shared },
]
/** The step to do next: the first that's neither done nor skipped. */
export const nextStep = (p: Project, f: GuideFlags) => GUIDE.find((s) => !f.skipped.includes(s.id) && !s.done(p, f)) ?? null
