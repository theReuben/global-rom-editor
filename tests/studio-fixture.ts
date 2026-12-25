import { emptyMap, PROJECT_FORMAT, type Project, type Species } from '../src/engine/project'

const species = (id: string, name: string, type: string, evo?: string): Species => ({
  id, name, num: 1, types: [type],
  stats: { hp: 45, atk: 55, def: 50, spa: 60, spd: 55, spe: 50 },
  abilities: [type === 'Grass' ? 'overgrow' : 'blaze', '', ''],
  catchRate: 45, expYield: 64, growth: 'mediumSlow', female: 12.5, height: 0.5, weight: 6, category: 'Test', dex: '',
  learnset: [
    { level: 1, move: 'tackle' }, { level: 1, move: 'growl' }, { level: 8, move: 'vinewhip' },
    { level: 12, move: 'leechseed' }, { level: 25, move: 'takedown' },
  ],
  evolutions: evo ? [{ method: 'level', level: 16, to: evo }] : [],
  sprites: { front: `pokemon/${id}/front.png`, back: `pokemon/${id}/back.png` },
})

/** Smallest project that exercises the whole engine; no art needed. */
export function tinyProject(): Project {
  const map = emptyMap('town', 'Town', 8, 6, 'tiles', 1)
  return {
    format: PROJECT_FORMAT, id: 'tiny', title: 'Tiny', author: '', view: 'classic',
    start: { map: 'town', x: 2, y: 2, dir: 'down', sprite: 'hero', name: 'Alex', money: 500 },
    startItems: [{ item: 'ball', qty: 3 }],
    rules: { mechanics: 9, sharedExp: false, shinyOdds: 0, running: true, blackoutLoss: 50 },
    maps: { town: map }, mapOrder: ['town'],
    tilesets: { tiles: { id: 'tiles', name: 'Tiles', image: 'tiles.png', columns: 4, count: 16, kinds: { 1: 'wall', 2: 'grass', 3: 'ledge-down', 4: 'water' }, terrains: [], stamps: [] } },
    characters: { hero: { id: 'hero', name: 'Hero', image: 'hero.png', frameW: 16, frameH: 32, layout: 'walk9' } },
    species: { leafling: species('leafling', 'Leafling', 'Grass', 'thornling'), thornling: species('thornling', 'Thornling', 'Grass'), emberkit: species('emberkit', 'Emberkit', 'Fire') },
    moves: { petalstorm: { id: 'petalstorm', name: 'Petal Storm', type: 'Fairy', category: 'Special', power: 80, accuracy: 100, pp: 10, desc: '', basedOn: 'razorleaf' } },
    items: {
      ball: { id: 'ball', name: 'Ball', desc: '', pocket: 'balls', price: 200, icon: '', effect: { kind: 'ball', bonus: 1 } },
      potion: { id: 'potion', name: 'Potion', desc: '', pocket: 'items', price: 200, icon: '', effect: { kind: 'heal', hp: 20 } },
    },
    trainers: { rival: { id: 'rival', name: 'Sam', title: 'Rival', sprite: 'hero', party: [{ species: 'emberkit', level: 5, moves: [], item: '' }], money: 100, before: 'Go!', defeat: 'Oh!', after: 'Hm.', skill: 'normal', music: '' } },
    switches: {}, variables: {}, audio: {}, credits: [],
  }
}
