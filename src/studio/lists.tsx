/** Option lists for pickers, built from the open project. */
import { BUILTIN_MUSIC, BUILTIN_SOUNDS } from '../engine/audio'
import { builtinAbilities, builtinHeldItems, builtinMoves } from '../engine/battle/dex'
import { wordsFor } from '../engine/battle/abilities'
import type { Project, Species } from '../engine/project'
import { Pic, type Choice } from './ui'

const memo = <T,>(f: () => T) => { let v: T | undefined; return () => (v ??= f()) }
const abilities = memo(() => builtinAbilities().map((a): Choice => ({ id: a.id, name: a.name, note: a.desc })))
const held = memo(() => builtinHeldItems().map((a): Choice => ({ id: a.id, name: a.name, note: a.desc })))
const moveCache = new Map<number, Choice[]>()

export const abilityChoices = (p: Project): Choice[] => [...Object.values(p.abilities ?? {}).map((a): Choice => ({ id: a.id, name: a.name, note: `Yours · ${wordsFor(a)}` })), ...abilities()]
export const heldChoices = () => held()
export function moveChoices(p: Project): Choice[] {
  const g = p.rules.mechanics
  if (!moveCache.has(g)) moveCache.set(g, builtinMoves(g).map((m) => ({ id: m.id, name: m.name, note: m.type })))
  return [...Object.values(p.moves).map((m): Choice => ({ id: m.id, name: m.name, note: `${m.type} · yours` })), ...moveCache.get(g)!]
}
/** Tells forms of the same Pokémon apart. */
export const fullName = (s: Species) => (s.form ? `${s.name} (${s.form})` : s.name)
export const speciesChoices = (p: Project): Choice[] =>
  Object.values(p.species).sort((a, b) => a.num - b.num || a.name.localeCompare(b.name)).map((s) => ({ id: s.id, name: fullName(s), note: `#${s.num}`, keywords: s.types.join(' '), icon: <Pic path={s.sprites.icon || s.sprites.front} size={28} /> }))
export const itemChoices = (p: Project): Choice[] => Object.values(p.items).map((i) => ({ id: i.id, name: i.name, note: i.price ? `$${i.price}` : undefined, icon: <Pic path={i.icon} size={24} /> }))
export const mapChoices = (p: Project): Choice[] => p.mapOrder.map((id) => ({ id, name: p.maps[id].name, note: p.maps[id].indoor ? 'Indoors' : 'Outdoors' }))
export const trainerChoices = (p: Project): Choice[] => Object.values(p.trainers).map((t) => ({ id: t.id, name: `${t.title} ${t.name}`.trim(), icon: <Pic path={t.sprite} size={28} /> }))
export const characterChoices = (p: Project): Choice[] => Object.values(p.characters).map((c) => ({ id: c.id, name: c.name, note: c.group, icon: <Pic path={c.image} sw={c.frameW} sh={c.frameH} size={30} /> }))
export const musicChoices = (p: Project): Choice[] => [
  ...Object.entries(p.audio).filter(([, a]) => a.kind === 'music').map(([id, a]) => ({ id, name: a.name, note: 'Yours' })),
  ...BUILTIN_MUSIC.map((m) => ({ ...m, note: 'Built in' })),
]
const nice = (s: string) => s[0].toUpperCase() + s.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()
export const soundChoices = (p: Project): Choice[] => [
  ...Object.entries(p.audio).filter(([, a]) => a.kind === 'sound').map(([id, a]) => ({ id, name: a.name, note: 'Yours' })),
  ...BUILTIN_SOUNDS.map((s) => ({ id: `chip:${s}`, name: nice(s), note: 'Built in' })),
]
