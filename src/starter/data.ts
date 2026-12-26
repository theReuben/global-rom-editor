/** The original Pokémon-style creatures, items and people in the starter pack. */
import type { CharacterSprite, Growth, Item, ItemEffect, Species, Stats } from '../engine/project'

const st = (hp: number, atk: number, def: number, spa: number, spd: number, spe: number): Stats => ({ hp, atk, def, spa, spd, spe })
type L = [number, string][]
interface Seed { num: number; name: string; types: string[]; stats: Stats; ab: [string, string, string]; rate: number; exp: number; growth: Growth; female: number | null; size: [number, number]; cat: string; dex: string; learn: L; evo?: [number, string] }

const SEEDS: Seed[] = [
  { num: 1, name: 'Mossling', types: ['Grass'], stats: st(50, 52, 58, 55, 55, 45), ab: ['overgrow', '', 'chlorophyll'], rate: 45, exp: 64, growth: 'mediumSlow', female: 12.5, size: [0.4, 5.2], cat: 'Sprout', dex: 'It naps in sunny clearings. The leaves on its head droop when it is thirsty and perk up when it is happy.', learn: [[1, 'tackle'], [1, 'growl'], [5, 'absorb'], [8, 'leechseed'], [11, 'razorleaf'], [14, 'defensecurl'], [18, 'megadrain'], [23, 'pinmissile'], [28, 'synthesis'], [34, 'energyball'], [40, 'spikyshield']], evo: [16, 'bramblore'] },
  { num: 2, name: 'Bramblore', types: ['Grass'], stats: st(75, 78, 85, 75, 75, 62), ab: ['overgrow', '', 'chlorophyll'], rate: 45, exp: 150, growth: 'mediumSlow', female: 12.5, size: [1.3, 62], cat: 'Bramble', dex: 'Birds nest safely among its thorns. It waters the rose on its head before drinking anything itself.', learn: [[1, 'tackle'], [1, 'growl'], [1, 'absorb'], [1, 'leechseed'], [11, 'razorleaf'], [14, 'defensecurl'], [20, 'megadrain'], [26, 'pinmissile'], [32, 'synthesis'], [38, 'energyball'], [46, 'woodhammer']] },
  { num: 3, name: 'Cindkit', types: ['Fire'], stats: st(44, 56, 42, 62, 48, 63), ab: ['blaze', '', 'flashfire'], rate: 45, exp: 64, growth: 'mediumSlow', female: 12.5, size: [0.5, 6.8], cat: 'Ember Kit', dex: 'The flame on its tail burns higher when it is curious, which is nearly always.', learn: [[1, 'scratch'], [1, 'tailwhip'], [5, 'ember'], [8, 'quickattack'], [12, 'howl'], [15, 'bite'], [19, 'flamewheel'], [24, 'agility'], [29, 'flamethrower'], [35, 'crunch'], [41, 'flareblitz']], evo: [16, 'pyrelynx'] },
  { num: 4, name: 'Pyrelynx', types: ['Fire'], stats: st(66, 80, 62, 86, 66, 90), ab: ['blaze', '', 'flashfire'], rate: 45, exp: 150, growth: 'mediumSlow', female: 12.5, size: [1.2, 38], cat: 'Wildfire', dex: 'It races ahead of brush fires, driving smaller creatures to safety with its roar.', learn: [[1, 'scratch'], [1, 'tailwhip'], [1, 'ember'], [1, 'quickattack'], [12, 'howl'], [15, 'bite'], [21, 'flamewheel'], [27, 'agility'], [33, 'flamethrower'], [40, 'crunch'], [48, 'flareblitz']] },
  { num: 5, name: 'Dripple', types: ['Water'], stats: st(54, 50, 52, 58, 56, 45), ab: ['torrent', '', 'waterabsorb'], rate: 45, exp: 64, growth: 'mediumSlow', female: 12.5, size: [0.5, 7.1], cat: 'Droplet', dex: 'It breathes through its frilly gills. Leave a bucket out in the rain and one may move in.', learn: [[1, 'pound'], [1, 'growl'], [5, 'watergun'], [8, 'mudslap'], [12, 'bubble'], [15, 'bite'], [19, 'waterpulse'], [24, 'raindance'], [29, 'aquatail'], [35, 'slam'], [41, 'surf']], evo: [16, 'torrenewt'] },
  { num: 6, name: 'Torrenewt', types: ['Water'], stats: st(80, 75, 74, 82, 78, 61), ab: ['torrent', '', 'waterabsorb'], rate: 45, exp: 150, growth: 'mediumSlow', female: 12.5, size: [1.4, 55], cat: 'Rapids', dex: 'It stands in river rapids for hours to train its legs, and offers rides across to travellers.', learn: [[1, 'pound'], [1, 'growl'], [1, 'watergun'], [1, 'mudslap'], [12, 'bubble'], [15, 'bite'], [21, 'waterpulse'], [27, 'raindance'], [33, 'aquatail'], [40, 'slam'], [48, 'surf']] },
  { num: 7, name: 'Pipwing', types: ['Normal', 'Flying'], stats: st(42, 48, 40, 35, 36, 60), ab: ['keeneye', 'tangledfeet', 'bigpecks'], rate: 255, exp: 50, growth: 'mediumSlow', female: 50, size: [0.3, 2], cat: 'Finch', dex: 'It is startled by its own chirp, then chirps in surprise. This can go on all morning.', learn: [[1, 'peck'], [3, 'growl'], [6, 'quickattack'], [10, 'gust'], [14, 'featherdance'], [18, 'wingattack'], [24, 'roost'], [30, 'aerialace']] },
  { num: 8, name: 'Nibbit', types: ['Normal'], stats: st(46, 50, 42, 30, 42, 58), ab: ['runaway', 'pickup', 'cheekpouch'], rate: 235, exp: 48, growth: 'mediumFast', female: 50, size: [0.4, 3.4], cat: 'Big Ear', dex: 'Its ears are so sharp that it can hear a biscuit tin being opened two villages away.', learn: [[1, 'tackle'], [2, 'tailwhip'], [5, 'sandattack'], [9, 'quickattack'], [13, 'bite'], [17, 'dig'], [22, 'hyperfang'], [28, 'babydolleyes']] },
  { num: 9, name: 'Voltuft', types: ['Electric'], stats: st(60, 40, 52, 68, 60, 50), ab: ['static', '', 'lightningrod'], rate: 120, exp: 72, growth: 'mediumFast', female: 50, size: [0.6, 8.5], cat: 'Static Wool', dex: 'Its fleece crackles before a storm. Knitting with the wool is possible, but not advised.', learn: [[1, 'tackle'], [3, 'growl'], [6, 'thundershock'], [10, 'thunderwave'], [14, 'cottonspore'], [18, 'shockwave'], [24, 'charge'], [30, 'discharge']] },
]

