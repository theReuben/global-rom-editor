import { freshId, type AbilityPart, type CustomAbility, type CustomMove, type Item, type Project, type Species, type Trainer } from '../../engine/project'

export function newTrainer(p: Project, name = 'New trainer', sprite = ''): Trainer {
  const portrait = Object.values(p.trainers).find((t) => t.sprite.includes(`/${sprite}.`))?.sprite ?? (sprite ? `trainers/${sprite}.png` : 'trainers/youngster.png')
  const first = Object.keys(p.species)[0]
  return { id: freshId(p.trainers, name), name, title: 'Trainer', sprite: portrait, party: first ? [{ species: first, level: 5, moves: [], item: '' }] : [], money: 200, before: "Let's battle!", defeat: 'I lost!', after: 'That was a good battle.', skill: 'normal', music: 'chip:trainer' }
}
export function newSpecies(p: Project, name = 'New Pokémon'): Species {
  return { id: freshId(p.species, name), name, num: Math.max(0, ...Object.values(p.species).map((s) => s.num)) + 1, types: ['Normal'], stats: { hp: 50, atk: 50, def: 50, spa: 50, spd: 50, spe: 50 }, abilities: ['', '', ''], catchRate: 120, expYield: 60, growth: 'mediumFast', female: 50, height: 0.5, weight: 5, category: '', dex: '', learnset: [{ level: 1, move: 'tackle' }], evolutions: [], sprites: { front: '', back: '' } }
}
export const newItem = (p: Project, name = 'New item'): Item => ({ id: freshId(p.items, name), name, desc: '', pocket: 'items', price: 200, icon: '', effect: { kind: 'none' } })
export const newMove = (p: Project, name = 'New move'): CustomMove => ({ id: freshId(p.moves, `my ${name}`), name, type: 'Normal', category: 'Physical', power: 60, accuracy: 100, pp: 20, desc: '', basedOn: 'tackle' })
export const newAbility = (p: Project, name = 'New ability'): CustomAbility => ({ id: freshId(p.abilities ?? {}, `custom ${name}`), name, desc: '', basedOn: '', parts: [newPart('power')] })
export const newPart = (d: AbilityPart['do']): AbilityPart => {
  switch (d) {
    case 'power': return { do: d, type: 'Normal', times: 1.5, when: 'always' }
    case 'shield': return { do: d, type: 'Fire', times: 0.5 }
    case 'stat': return { do: d, stat: 'spe', times: 1.5 }
    case 'enter': return { do: d, who: 'foes', stat: 'atk', by: -1 }
    case 'weather': return { do: d, kind: 'raindance' }
    case 'touch': return { do: d, status: 'par', chance: 30 }
    case 'safe': return { do: d, status: 'all' }
    case 'turn': return { do: d, percent: 6 }
    case 'rise': return { do: d, on: 'win', stat: 'atk', by: 1 }
  }
}
