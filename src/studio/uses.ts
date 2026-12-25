/** Finds where things in a project are used. */
import { allScripts, conditions, walkBlocks, wildLists, type Block, type Project } from '../engine/project'

export type Notes = 'switches' | 'variables' | 'texts'
export interface Use { text: string; map?: string; object?: string; event?: string; tab?: 'pokemon' | 'trainers' | 'items'; entry?: string }

/** Where a switch, number, word, badge or shared event is used. */
export function usesOf(p: Project, kind: Notes | 'badges' | 'events', id: string): Use[] {
  const out: Use[] = []
  const condition = { switches: 'switch', variables: 'var', badges: 'badge', texts: 'text', events: '' }[kind], block = { switches: 'switch', variables: 'var', texts: 'typeText', badges: 'badge', events: 'shared' }[kind]
  const token = kind === 'variables' ? `{var:${id}}` : kind === 'texts' ? `{text:${id}}` : null
  for (const s of allScripts(p)) {
    const hit = [...walkBlocks(s.script)].some((b) => (b.t === block && 'id' in b && b.id === id) || (b.t === 'if' && conditions(b.cond).some((c) => c.kind === condition && c.id === id)) || (!!token && 'text' in b && b.text.includes(token)))
    if (hit) out.push({ text: s.name[0].toUpperCase() + s.name.slice(1), map: s.map, object: s.object, event: s.map ? undefined : Object.values(p.events ?? {}).find((e) => e.script === s.script)?.id })
  }
  if (condition) for (const e of Object.values(p.events ?? {})) if ([e.phone?.when, e.tv?.when].some((x) => conditions(x).some((c) => c.kind === condition && c.id === id))) out.push({ text: `When ${e.name} can be called or watched`, event: e.id })
  if (condition) for (const m of Object.values(p.maps)) for (const o of m.objects) if ([o.showIf, ...(o.kind === 'character' ? (o.looks ?? []).map((l) => l.when) : [])].some((x) => conditions(x).some((c) => c.kind === condition && c.id === id))) out.push({ text: `When ${o.name} appears in ${m.name}`, map: m.id, object: o.id })
  if (kind === 'events' && p.start.intro === id) out.push({ text: 'The opening of the game' })
  return out
}


/** Where a Pokémon, item, trainer or move is used. */
export function entryUses(p: Project, kind: 'species' | 'items' | 'trainers' | 'moves' | 'abilities', id: string): Use[] {
  const out: Use[] = []
  const tests = { species: 'species', items: 'item', trainers: 'beaten', moves: '', abilities: '' }[kind]
  for (const m of Object.values(p.maps)) {
    if (kind === 'species' && wildLists(m).some((l) => l.some((e) => e.species === id))) out.push({ text: `Wild in ${m.name}`, map: m.id })
    for (const o of m.objects) {
      if (kind === 'items' && o.kind === 'character' && o.patch?.item === id) out.push({ text: `Growing in ${m.name}`, map: m.id, object: o.id })
      if (kind === 'items' && o.kind === 'item' && o.item === id) out.push({ text: `Lying in ${m.name}`, map: m.id, object: o.id })
      if (kind === 'trainers' && o.kind === 'character' && o.trainer?.id === id) out.push({ text: `${o.name} in ${m.name}`, map: m.id, object: o.id })
      if (tests && conditions(o.showIf).some((c) => c.kind === tests && c.id === id)) out.push({ text: `When ${o.name} appears in ${m.name}`, map: m.id, object: o.id })
    }
  }
  const inBlock = (b: Block) =>
    (kind === 'species' && (('species' in b && b.species === id) || (b.t === 'wildBattle' && (b.second === id || b.demo?.species === id)) || ('want' in b && b.want === id))) || (kind === 'items' && (('item' in b && b.item === id) || (b.t === 'giveItem' && !!b.any?.includes(id)) || (b.t === 'offer' && b.likes.includes(id)) || (b.t === 'moves' && b.cost === id) || (b.t === 'shop' && b.items.includes(id)))) || (kind === 'trainers' && b.t === 'series' && (b.trainers.includes(id) || !!b.bosses?.some((x) => x.trainer === id))) ||
    (kind === 'trainers' && 'trainer' in b && (b.trainer === id || (b.t === 'trainerBattle' && (b.second === id || b.partner === id)))) || (kind === 'moves' && 'move' in b && b.move === id) || (!!tests && b.t === 'if' && conditions(b.cond).some((c) => c.kind === tests && c.id === id))
  for (const s of allScripts(p)) if ([...walkBlocks(s.script)].some(inBlock)) out.push({ text: s.name[0].toUpperCase() + s.name.slice(1), map: s.map, object: s.object, event: s.map ? undefined : Object.values(p.events ?? {}).find((e) => e.script === s.script)?.id })
  const on = (text: string, tab: Use['tab'], entry: string) => out.push({ text, tab, entry })
  for (const t of Object.values(p.trainers)) if (t.party.some((m) => (kind === 'species' && m.species === id) || (kind === 'items' && m.item === id) || (kind === 'moves' && m.moves.includes(id)) || (kind === 'abilities' && m.ability === id)) || (kind === 'items' && t.items?.includes(id))) on(`${t.title} ${t.name}'s team`.trim(), 'trainers', t.id)
  for (const s of Object.values(p.species)) {
    if (kind === 'species' && (s.evolutions.some((e) => e.to === id) || s.mega?.some((m) => m.to === id) || s.forms?.some((f) => f.to === id))) on(`${s.name} turns into it`, 'pokemon', s.id)
    if (kind === 'abilities' && s.abilities.includes(id)) on(`${s.name} can have it`, 'pokemon', s.id)
    if (kind === 'moves' && s.learnset.some((l) => l.move === id)) on(`${s.name} learns it`, 'pokemon', s.id)
    if (kind === 'items' && (s.evolutions.some((e) => e.item === id || e.needs?.some((n) => 'item' in n && n.item === id)) || s.mega?.some((m) => m.item === id) || s.forms?.some((f) => f.item === id))) on(`${s.name} needs it to change`, 'pokemon', s.id)
  }
  if (kind === 'moves') for (const i of Object.values(p.items)) if (i.effect.kind === 'teach' && i.effect.move === id) on(`${i.name} teaches it`, 'items', i.id)
  if (kind === 'items' && p.startItems.some((i) => i.item === id)) out.push({ text: 'In the bag from the start' })
  return out
}
