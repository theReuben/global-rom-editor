/** New projects: a playable little game, or a clean slate with the same art. */
import { addBuilding, brush, connect, rectCells, slotFor, stampById } from '../engine/build'
import { cell, emptyMap, PROJECT_FORMAT, type Assets, type Block, type GameMap, type MapObject, type Project, type Tileset } from '../engine/project'
import { terrainTile } from '../engine/terrain'
import { characters, items, species } from './data'
import tilesets from './tilesets.json'

const OUT = 'outdoors'
const id = () => Math.random().toString(36).slice(2, 10)

function base(title: string): Project {
  return {
    format: PROJECT_FORMAT, id: id(), title, author: '', view: 'classic',
    start: { map: '', x: 0, y: 0, dir: 'down', sprite: 'hero', name: 'Robin', money: 3000 },
    startItems: [], rules: { mechanics: 9, sharedExp: false, shinyOdds: 4096, running: true, blackoutLoss: 10 },
    maps: {}, mapOrder: [], tilesets: structuredClone(tilesets) as unknown as Record<string, Tileset>, characters: structuredClone(characters),
    species: structuredClone(species), moves: {}, items: structuredClone(items), trainers: {}, switches: {}, variables: {}, audio: {},
    credits: [{ what: 'Starter art, music and tiles', who: 'Global ROM Editor starter pack' }, { what: 'Battle mechanics', who: 'Pokémon Showdown (MIT)' }],
  }
}

/** A grassy map edged with trees, ready to paint on. */
export function outdoorMap(p: Project, mapId: string, name: string, w: number, h: number, trees = true): GameMap {
  const m = emptyMap(mapId, name, w, h, OUT)
  brush(p, m, OUT, 'grass', rectCells(0, 0, w, h))
  const forest = p.tilesets[OUT].terrains.find((t) => t.id === 'forest')!
  m.border = cell(0, terrainTile(forest, 255))
  if (trees) brush(p, m, OUT, 'forest', rectCells(0, 0, w, h).filter(([x, y]) => x < 2 || y < 2 || x >= w - 2 || y >= h - 2))
  m.music = 'chip:town'
  return m
}

export function blankProject(title: string): Project {
  const p = base(title)
  const m = outdoorMap(p, 'firsttown', 'First Town', 20, 16)
  p.maps[m.id] = m
  p.mapOrder = [m.id]
  Object.assign(p.start, { map: m.id, x: 10, y: 8 })
  return p
}

const say = (text: string, name?: string): Block => ({ t: 'say', text, ...(name ? { name } : {}) })