export const species: Record<string, Species> = Object.fromEntries(SEEDS.map((s) => {
  const id = s.name.toLowerCase(), d = `pokemon/${id}/`
  return [id, {
    id, name: s.name, num: s.num, types: s.types, stats: s.stats, abilities: s.ab, catchRate: s.rate, expYield: s.exp, growth: s.growth, female: s.female,
    height: s.size[0], weight: s.size[1], category: s.cat, dex: s.dex, learnset: s.learn.map(([level, move]) => ({ level, move })),
    evolutions: s.evo ? [{ method: 'level' as const, level: s.evo[0], to: s.evo[1] }] : [],
    sprites: { front: `${d}front.png`, back: `${d}back.png`, shinyFront: `${d}shiny-front.png`, shinyBack: `${d}shiny-back.png`, icon: `${d}icon.png` },
  }]
}))

const item = (id: string, name: string, price: number, desc: string, effect: ItemEffect, pocket: Item['pocket'] = effect.kind === 'ball' ? 'balls' : 'items'): [string, Item] => [id, { id, name, desc, pocket, price, icon: `items/${id}.png`, effect }]
export const items: Record<string, Item> = Object.fromEntries([
  item('catchball', 'Catch Ball', 200, 'Thrown at a wild Pokémon to catch it.', { kind: 'ball', bonus: 1 }),
  item('potion', 'Potion', 200, 'Restores 20 HP to one Pokémon.', { kind: 'heal', hp: 20 }),
  item('antidote', 'Antidote', 150, 'Cures one Pokémon of poison.', { kind: 'cure', status: 'psn' }),
  item('paralyzeheal', 'Paralyze Heal', 200, 'Cures one Pokémon of paralysis.', { kind: 'cure', status: 'par' }),
  item('greatcatch', 'Great Catch', 600, 'Works better than a Catch Ball.', { kind: 'ball', bonus: 1.5 }),
  item('superpotion', 'Super Potion', 700, 'Restores 60 HP to one Pokémon.', { kind: 'heal', hp: 60 }),
  item('awakening', 'Awakening', 200, 'Wakes up a sleeping Pokémon.', { kind: 'cure', status: 'slp' }),
  item('ultracatch', 'Ultra Catch', 1200, 'Works far better than a Catch Ball.', { kind: 'ball', bonus: 2 }),
  item('hyperpotion', 'Hyper Potion', 1500, 'Restores 120 HP to one Pokémon.', { kind: 'heal', hp: 120 }),
  item('fullheal', 'Full Heal', 600, 'Cures any status problem.', { kind: 'cure', status: 'all' }),
  item('revive', 'Revive', 2000, 'Revives a fainted Pokémon with half its HP.', { kind: 'revive', percent: 50 }),
  item('stone', 'Moss Stone', 3000, 'A stone that makes certain Pokémon evolve.', { kind: 'evolve' }),
  item('berry', 'Blue Berry', 80, 'Held by a Pokémon, it restores HP in a pinch.', { kind: 'held', as: 'oranberry' }),
  item('leftovers', 'Apple Core', 4000, 'Held by a Pokémon, it restores a little HP each turn.', { kind: 'held', as: 'leftovers' }),
  item('repelspray', 'Keep-Away Spray', 400, 'Keeps weaker wild Pokémon away for 100 steps.', { kind: 'repel', steps: 100 }),
  item('caverope', 'Cave Rope', 550, 'Takes you straight back out of a cave.', { kind: 'escape' }),
  item('candy', 'Star Candy', 0, 'Raises the level of one Pokémon by one.', { kind: 'level' }),
  item('rod', 'Old Rod', 0, 'Use it facing water to fish for Pokémon.', { kind: 'rod', rod: 1 }, 'key'),
  item('raft', 'Raft', 0, 'Lets you travel over water.', { kind: 'tool', move: 'surf' }, 'key'),
  item('hatchet', 'Hatchet', 0, 'Cuts down small trees that are in the way.', { kind: 'tool', move: 'cut' }, 'key'),
  item('letter', 'Letter', 0, "Mum's letter for the professor.", { kind: 'none' }, 'key'),
  item('key', 'Old Key', 0, 'It must open something somewhere.', { kind: 'none' }, 'key'),
])

export const characters: Record<string, CharacterSprite> = Object.fromEntries([
  ...([['hero', 'Hero'], ['heroine', 'Heroine'], ['mom', 'Mum'], ['professor', 'Professor'], ['boy', 'Boy'], ['girl', 'Girl'], ['youngster', 'Youngster'], ['nurse', 'Nurse'], ['clerk', 'Shop clerk'], ['elder', 'Old man'], ['hiker', 'Hiker'], ['rival', 'Rival']] as const)
    .map(([id, name]) => [id, { id, name, image: `characters/${id}.png`, frameW: 16, frameH: 32, layout: 'walk9' as const }]),
  ...([['sapling', 'Small tree'], ['crackedrock', 'Cracked rock'], ['boulder', 'Boulder']] as const).map(([id, name]): [string, CharacterSprite] => [id, { id, name, image: `characters/${id}.png`, frameW: 16, frameH: 16, layout: 'still', group: 'Obstacles' }]),
])