export function starterProject(title: string): Project {
  const p = base(title)
  p.startItems = [{ item: 'potion', qty: 1 }]
  p.switches = { gotstarter: 'Has a first Pokémon', mumgift: "Got Mum's present" }

  /* The village */
  const town = outdoorMap(p, 'fernwick', 'Fernwick Village', 26, 22)
  p.maps.fernwick = town
  p.mapOrder.push('fernwick')
  const T = (t: string, x: number, y: number, w: number, h: number, m = town) => brush(p, m, OUT, t, rectCells(x, y, w, h))
  const S = (s: string, x: number, y: number, m = town) => stampById(p, m, OUT, s, x, y)
  const obj = (m: GameMap, ...o: MapObject[]) => m.objects.push(...o)
  // Open the north edge towards the route.
  T('grass', 11, 0, 4, 3)
  for (const [x, y] of rectCells(11, 0, 4, 3)) town.layers.detail[y * town.w + x] = 0
  T('path', 12, 0, 2, 12); T('path', 4, 10, 18, 2); T('path', 5, 9, 2, 2); T('path', 19, 9, 2, 2); T('path', 6, 11, 2, 7); T('path', 6, 17, 13, 2)
  const slot = slotFor(town, OUT)
  const put = (sid: string, x: number, y: number, inside: string, name: string) => addBuilding(p, town, slot, p.tilesets[OUT].stamps.find((s) => s.id === sid)!, x, y, inside, name)!
  const home = put('redhouse', 3, 5, 'house', 'Your house')
  const center = put('center', 17, 4, 'center', 'Healing Centre')
  const lab = put('lab', 14, 12, 'lab', 'Laboratory')
  const shop = put('shop', 3, 13, 'shop', 'Village Shop')
  T('path', 17, 17, 1, 1); T('path', 4, 17, 3, 1)
  T('water', 9, 13, 4, 3)
  T('fence', 3, 4, 5, 1); T('redflower', 9, 6, 2, 2); T('blueflower', 15, 7, 1, 2); T('redflower', 22, 13, 1, 4)
  S('mailbox', 8, 8); S('sign', 10, 9); S('lamp', 11, 7); S('bush', 2, 9); S('bush', 23, 9); S('lamp', 14, 8)
  obj(town,
    { kind: 'sign', id: 'sign1', name: 'Village sign', x: 10, y: 9, script: [say('FERNWICK VILLAGE\nWhere every path begins.')] },
    { kind: 'sign', id: 'sign2', name: 'Mailbox', x: 8, y: 8, script: [say("{player}'s house. There's nothing in the mailbox.")] },
    { kind: 'character', id: 'girl', name: 'Girl', x: 9, y: 11, sprite: 'girl', dir: 'down', movement: 'wander', script: [say('Wild Pokémon live in the tall grass. You can hold Shift to run past them!', 'Girl')], trainer: null },
    { kind: 'character', id: 'elder', name: 'Old man', x: 13, y: 16, sprite: 'elder', dir: 'left', movement: 'still', script: [
      { t: 'if', cond: { kind: 'switch', id: 'gotstarter', value: true }, then: [say('That Pokémon of yours looks at you just like mine used to look at me.', 'Old man')], else: [say("The professor's laboratory is the big building right here. Go in, go in!", 'Old man')] }], trainer: null },
    { kind: 'trigger', id: 'trigger1', name: 'Too early to leave', x: 11, y: 2, w: 4, h: 1, once: false, showIf: { kind: 'party', id: '', value: false }, script: [
      say("It isn't safe to go into the tall grass without a Pokémon. The professor at the laboratory might be able to help."), { t: 'move', who: 'player', steps: ['down'] }] },
  )

  const house = p.maps[home.to!.map]
  stampById(p, house, 'indoors', 'bed', 0, 4)
  obj(house, { kind: 'character', id: 'mum', name: 'Mum', x: 6, y: 3, sprite: 'mom', dir: 'left', movement: 'look', trainer: null, script: [
    { t: 'if', cond: { kind: 'switch', id: 'gotstarter', value: true },
      then: [
        { t: 'if', cond: { kind: 'switch', id: 'mumgift', value: true }, then: [], else: [say('Your very own Pokémon! Oh, {player}, you must take these with you.', 'Mum'), { t: 'giveItem', item: 'potion', qty: 3 }, { t: 'switch', id: 'mumgift', on: true }] },
        say('Sit down for a minute, both of you.', 'Mum'), { t: 'heal' }, say('There, good as new. Be home for supper!', 'Mum')],
      else: [say("Good morning, {player}! The professor was asking for you. The laboratory is just south-east of here.", 'Mum')] }] })

  const labMap = p.maps[lab.to!.map]
  const choice = (sp: string, line: string): Block[] => [{ t: 'ask', text: line, yes: [
    { t: 'givePokemon', species: sp, level: 5 }, { t: 'switch', id: 'gotstarter', on: true }, { t: 'sound', id: 'chip:item' }, say('A wonderful choice! Take these as well.', 'Prof. Alder'),
    { t: 'giveItem', item: 'catchball', qty: 5 }, say('Weaken wild Pokémon first, then throw one. Willow Path, north of the village, is the place to start!', 'Prof. Alder')], no: [say('Take your time.', 'Prof. Alder')] }]
  obj(labMap,
    { kind: 'character', id: 'professor', name: 'Prof. Alder', x: 6, y: 2, sprite: 'professor', dir: 'down', movement: 'still', trainer: null, script: [
      { t: 'if', cond: { kind: 'switch', id: 'gotstarter', value: true }, then: [say('How are the two of you getting on? The best way to learn is to explore.', 'Prof. Alder')],
        else: [say("There you are, {player}! I've three young Pokémon on the desk, and each needs a friend. Walk up to the desk and look at them.", 'Prof. Alder')] }] },
    ...(['mossling', 'cindkit', 'dripple'] as const).map((sp, i): MapObject => ({ kind: 'sign', id: `starter${i + 1}`, name: `Choose ${species[sp].name}`, x: 5 + i, y: 4, showIf: { kind: 'switch', id: 'gotstarter', value: false },
      script: choice(sp, `${species[sp].name}, the ${species[sp].category} Pokémon. It's a ${species[sp].types[0]} type. Will you choose ${species[sp].name}?`) })),
  )

  /* The route */
  const route = outdoorMap(p, 'willowpath', 'Willow Path', 22, 30)
  p.maps.willowpath = route
  p.mapOrder.push('willowpath')
  Object.assign(route, { music: 'chip:route', encounters: { rate: 12, list: [
    { species: 'nibbit', min: 2, max: 4, weight: 45 }, { species: 'pipwing', min: 2, max: 4, weight: 45 }, { species: 'voltuft', min: 3, max: 5, weight: 10 }] } })
  const R = (t: string, x: number, y: number, w: number, h: number) => T(t, x, y, w, h, route)
  for (const [x, y] of rectCells(9, 27, 4, 3)) route.layers.detail[y * route.w + x] = 0
  R('grass', 9, 27, 4, 3)
  R('path', 10, 21, 2, 9); R('path', 5, 20, 7, 2); R('path', 5, 11, 2, 10); R('path', 5, 10, 12, 2); R('path', 15, 5, 2, 6)
  R('tallgrass', 13, 20, 6, 5); R('tallgrass', 8, 13, 6, 5); R('tallgrass', 3, 5, 6, 4)
  R('forest', 14, 26, 6, 2); R('forest', 2, 23, 6, 4); R('forest', 15, 13, 5, 4)
  R('ledge', 7, 19, 13, 1); R('water', 10, 4, 4, 4); R('redflower', 3, 13, 2, 3); R('blueflower', 17, 8, 2, 2)
  S('sign', 9, 26, route); S('rock', 8, 12, route); S('tree', 17, 2, route); S('bush', 14, 8, route)
  p.trainers.wes = { id: 'wes', name: 'Wes', title: 'Youngster', sprite: 'trainers/youngster.png', money: 240, skill: 'normal', music: 'chip:trainer',
    party: [{ species: 'nibbit', level: 4, moves: [], item: '' }, { species: 'pipwing', level: 5, moves: [], item: '' }],
    before: 'Hey! Our eyes met! You know what that means!', defeat: 'My training plan needs work…', after: 'Try letting different Pokémon go first. It makes a big difference!' }
  p.trainers.rowan = { id: 'rowan', name: 'Rowan', title: 'Rival', sprite: 'trainers/rival.png', money: 600, skill: 'smart', music: 'chip:trainer',
    party: [{ species: 'pipwing', level: 6, moves: [], item: '' }, { species: 'voltuft', level: 7, moves: [], item: 'berry' }],
    before: "So you finally got a Pokémon! Let's see what the two of you can do.", defeat: 'Ha! Not bad at all.', after: "Next time I won't go easy on you!" }
  obj(route,
    { kind: 'sign', id: 'sign1', name: 'Route sign', x: 9, y: 26, script: [say('WILLOW PATH\nSouth: Fernwick Village')] },
    { kind: 'character', id: 'wes', name: 'Youngster Wes', x: 8, y: 20, sprite: 'youngster', dir: 'right', movement: 'still', script: [], trainer: { id: 'wes', sight: 4 } },
    { kind: 'character', id: 'rowan', name: 'Rowan', x: 15, y: 6, sprite: 'rival', dir: 'down', movement: 'still', trainer: { id: 'rowan', sight: 3 },
      script: [say("Here, you've earned these. The road past the trees isn't finished yet. I hear someone in the editor is working on it!", 'Rowan'), { t: 'giveItem', item: 'greatcatch', qty: 3 }] },
    { kind: 'character', id: 'hiker', name: 'Hiker', x: 7, y: 14, sprite: 'hiker', dir: 'left', movement: 'look', script: [say('You can hop down ledges, but not back up. Handy for getting home!', 'Hiker')], trainer: null },
    { kind: 'item', id: 'item1', name: 'Potion', x: 18, y: 20, item: 'potion', qty: 1 },
    { kind: 'item', id: 'item2', name: 'Catch Balls', x: 3, y: 9, item: 'catchball', qty: 3 },
    { kind: 'item', id: 'item3', name: 'Hidden Revive', x: 18, y: 6, item: 'revive', qty: 1, hidden: true },
  )
  connect(p, 'fernwick', 'north', 'willowpath', 2)
  void center; void shop
  Object.assign(p.start, { map: house.id, x: 1, y: 6, dir: 'down' })
  return p
}

const urls = import.meta.glob('./assets/**/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>

/** The pictures a new project starts with. */
export async function starterAssets(): Promise<Assets> {
  const out: Assets = new Map()
  await Promise.all(Object.entries(urls).map(async ([k, url]) => out.set(k.replace('./assets/', ''), new Uint8Array(await (await fetch(url)).arrayBuffer()))))
  return out
}
export const starterAssetPaths = Object.keys(urls).map((k) => k.replace('./assets/', ''))
