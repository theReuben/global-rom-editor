/**
 * Reads a Gen 3 ROM the person already has (Ruby to Emerald, FireRed and
 * LeafGreen, and hacks of them) into an asset pack. The tables are found by
 * the ROM editor's own adapters; anything they can't confirm is left out and
 * noted, never guessed.
 */
import { layGround } from './ground'
import { Dex } from '@pkmn/sim'
import { buildAdapter } from '../core/games'
import type { EvolutionEntry, GameAdapter, RenderedImage } from '../core/games/schema'
import { discoverMaps } from '../core/gba/mapscan'
import { findOverworldSprites } from '../core/gba/overworld-sprites'
import { GEN3_EVO_CONDITIONS } from '../core/games/gen3-evo-conditions'
import { Rom } from '../core/rom'
import { readPalette, decodeTile4bpp } from '../core/tiles'
import { type Block, cell, emptyMap, joins, joinUp, wildLists, walkBlocks, type CharacterSprite, type CustomMove, type Dir, type Edge, type Encounter, type Evolution, type EvolutionNeed as EvoNeed, type GameMap, type Growth, type Item, type ItemEffect, type MapObject, type Species, type Trainer } from '../engine/project'
import { romCries } from './cries'
import { once } from './gifts'
import { hashOf, type Pack, type PackFiles } from './pack'
import { writePng } from './png'
import { findDecor } from './rom-decor'
import { readRomArt } from './rom-screens'
import { NUMBERS, ownLady } from './extras'
import { layFrontier, KINDS, type Head, type Kind } from './frontier'
import { findCalls, readRomFrontier } from './rom-frontier'
import { dexPages, itemEffects, itemIcons, monIcons, newGameFlags, ptr, s16, tilesToPic, trainerPics, expansionExtras, u16, u32, unpack, type Pic } from './rom-bytes'
import { RomScripts, type Told } from './rom-scripts'
import { Cpp } from './cpp'
import { addCall, formsOf, skyOf, storyteller, waysUp, type Given, type MapTools, type Raw as StoryRaw, type StoryPack } from './maps'
import { findBases, findLayouts, findBerries, findMenus, findPartner, findPlanted, findRests, findFerry, findLists, findStarters, findTrades, findTrees, findTutors, RomLines, weather } from './rom-story'
import { unstick } from './story'
import { mapSong, romMusic } from './music'
import { NATURES } from '../engine/battle/formulas'
import { CLEARING, GATE_MAPS, OLDER, PUZZLES, TRIPS } from './rom-puzzles'
import { FAMILIES, ROM_ITEMS, type FamilyName } from './rom-tables'
import { romMoves } from './tile-anims'
import { BACK, exitOf, furniturePic, opens, standing, TileSheets, type Half, type Pair } from './tiles'

const toID = (s: string) => s.toLowerCase().replace(/♀/g, 'f').replace(/♂/g, 'm').normalize('NFD').replace(/[^a-z0-9]/g, '')
/** SHOUTED names, as people write them. */
export const calm = (s: string) => (/[a-z]/.test(s.replace(/é/g, '')) ? s : s.replace(/É/g, 'é').toLowerCase().replace(/(^|[\s.\-(])([a-zé])/g, (_, a, c) => a + c.toUpperCase()).replace(/\b(Of|The|And)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase()).replace(/\b(Tm|Hm)(\d)/g, (_, a, n) => a.toUpperCase() + n).replace(/\b(Hp|Pp|Pc|S\.s\.|Ss|Vs)\b/g, (w) => w.toUpperCase()).replace(/\bPok[eé]mon\b/gi, 'Pokémon').replace(/^Pkmn\b/, 'Pokémon'))
const GROWTH: Growth[] = ['mediumFast', 'erratic', 'fluctuating', 'mediumSlow', 'fast', 'slow'] as Growth[]
/** Spelled differently in these games than they are now. */
const RESPELT: Record<string, string> = { faintattack: 'feintattack', hijumpkick: 'highjumpkick', smellingsalt: 'smellingsalts', vicegrip: 'visegrip' }
const SPECIAL = new Set(['Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'])

/** By the games' own numbers, which all of them share. */
const WEATHER = ['', '', '', 'RAIN', 'SNOW', 'RAIN_THUNDERSTORM', 'FOG', 'VOLCANIC_ASH', 'SANDSTORM', 'FOG', 'UNDERWATER', 'SHADE', 'DROUGHT', 'DOWNPOUR', 'UNDERWATER_BUBBLES']

export const isRom = (b: Uint8Array) => b.length >= 0x100000 && b[0xb2] === 0x96
const pause = () => new Promise<void>((r) => setTimeout(r))

export async function importRom(bytes: Uint8Array, fileName: string, progress: (text: string, done: number) => void = () => {}): Promise<{ pack: Pack; files: PackFiles }> {
  const say = async (t: string, d: number) => { progress(t, d); await pause() }
  if (!isRom(bytes)) throw new Error("This isn't a Game Boy Advance ROM. Choose a .gba file.")
  await say('Looking through the ROM', 0.02)
  const { adapter: g, reason } = buildAdapter(new Rom(fileName, bytes))
  if (!g || g.generation !== 3) throw new Error(reason ?? "This ROM can't be read. It may be from a game the studio doesn't support.")

  const code = String.fromCharCode(...bytes.subarray(0xac, 0xb0)).replace(/[^A-Z0-9]/g, ''), wide = / — pokeemerald-expansion$/.test(g.gameName)
  const familyName: FamilyName | null = wide ? 'expansion' : /^BPE/.test(code) ? 'emerald' : /^BP[RG]/.test(code) ? 'firered' : /^AX/.test(code) ? 'ruby' : null
  const family = familyName && FAMILIES[familyName]
  const title = fileName.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '').replace(/[_]+/g, ' ').trim() || 'My ROM'
  const P = `rom-${toID(title).slice(0, 24) || code.toLowerCase()}`
  const files: PackFiles = new Map(), notes = new Map<string, Set<string>>()
  const note = (k: string, what: string) => { if (!notes.has(k)) notes.set(k, new Set()); notes.get(k)!.add(what) }
  const draw = (path: string, pic: Pic, colours: number[][]) => { files.set(path, writePng(pic.w, pic.h, pic.px, colours)); return path }
  /** A coloured picture with few colours, as these all are. */
  const paint = (path: string, img: RenderedImage | null): string => {
    if (!img) return ''
    const colours: number[][] = [[0, 0, 0]], seen = new Map<number, number>(), px = new Uint8Array(img.width * img.height), d = img.pixels
    for (let i = 0; i < px.length; i++) {
      if (!d[i * 4 + 3]) continue
      const k = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2]
      if (!seen.has(k)) { if (colours.length > 255) return ''; seen.set(k, colours.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]) - 1) }
      px[i] = seen.get(k)!
    }
    return seen.size ? draw(path, { w: img.width, h: img.height, px }, colours) : ''
  }

  /* ------------------------------------------------------------ moves */
  await say('Reading moves', 0.3)
  const gen3 = Dex.forGen(3), moves: Record<string, CustomMove> = {}, moveIds = new Map<number, string>(), byNum = new Map(gen3.moves.all().filter((m) => m.exists && m.num > 0 && !/^hiddenpower./.test(m.id)).map((m) => [m.num, m]))
  const typeName = (n: number) => { const t = Dex.types.get(g.typeOptions.find((o) => o.value === n)?.label ?? ''); return t.exists ? t.name : 'Normal' }
  for (const m of g.moves) {
    const f = g.readMove(m.id) as Record<string, number>, name = calm(m.name), id = RESPELT[toID(name)] ?? toID(name), known = Dex.moves.get(id), was = byNum.get(m.id)
    if (!id || /^\?+$|^-+$/.test(m.name.trim())) continue
    // In the original games each number is one move, so a different power means someone changed it.
    const same = known.exists && (wide || (was?.id === known.id && was.basePower <= 1 === f.power <= 1 && (was.basePower <= 1 || was.basePower === f.power) && was.pp === f.pp && was.type === typeName(f.type)) || (was?.id === known.id && was.type === '???') || ['struggle', 'hiddenpower', 'spitup'].includes(known.id))
    if (same) { moveIds.set(m.id, known.id); continue }
    const base = was ?? (known.exists ? known : Dex.moves.get('tackle')), type = typeName(f.type), own = `${P}-${id}`
    moves[own] = { id: own, name, type, category: f.power ? (wide ? (['Physical', 'Special', 'Status'] as const)[f.category] ?? 'Physical' : SPECIAL.has(type) ? 'Special' : 'Physical') : 'Status', power: f.power, accuracy: f.accuracy, pp: Math.max(1, f.pp), desc: '', basedOn: base.id }
    moveIds.set(m.id, own)
  }

  /* ------------------------------------------------------------ items */
  await say('Reading items', 0.34)
  const items: Record<string, Item> = {}, itemIds = new Map<number, string>(), effects = wide ? null : itemEffects(bytes)
  const mod = g.itemModule, pictures = mod && !wide ? itemIcons(bytes, Math.min(300, mod.entries.length)) : null
  const machines = new Map<string, string>(), known18 = g.tables
  // The expansion lists which item teaches which move: two numbers each, items in order.
  if (known18?.items && mod) {
    const first = mod.entries.find((e) => e.id && /^TM0?1$/i.test(e.name))?.id
    for (let o = 0; first && o + 200 <= bytes.length; o += 4) {
      if (u16(bytes, o) !== first || u16(bytes, o + 4) !== first + 1) continue
      let n = 0
      while (u16(bytes, o + n * 4) === first + n && moveIds.has(u16(bytes, o + n * 4 + 2))) n++
      if (n < 20) continue
      for (let i = 0; i < n; i++) { const name = mod.entries[first + i]?.name.replace(/\s/g, '').toUpperCase(); if (name) machines.set(name, moveIds.get(u16(bytes, o + i * 4 + 2))!) }
      // The HMs carry on from there, under numbers of their own.
      for (let i = n; ; i++) { const item = u16(bytes, o + i * 4), name = mod.entries[item]?.name.replace(/\s/g, '').toUpperCase(), move = moveIds.get(u16(bytes, o + i * 4 + 2)); if (!name || !move || !/^HM\d+$/.test(name)) break; machines.set(name, move) }
      break
    }
  }
  for (const l of g.speciesFields.find((f) => f.key === 'tmhm')?.flagLabels ?? []) { const m = /^([TH]M\d+) (.+)$/.exec(l), at = m && g.moves.find((x) => x.name === m[2]); if (m && at && moveIds.has(at.id)) machines.set(m[1], moveIds.get(at.id)!) }
  const tutors = wide ? null : findTutors(bytes, (n) => moveIds.has(n))
  const BALLS: Record<string, number> = { pokeball: 1, greatball: 1.5, ultraball: 2, masterball: 255 }
  /** What an item does, from the flags the game itself keeps (item_effects.h). */
  const medicine = (e: Uint8Array | null | undefined): ItemEffect | null => {
    if (!e) return null
    const [zero, one, two, cure, act, five, n] = wide ? [0, 0, 0, ...e.subarray(3)] : e
    if (cure & 0x40) return { kind: 'level' }
    if (act & 0x80) return { kind: 'evolve' }
    if (act & 0x20) return { kind: 'ppUp', times: 1 }
    if (five & 0x10) return { kind: 'ppUp', times: 3 }
    if (act & 0x40) return { kind: 'revive', percent: n === 255 ? 100 : 50 }
    if (act & 8) return { kind: 'pp', amount: (n & 0x7f) === 0x7f ? 99 : n, all: !(act & 0x10) }
    if (act & 4) return { kind: 'heal', hp: n === 255 ? 9999 : n, ...((cure & 0x3e) === 0x3e ? { cure: true } : {}) }
    const x = wide ? ([null, 'atk', 'def', 'spe', 'spa', 'spd', 'accuracy'] as const)[e[1]] : null
    if (x) return { kind: 'boost', stat: x, stages: 2 }
    const stat = wide && n !== 10 ? null : act & 1 ? 'hp' : act & 2 ? 'atk' : five & 1 ? 'def' : five & 2 ? 'spe' : five & 4 ? 'spd' : five & 8 ? 'spa' : null
    if (stat) return { kind: 'train', stat }
    const up = zero & 15 ? 'atk' : one & 0xf0 ? 'def' : one & 15 ? 'spe' : two & 15 ? 'spa' : two & 0xf0 ? 'accuracy' : null
    if (up) return { kind: 'boost', stat: up, stages: 1 }
    if (zero & 0x30) return { kind: 'boost', stat: 'crit', stages: 1 }
    return cure & 0x3e ? { kind: 'cure', status: ({ 2: 'par', 4: 'frz', 8: 'brn', 16: 'psn', 32: 'slp' } as const)[(cure & 0x3e) as 2] ?? 'all' } : null
  }
  /** In the expansion each item points at its own effect. */
  const effectOf = (id: number) => { const at = known18?.items ? ptr(bytes, known18.items.base + id * known18.items.stride + 16) : null; return at === null ? null : bytes.subarray(at, at + 12) }
  /** The expansion keeps how much these heal beside the item. */
  const HEALS = new Set(['potion', 'superpotion', 'hyperpotion', 'maxpotion', 'fullrestore', 'freshwater', 'sodapop', 'lemonade', 'moomoomilk', 'energypowder', 'energyroot'])
  if (mod) for (const e of mod.entries) {
    const real = wide ? e.name : (ROM_ITEMS[e.id] ?? '-'), name = calm(e.name), blank = !e.name || /\?{2,}|^Item #/.test(e.name), key = toID(real)
    if (!e.id || blank) continue
    const f = mod.read(e.id) as Record<string, number>, machine = machines.get(e.name.replace(/\s/g, '').toUpperCase()), known = real !== '-' && Dex.items.get(key).exists
    const id = machine ? `${/^H/i.test(e.name) ? 'hm' : 'tm'}${machine.replace(`${P}-`, '')}` : key || `${P}-${toID(name)}`
    if (!id || items[id]) continue
    const n = f.holdEffectParam
    const effect: ItemEffect = machine ? { kind: 'teach', move: machine }
      : BALLS[key] || /ball$/.test(key) && known && Dex.items.get(key).isPokeball ? { kind: 'ball', bonus: BALLS[key] ?? 1 }
      : /^(super|max)?repel$/.test(key) ? { kind: 'repel', steps: n || 100 }
      : /^(machbike|acrobike|bicycle)$/.test(key) ? { kind: 'bike' } : key === 'escaperope' ? { kind: 'escape' } : key === 'itemfinder' || key === 'dowsingmachine' ? { kind: 'finder' } : /^(old|good|super)rod$/.test(key) ? { kind: 'rod', rod: key[0] === 'o' ? 1 : key[0] === 'g' ? 2 : 3 }
      : key === 'pokedoll' || key === 'fluffytail' ? { kind: 'flee' }
      : known && Dex.items.get(key).isBerry ? { kind: 'held', as: key }
      : (wide && HEALS.has(key) && n ? null : medicine(wide ? effectOf(e.id) : effects?.(e.id))) ?? (wide && HEALS.has(key) ? { kind: 'heal', hp: n >= 200 ? 9999 : n || 20, ...(key === 'fullrestore' ? { cure: true } : {}) } : known && f.holdEffect ? { kind: 'held', as: key } : { kind: 'none' })
    const pic = pictures?.(e.id), path = `rom/items/${id}.png`
    const icon = pic ? draw(path, pic.pic, pic.colours) : mod.icon ? paint(path, mod.icon(e.id)) : ''
    items[id] = { id, name: name + (machine ? ` ${moves[machine]?.name ?? Dex.moves.get(machine).name}` : ''), desc: mod.description(e.id).replace(/-\n/g, '-').replace(/\s*\n\s*/g, ' '), pocket: effect.kind === 'ball' ? 'balls' : f.importance === 1 || effect.kind === 'rod' ? 'key' : 'items', price: effect.kind === 'rod' ? 0 : f.price, icon, effect }
    itemIds.set(e.id, id)
  }
  const itemId = (n: number) => itemIds.get(n) ?? ''

  /* ---------------------------------------------------------- Pokémon */
  const species: Record<string, Species> = {}, monIds = new Map<number, string>(), kept: { id: number; s: Species }[] = []
  const own = known18 ? expansionExtras(bytes, known18.species, g.species.length) : null
  const pages = wide ? null : dexPages(bytes), icons = own ? own.icon : monIcons(bytes, g.species.length)
  if (!wide && !pages) note('Not found in this ROM', 'Pokédex entries')
  if (!wide && !icons) note('Not found in this ROM', 'party icons')
  const abilities = new Map((g.speciesFields.find((f) => f.key === 'ability1')?.options ?? []).map((o) => [o.value, o.value ? Dex.abilities.get(o.label.replace(/^#?\d+[ :]+/, '')) : null]))
  const ability = (n: number) => { const a = abilities.get(n); if (n && !a?.exists) note('Abilities the battle engine doesn’t know', g.speciesFields.find((f) => f.key === 'ability1')?.options?.find((o) => o.value === n)?.label ?? String(n)); return a?.exists ? a.id : '' }
  const cryOf = romCries(bytes, files, g.species.length, known18 ? known18.species : null, note)
  for (const [i, e] of g.species.entries()) {
    if (i % 25 === 0) await say('Reading Pokémon', 0.36 + (i / g.species.length) * 0.24)
    const r = g.readSpecies(e.id) as Record<string, any>
    if (!r.hp || !e.name || /^\?+$|^-+$|^EGG$/.test(e.name.trim())) continue
    const known = Dex.species.get(toID(e.name)), base = known.exists ? known.id : toID(e.name) || `mon${e.id}`
    let id = base as string
    for (let n = 2; species[id]; n++) id = `${base}${n}`
    const dir = `rom/pokemon/${id}`, front = paint(`${dir}/front.png`, g.speciesSprite?.(e.id) ?? null), back = paint(`${dir}/back.png`, g.speciesSpriteBack?.(e.id) ?? null)
    if (!front) { note('Pokémon without a front picture', calm(e.name)); continue }
    const num = known.exists && known.num > 0 ? known.num : 2000 + e.id, page = own ? own.page?.(e.id) : known.exists ? pages?.(num) : null, icon = icons?.(e.id)
    const shiny = (side: 'speciesSprite' | 'speciesSpriteBack', to: string) => (g.hasShinySprites ? paint(to, g[side]?.(e.id, true) ?? null) : '') || undefined
    const [t1, t2] = [typeName(r.type1), typeName(r.type2)], gender = r.gender as number
    const s: Species = {
      id, name: known.exists && toID(known.name) === toID(e.name) ? known.name : calm(e.name), num, types: t1 === t2 ? [t1] : [t1, t2], stats: { hp: r.hp, atk: r.atk, def: r.def, spa: r.sat, spd: r.sdf, spe: r.spd },
      abilities: [ability(r.ability1) || 'noability', r.ability2 && r.ability2 !== r.ability1 ? ability(r.ability2) : '', r.abilityHidden && r.abilityHidden !== r.ability1 ? ability(r.abilityHidden) : ''],
      catchRate: r.catchRate, expYield: r.expYield ?? r.baseExp, growth: GROWTH[r.growthRate] ?? 'mediumFast', female: gender === 255 ? null : gender === 254 ? 100 : gender === 0 ? 0 : Math.round(((gender + 1) / 256) * 1000) / 10,
      height: page?.height ?? (known.exists ? known.heightm || 1 : 1), weight: page?.weight ?? (known.exists ? known.weightkg : 10), category: calm(page?.category ?? ''), dex: page?.text ?? '',
      learnset: (g.learnsets?.read(e.id) ?? []).flatMap((l) => (moveIds.has(l.move) ? [{ level: Math.max(1, l.level), move: moveIds.get(l.move)! }] : [])), evolutions: [],
      sprites: { front, back: back || front, shinyFront: shiny('speciesSprite', `${dir}/shiny-front.png`), shinyBack: shiny('speciesSpriteBack', `${dir}/shiny-back.png`), ...(icon ? { icon: draw(`${dir}/icon.png`, icon.pic, icon.colours) } : {}) },
    }
    if (machines.size && Array.isArray(r.tmhm)) { const list = [...machines.values()]; s.teach = [...new Set((r.tmhm as boolean[]).flatMap((on, k) => (on && list[k] ? [list[k]] : [])))] }
    if (tutors && s.teach) s.teach = [...new Set([...s.teach, ...tutors.of(e.id).map((n) => moveIds.get(n)!)])]
    const learn = own?.teach(e.id)
    if (learn && machines.size) { const can = new Set(learn.map((n) => moveIds.get(n))); s.teach = [...new Set(machines.values())].filter((m) => can.has(m)) }
    const cry = cryOf(e.id)
    if (cry) s.cry = cry
    species[id] = s
    monIds.set(e.id, id)
    kept.push({ id: e.id, s })
  }
  if (!kept.length) throw new Error('No Pokémon could be read from this ROM.')
  const cord = () => { items.linkingcord ??= { id: 'linkingcord', name: 'Linking Cord', desc: 'Makes certain Pokémon evolve, the way trading used to.', pocket: 'items', price: 3000, icon: '', effect: { kind: 'evolve' } }; return 'linkingcord' }
  for (const { id, s } of kept) for (const e of g.evolutions?.read(id) ?? []) {
    const to = monIds.get(e.target)
    if (!to || !e.method) continue
    const evo = wide ? newWay(e, to) : oldWay(e, to)
    if (evo && !s.evolutions.some((x) => JSON.stringify(x) === JSON.stringify(evo))) s.evolutions.push(evo)
  }
  // Newer versions also let the held item be used by itself, which is simpler than both.
  for (const { s } of kept) s.evolutions = s.evolutions.filter((e) => e.item !== 'linkingcord' || !e.needs?.some((n) => n.k === 'hold' && s.evolutions.some((x) => x.to === e.to && x.method === 'item' && x.item === n.item)))
  function oldWay({ method, param }: EvolutionEntry, to: string): Evolution | null {
    const at = (needs?: EvoNeed[]): Evolution => ({ method: 'level', level: Math.max(1, param), to, ...(needs ? { needs } : {}) })
    switch (method) {
      case 1: return { method: 'friendship', to }
      case 2: case 3: return { method: 'level', level: 1, to, needs: [{ k: 'friendship' }, { k: 'time', is: method === 2 ? 'day' : 'night' }] }
      case 4: case 13: return at()
      case 5: return { method: 'item', item: cord(), to }
      case 6: return itemId(param) ? { method: 'item', item: cord(), to, needs: [{ k: 'hold', item: itemId(param) }] } : null
      case 7: { const i = itemId(param); if (!i) return null; items[i].effect = { kind: 'evolve' }; return { method: 'item', item: i, to } }
      case 8: return at([{ k: 'stats', is: 'attack' }])
      case 9: return at([{ k: 'stats', is: 'equal' }])
      case 10: return at([{ k: 'stats', is: 'defence' }])
      case 11: return at([{ k: 'chance', from: 0, to: 50 }])
      case 12: return at([{ k: 'chance', from: 50, to: 100 }])
      case 14: return { method: 'extra', to, needs: [{ k: 'bag', item: itemIds.get(4) ?? '', qty: 1 }] }
      case 15: return { method: 'other', to, note: 'High beauty' }
      default: return { method: 'other', to, note: `A way added by this hack (number ${method})` }
    }
  }
  function newWay({ method, param, conditions }: EvolutionEntry, to: string): Evolution | null {
    const needs: EvoNeed[] = [], odd: string[] = []
    for (const { condition, args: [v, q] } of conditions ?? []) {
      const c = GEN3_EVO_CONDITIONS[condition], i = itemId(v), sp = monIds.get(v), mv = moveIds.get(v)
      switch (c?.name) {
        case 'IF_MIN_FRIENDSHIP': needs.push({ k: 'friendship' }); break
        case 'IF_ATK_GT_DEF': needs.push({ k: 'stats', is: 'attack' }); break
        case 'IF_ATK_EQ_DEF': needs.push({ k: 'stats', is: 'equal' }); break
        case 'IF_ATK_LT_DEF': needs.push({ k: 'stats', is: 'defence' }); break
        case 'IF_HOLD_ITEM': if (i) needs.push({ k: 'hold', item: i }); else odd.push(c.label); break
        case 'IF_BAG_ITEM_COUNT': if (i) needs.push({ k: 'bag', item: i, qty: q || 1 }); else odd.push(c.label); break
        case 'IF_KNOWS_MOVE': if (mv) needs.push({ k: 'move', move: mv }); else odd.push(c.label); break
        case 'IF_KNOWS_MOVE_TYPE': needs.push({ k: 'moveType', type: typeName(v) }); break
        case 'IF_TYPE_IN_PARTY': needs.push({ k: 'memberType', type: typeName(v) }); break
        case 'IF_SPECIES_IN_PARTY': case 'IF_TRADE_PARTNER_SPECIES': if (sp) needs.push({ k: 'member', species: sp }); else odd.push(c.label); break
        case 'IF_AMPED_NATURE': needs.push({ k: 'nature', is: 'lively' }); break
        case 'IF_LOW_KEY_NATURE': needs.push({ k: 'nature', is: 'calm' }); break
        case 'IF_NOT_REGION': break
        case 'IF_TIME': case 'IF_NOT_TIME': needs.push({ k: 'time', is: (['morning', 'day', 'evening', 'night'] as const)[v] ?? 'day', ...(c.name === 'IF_NOT_TIME' ? { not: true } : {}) }); break
        case 'IF_GENDER': needs.push({ k: 'gender', is: v === 0 ? 'M' : 'F' }); break
        case 'IF_IN_MAP': case 'IF_IN_MAPSEC': case 'IF_REGION': needs.push({ k: 'map', map: '', hint: c.label }); break
        case 'IF_PID_MODULO_100_GT': needs.push({ k: 'chance', from: v + 1, to: 100 }); break
        case 'IF_PID_MODULO_100_EQ': needs.push({ k: 'chance', from: v, to: v + 1 }); break
        case 'IF_PID_UPPER_MODULO_10_GT': needs.push({ k: 'chance', from: (v + 1) * 10, to: 100 }); break
        case 'IF_PID_UPPER_MODULO_10_LT': needs.push({ k: 'chance', from: 0, to: v * 10 }); break
        case 'IF_MIN_OVERWORLD_STEPS': needs.push({ k: 'steps', steps: v }); break
        default: odd.push(c?.label ?? 'something new')
      }
    }
    const also = needs.length ? { needs } : {}
    if (odd.length) return { method: 'other', to, ...(param > 1 && method === 1 ? { level: param } : {}), note: odd.join(', ') }
    if (method === 1 && param <= 1 && needs.length === 1 && needs[0].k === 'friendship') return { method: 'friendship', to }
    if (method === 1 || method === 6) return { method: 'level', level: Math.max(1, param), to, ...also }
    if (method === 2) return { method: 'item', item: cord(), to, ...also }
    if (method === 3) { const i = itemId(param); if (!i) return null; items[i].effect = { kind: 'evolve' }; return { method: 'item', item: i, to, ...also } }
    if (method === 4) return { method: 'extra', to, ...also }
    return { method: 'other', to, note: 'A special way of evolving' }
  }

  /* ------------------------------------------------------------ music */
  await say('Reading music', 0.58)
  const headers = (g.mapModule ? discoverMaps(bytes)?.banks : null)?.flat() ?? []
  const heard = await romMusic(bytes, P, family, headers.map((h) => mapSong(bytes, h, family)).filter(Boolean), files, note)

  /* --------------------------------------------------------- trainers */
  await say('Reading trainers', 0.62)
  const trainers: Record<string, Trainer> = {}, T = g.trainerModule, portraits = wide ? null : trainerPics(bytes), drawn = new Map<number, string>()
  const portrait = (n: number) => {
    if (!drawn.has(n)) { const path = `rom/trainers/${n}.png`, p = portraits?.(n); drawn.set(n, p ? draw(path, p.pic, p.colours) : paint(path, g.trainerSprite?.(n) ?? null)) }
    return drawn.get(n)!
  }
  if (T && !portraits && !g.trainerSprite) note('Not found in this ROM', 'trainer pictures')
  // One strength from 0 to 255 for all of them, or one each; the Speed comes before the two special ones.
  const potential = (m: { iv: number | null; ivs: number[] | null }) => { const n = Math.floor(((m.iv ?? 0) * 31) / 255), v = m.ivs ?? Array(6).fill(Math.min(31, n)); return { hp: v[0], atk: v[1], def: v[2], spe: v[3], spa: v[4], spd: v[5] } }
  for (const e of T?.entries ?? []) {
    const t = T!.read(e.id), party = t.partySize > 0 && t.partySize <= 6 ? T!.party(e.id) : []
    const mons = party.flatMap((m) => { const sp = monIds.get(m.species); return sp && m.level > 0 && m.level <= 100 ? [{ species: sp, level: m.level, item: m.item ? itemId(m.item) : '', moves: (m.moves ?? []).flatMap((x) => (x && moveIds.has(x) ? [moveIds.get(x)!] : [])), ivs: potential(m) }] : [] })
    const meds = t.items.flatMap((x) => (x ? [itemId(x)] : [])).filter(Boolean)
    if (!e.id || !e.name.trim() || !mons.length || mons.length !== party.length) continue
    const id = `${P}-${e.id}`
    trainers[id] = {
      ...(t.doubleBattle ? { double: true } : {}), ...(meds.length ? { items: meds } : {}),
      id, name: calm(e.name), title: calm(T!.classOptions?.find((c) => c.value === t.trainerClass)?.label ?? '').replace(/^Pkmn|^Pok[eé]mon/i, 'Pokémon'), sprite: portrait(t.pic), party: mons, money: mons[mons.length - 1].level * 40,
      before: "Let's battle!", defeat: 'I lost!', after: 'That was a good battle.', skill: wide ? (t.aiFlags & ~7 ? 'smart' : t.aiFlags ? 'normal' : 'easy') : t.aiFlags & ~7 ? 'smart' : t.aiFlags & 6 ? 'smart' : t.aiFlags & 1 ? 'normal' : 'easy', music: heard.against(t.trainerClass) || heard.music.trainer || 'chip:trainer',
    }
  }

  /* ------------------------------------------------ people and places */
  const orchard = new Map<number, string>()
  let planted: Map<number, number> | undefined
  const characters: Record<string, CharacterSprite> = {}
  const switches: Record<string, string> = {}
  let maps: Record<string, GameMap> = {}, tilesets: Pack['tilesets'] = {}, story: StoryPack | undefined
  if (!family) note('Not found in this ROM', 'maps (it doesn’t say which game it is based on)')
  else {
    await say('Reading characters', 0.66)
    const cast = readCast()
    await say('Reading maps', 0.7)
    const r = await readPlaces(cast)
    if (r) ({ maps, tilesets, story } = r)
  }

  function readCast(): Map<number, string> {
    const cast = new Map<number, string>(), o = findOverworldSprites(bytes)
    if (!o) { note('Not found in this ROM', 'characters'); return cast }
    const infos = Array.from({ length: o.count }, (_, i) => ptr(bytes, o.tableOffset + i * 4))
    // Frame lists sit one after another, so each ends where the next begins.
    const starts = [...new Set(infos.flatMap((i) => (i === null ? [] : [ptr(bytes, i + 0x1c) ?? 0])))].sort((a, b) => a - b), seen = new Map<number, string>()
    const blobs = wide ? [...new Set(infos.flatMap((i) => { const l = i === null ? null : ptr(bytes, i + 0x1c), p = l === null ? null : ptr(bytes, l); return p === null ? [] : [p] }))].sort((a, b) => a - b) : []
    const block = new Set([...family!.pictures.cut, ...family!.pictures.rocksmash, ...family!.pictures.strength])
    infos.forEach((info, n) => {
      if (info === null) return
      if (seen.has(info)) { cast.set(n, seen.get(info)!); return }
      const w = u16(bytes, info + 8), h = u16(bytes, info + 10), list = ptr(bytes, info + 0x1c), pal = o.paletteFor(u16(bytes, info + 2)), size = (w * h) / 2, known = family!.looks[n] ?? '-'
      if (list === null || pal === undefined || w > 128 || h > 64 || (/(BIKE|FISH|FISHING|SURF|SURFING|UNDERWATER|FIELD_MOVE|DECORATING|WATERING|VS_SEEKER)$/.test(known))) return
      const end = starts.find((s) => s > list) ?? list + 72, packed = wide && (bytes[info + 13] >> 6) !== 0, frames: Uint8Array[] = []
      for (let f = list; f + 8 <= end && frames.length < 9; f += 8) {
        const p = ptr(bytes, f)
        if (p === null || u16(bytes, f + 4) !== size) break
        const gfx = packed ? unpack(bytes, p) : bytes.subarray(p, p + size)
        if (!gfx || gfx.length < size) break
        frames.push(tilesToPic(gfx, w, h).px)
        // Newer lists have one entry that stands for all the frames after it.
        const runs = wide && bytes[f + 6] === 1
        if (runs) for (let k = 1; k < 9 && p + (k + 1) * size <= (blobs.find((s) => s > p) ?? 0); k++) frames.push(tilesToPic(bytes.subarray(p + k * size), w, h).px)
        else if (packed && gfx.length > size) for (let k = 1; frames.length < 9 && (k + 1) * size <= gfx.length; k++) frames.push(tilesToPic(gfx.subarray(k * size), w, h).px)
      }
      const still = block.has(n) || ((bytes[info + 12] >> 6) & 1) === 1, use = still || frames.length < 3 ? 1 : frames.length >= 9 ? 9 : 3
      if (!frames.length) return
      const px = new Uint8Array(w * use * h)
      for (let i = 0; i < use; i++) for (let y = 0; y < h; y++) px.set(frames[i].subarray(y * w, y * w + w), y * w * use + i * w)
      if (!px.some((v) => v)) return
      const id = `${P}-look${n}`, name = known === '-' ? `Person ${n}` : calm(known.replace(/_/g, ' ')).replace(/ Normal$/, '')
      characters[id] = { id, name, image: draw(`rom/characters/${n}.png`, { w: w * use, h, px }, readPalette(bytes, pal)), frameW: w, frameH: h, layout: use === 9 ? 'walk9' : use === 3 ? 'stand3' : 'still', group: block.has(n) ? 'Obstacles' : title }
      cast.set(n, id); seen.set(info, id)
    })
    // Berries follow each other in the bag just as they do in their own list; the names have to agree.
    const first = [...itemIds].find(([, k]) => k === 'cheriberry')?.[0], berries = first ? findBerries(bytes) : [], looks = berries.length ? findTrees(bytes) : []
    berries.forEach((x, i) => {
      const it = items[itemIds.get(first! + i) ?? '']
      if (!it || !toID(it.name).startsWith(toID(x.name))) return
      const look = looks[i], pal = look && o.paletteFor(0x1101 + look.slot), id = `${P}-${it.id}-tree`
      if (look && pal !== undefined) characters[id] = { id, name: `${it.name} tree`, image: draw(`rom/characters/${it.id}.png`, tilesToPic(bytes.subarray(look.pic, look.pic + 256), 16, 32), readPalette(bytes, pal)), frameW: 16, frameH: 32, layout: 'still', group: 'Plants' }
      it.grows = { hours: x.hours * 4, crop: x.crop, ...(characters[id] ? { sprite: id } : {}) }
      if (x.flavour.some(Boolean)) it.flavour = Object.fromEntries((['cool', 'beauty', 'cute', 'smart', 'tough'] as const).map((k, j) => [k, x.flavour[j]]))
      orchard.set(i + 1, it.id)
    })
    return cast
  }
  function patch(tree: number) { planted ??= findPlanted(bytes, family!.commands.findIndex((c) => c.startsWith('setberrytree '))); return orchard.get(planted.get(tree) ?? 0) ?? '' }

  async function readPlaces(cast: Map<number, string>): Promise<{ maps: Record<string, GameMap>; tilesets: NonNullable<Pack['tilesets']>; story?: StoryPack } | null> {
    const ups = new Map<string, { map: string; at?: { x: number; y: number } }[]>()
    const index = g!.mapModule && discoverMaps(bytes)
    if (!index) { note('Not found in this ROM', 'maps'); return null }
    const F = family!, frlg = familyName === 'firered', behaviours = new Map(F.behaviours.map((b, i) => [i, b === '-' ? '' : b])), sheets = new TileSheets(behaviours)
    const halves = new Map<string, Half | null>(), pairs = new Map<string, Pair | null>(), numbers = new Map<number, number>()
    /** Tiles used by any map, which is as good as knowing how many there are. */
    const most = new Map<number, number>()
    interface Raw { key: string; header: number; layout: number; w: number; h: number; grid: Uint16Array; one: number; two: number; split: boolean; area: string }
    const raws: Raw[] = []
    index.banks.forEach((list, bank) => list.forEach((header, n) => {
      const layout = ptr(bytes, header), blocks = layout === null ? null : ptr(bytes, layout + 12)
      if (layout === null || blocks === null) return
      const w = u32(bytes, layout), h = u32(bytes, layout + 4), one = ptr(bytes, layout + 16), two = ptr(bytes, layout + 20), split = wide ? bytes[layout + 24] === 1 : frlg
      if (one === null || two === null || w < 1 || h < 1 || w * h > 20000 || blocks + w * h * 2 > bytes.length) return
      const grid = Uint16Array.from({ length: w * h }, (_, i) => u16(bytes, blocks + i * 2)), N = split ? 640 : 512
      for (const v of grid) { const t = v & 0x3ff, s = t < N ? one : two; most.set(s, Math.max(most.get(s) ?? 0, t < N ? t : t - N)) }
      raws.push({ key: `${bank}.${n}`, header, layout, w, h, grid, one, two, split, area: calm(g!.mapModule!.entries.find((e) => e.key === `${bank}.${n}`)?.areaName ?? '') })
    }))
    // Newer emerald-expansion versions moved these along; where only yes or no fits, it's the older place.
    const moved = wide && raws.some((r) => bytes[r.header + 0x15] > 1)
    const skyAt = (h: number) => { const v = bytes[h + (moved ? 0x15 : 0x16)], dark = moved ? (bytes[h + 0x1a] & 0x20) !== 0 : bytes[h + 0x15] === 1; return skyOf(WEATHER[v] ?? '', dark) }
    const half = (o: number, split: boolean, second: boolean): Half | null => {
      const key = `${o}${split}`
      if (halves.has(key)) return halves.get(key)!
      const gfxAt = ptr(bytes, o + 4), pal = ptr(bytes, o + 8), meta = ptr(bytes, o + 12), attr = ptr(bytes, o + (split ? 20 : 16)), room = second ? (split ? 384 : 512) : split ? 640 : 512
      const gfx = gfxAt === null ? null : bytes[o] & 1 ? unpack(bytes, gfxAt) : bytes.subarray(gfxAt, gfxAt + room * 32)
      let out: Half | null = null
      if (gfx && pal !== null && meta !== null && attr !== null) {
        // The description of tiles usually follows their pictures straight away, which gives the exact count.
        const each = split ? 4 : 2, gap = (attr - meta) / 16, count = Math.min(room, attr > meta && Number.isInteger(gap) && gap <= room && gap > (most.get(o) ?? 0) ? gap : (most.get(o) ?? 0) + 1)
        const tiles = new Uint8Array((gfx.length >> 5) * 64)
        for (let t = 0; t < gfx.length >> 5; t++) tiles.set(decodeTile4bpp(gfx, t * 32), t * 64)
        out = {
          tiles, meta: Uint16Array.from({ length: count * 8 }, (_, i) => u16(bytes, meta + i * 2)), pals: Array.from({ length: 13 }, (_, i) => readPalette(bytes, pal + i * 32)),
          attr: Uint32Array.from({ length: count }, (_, i) => { const v = split ? u32(bytes, attr + i * each) : u16(bytes, attr + i * each); return split ? (v & 0x1ff) | (((v >>> 29) & 3) << 16) : (v & 0xff) | ((v >> 12) << 16) }),
          moves: romMoves(bytes, u32(bytes, o + (split ? 16 : 20)), split ? 640 : 512, (at, n) => { const px = new Uint8Array(n * 64); for (let t = 0; t < n; t++) px.set(decodeTile4bpp(bytes, at + t * 32), t * 64); return px }),
        }
      }
      halves.set(key, out)
      return out
    }
    const pair = (r: Raw): Pair | null => {
      const key = `${r.one}+${r.two}`
      if (!pairs.has(key)) {
        const a = half(r.one, r.split, false), b = half(r.two, r.split, true), num = (o: number) => { if (!numbers.has(o)) numbers.set(o, numbers.size + 1); return numbers.get(o)! }
        const one = `${P}-tiles${num(r.one)}`
        pairs.set(key, a && b ? sheets.pair(a, b, [one, `${one}-${num(r.two)}`], [`${r.area || 'Shared'} (shared)`, r.area || `Tiles ${num(r.two)}`], r.split) : null)
      }
      return pairs.get(key)!
    }
    const places = new Map(raws.flatMap((r) => { const p = pair(r); if (!p) note('Maps that couldn’t be read', r.area || r.key); return p ? [[r.key, { ...r, p }] as const] : [] }))
    type Place = Raw & { p: Pair }
    const does = (r: Place, x: number, y: number) => (x < 0 || y < 0 || x >= r.w || y >= r.h ? '' : (r.p.look(r.grid[y * r.w + x] & 0x3ff)?.does ?? ''))
    const events = (r: Place, kind: 0 | 1 | 2 | 3) => { const e = ptr(bytes, r.header + 4), at = e === null ? null : ptr(bytes, e + 4 + kind * 4), size = [24, 8, 16, 12][kind]; return e === null || at === null ? [] : Array.from({ length: bytes[e + kind] }, (_, i) => at + i * size).filter((o) => o + size <= bytes.length) }

    // Do doors stand where this game's doors should? If not, its tile numbers mean something else.
    let doors = 0, right = 0
    for (const r of places.values()) for (const o of events(r, 1)) { doors++; const b = does(r, u16(bytes, o), u16(bytes, o + 2)); if (exitOf(b) || opens(b)) right++ }
    if (doors > 20 && right / doors < 0.5) { note('Not found in this ROM', 'maps (its tiles don’t work the way the original game’s do)'); return null }

    /* What happens there, by each script it begins with */
    const evil = code.startsWith('AXP') ? ['AQUA', 'MAGMA', 'ARCHIE', 'MAXIE', 'KYOGRE', 'GROUDON'] : ['MAGMA', 'AQUA', 'MAXIE', 'ARCHIE', 'GROUDON', 'KYOGRE']
    const lines = new RomLines(bytes, F, wide, familyName === 'emerald' || wide ? ['EMERALD', 'AQUA', 'MAGMA', 'ARCHIE', 'MAXIE', 'KYOGRE', 'GROUDON'] : [title.toUpperCase(), ...evil])
    const heads = new Map<string, { kind: number; at: number; rows?: [number, number, number][] }[]>(), starts = new Map<string, number[]>()
    for (const r of places.values()) {
      const list: { kind: number; at: number; rows?: [number, number, number][] }[] = [], from: number[] = [], own = ptr(bytes, r.header + 8)
      for (let o = own ?? 0, n = 0; own !== null && n < 8 && bytes[o]; o += 5, n++) {
        const kind = bytes[o], v = u32(bytes, o + 1), at = v >= 0x08000000 && v < 0x08000000 + bytes.length ? v - 0x08000000 : null
        if (kind > 7 || at === null) break
        if (kind !== 2 && kind !== 4) { list.push({ kind, at }); from.push(at); continue }
        const rows: [number, number, number][] = []
        for (let p = at; u16(bytes, p) && rows.length < 40; p += 8) { const s = u32(bytes, p + 4) - 0x08000000; if (s < 0 || s >= bytes.length) break; rows.push([u16(bytes, p), u16(bytes, p + 2), s]); from.push(s) }
        list.push({ kind, at, rows })
      }
      for (const [k, at] of [[0, 16], [2, 12], [3, 8]] as const) for (const o of events(r, k)) { if (k === 3 && bytes[o + 5] > 4) continue; const s = ptr(bytes, o + at); if (s !== null) from.push(s) }
      heads.set(r.key, list); starts.set(r.key, from)
    }
    if (wide) lines.learn(new Set([...starts.values()].flat()))
    const planOf = findLayouts(bytes, raws.map((r) => ({ id: u16(bytes, r.header + 0x12), at: r.layout }))), forms = new Map<string, StoryRaw['forms']>()
    const calls = new Map([...starts].map(([k, from]) => [k, [...new Set(from)].flatMap((s) => [...lines.all(s)])]))
    for (const r of places.values()) {
      const list: StoryRaw['forms'] = [], usual = u16(bytes, r.header + 0x12)
      for (const n of new Set(calls.get(r.key)!.flatMap((c) => (c.name === 'setmaplayoutindex' && c.args[0] !== usual ? c.args : [])))) {
        const at = planOf?.(n) ?? null, grid = at === null ? null : ptr(bytes, at + 12)
        if (at === null || grid === null || u32(bytes, at) !== r.w || u32(bytes, at + 4) !== r.h || ptr(bytes, at + 16) !== r.one || ptr(bytes, at + 20) !== r.two) { note('Other looks of maps that couldn’t be read', r.area || r.key); continue }
        list.push({ key: String(n), id: `look-${n}`, name: `Look ${list.length + 2}`, grid: Uint16Array.from({ length: r.w * r.h }, (_, i) => u16(bytes, grid + i * 2)) })
      }
      forms.set(r.key, list)
    }

    for (const r of places.values()) for (const g of [r.grid, ...forms.get(r.key)!.map((f) => f.grid)]) for (const v of g) sheets.vote(r.p, v & 0x3ff, (v & 0xc00) !== 0)
    sheets.settle()
    const out: Record<string, GameMap> = {}, flags = newGameFlags(bytes), told = new RomScripts(bytes, F.commands, flags, itemId, frlg ? 9 : -1), idOf = (key: string) => `${P}-map${key.replace('.', '-')}`
    if (!flags.size) note('Not found in this ROM', 'who is hidden at the start of the story, so everyone is shown')
    const wild = new Map((g!.wildModule?.entries ?? []).map((e) => [e.key, g!.wildModule!.groups(e.key)])), used = new Map<string, number>()
    let done = 0
    for (const r of places.values()) {
      if (++done % 20 === 0) await say('Reading maps', 0.72 + (done / places.size) * 0.22)
      const kind = bytes[r.header + (moved ? 0x16 : 0x17)], indoor = kind === 8 || kind === 9, id = idOf(r.key), base = r.area || `Map ${r.key}`, nth = (used.get(base) ?? 0) + 1
      used.set(base, nth)
      const m: GameMap = { ...emptyMap(id, nth > 1 ? `${base} ${nth}` : base, r.w, r.h, r.p.ids[0]), tilesets: r.p.ids, indoor, backdrop: indoor ? 'indoor' : kind === 4 ? 'cave' : 'field', music: heard.id(mapSong(bytes, r.header, family)), ...skyAt(r.header), objects: [], connections: {} }
      layGround(m, r.p, r.grid, sheets)
      const looks = forms.get(r.key)!
      if (looks.length) m.forms = formsOf(m, r.p, looks, sheets)
      const opening = new Map<string, number[]>()
      if (calls.get(r.key)!.some((c) => c.name === 'special' && /^RotatingGate_Init/.test(F.specials[c.args[0]] ?? ''))) for (const [name, key] of Object.entries(GATE_MAPS)) if (key === r.key) m.objects.push(...structuredClone(PUZZLES.gates[name] ?? []).filter((g) => g.x < r.w && g.y < r.h))
      for (const c of calls.get(r.key)!) {
        if (c.name === 'setmetatile') { const k = `${c.args[0]},${c.args[1]}`; opening.set(k, [...(opening.get(k) ?? []), c.args[2]]) }
        const to = /^set(dive|hole)warp$|^warphole$/.test(c.name) ? places.get(`${c.args[0]}.${c.args[1]}`) : undefined
        if (!to) continue
        const slot = c.name === 'setdivewarp' ? (kind === 5 ? 'surface' : 'dive') : 'hole', at = c.args.length === 5 && c.args[2] === 255 && (c.name === 'setdivewarp' || c.args[3] || c.args[4]) && c.args[3] < to.w && c.args[4] < to.h ? { at: { x: c.args[3], y: c.args[4] } } : {}
        if (slot === 'surface') ups.set(id, [...(ups.get(id) ?? []), { map: idOf(to.key), ...at }])
        m[slot] ??= { map: idOf(to.key), ...at }
      }
      // Thin ice that counts your steps, and the number it counts them in.
      if (!frlg && calls.get(r.key)!.some((c) => c.name === 'setstepcallback' && c.args[0] === 4)) { const v = heads.get(r.key)!.flatMap((h) => h.rows ?? []).find(([, n]) => n > 1)?.[0]; if (v) m.cracks = `ex-${lines.variable(v).slice(4).toLowerCase().replace(/_/g, '-')}` }
      const edge = ptr(bytes, r.layout + 8), be = edge === null ? null : r.p.look(u16(bytes, edge) & 0x3ff)
      m.border = be ? cell(be.slot, be.ground) : 0
      // Some places keep people waiting beyond the edge for a scene.
      const put = (o: Omit<MapObject, 'id' | 'showIf'> & Record<string, unknown>, k: number) => { if (o.x >= 0 && o.y >= 0 && o.x < m.w && o.y < m.h) m.objects.push({ id: `${o.kind}${k + 1}`, showIf: null, ...o } as MapObject) }

      events(r, 1).forEach((o, k) => {
        const x = s16(bytes, o), y = s16(bytes, o + 2), usual = does(r, x, y), good = (d: string) => opens(d) || !!exitOf(d), inThere = x >= 0 && y >= 0 && x < r.w && y < r.h
        const later = good(usual) || !inThere ? undefined : looks.find((f) => good(r.p.look(f.grid[y * r.w + x] & 0x3ff)?.does ?? ''))
        // A scene may open the way in; until then it's a wall.
        const opened = later || good(usual) ? '' : (opening.get(`${x},${y}`) ?? []).map((n) => r.p.look(n & 0x3ff)?.does ?? '').find(good)
        const b = later ? r.p.look(later.grid[y * r.w + x] & 0x3ff)!.does : opened || usual, exit = exitOf(b)
        if (!exit && !opens(b)) return // only somewhere to arrive
        const to = places.get(`${bytes[o + 7]}.${bytes[o + 6]}`), at = to && events(to, 1)[bytes[o + 5]], inside = to && at !== undefined && s16(bytes, at) >= 0 && s16(bytes, at + 2) >= 0 && s16(bytes, at) < to.w && s16(bytes, at + 2) < to.h
        const there = to && at !== undefined ? exitOf(does(to, s16(bytes, at), s16(bytes, at + 2))) : null
        put({ kind: 'door', name: exit ? 'Exit' : 'Door', x, y, to: inside ? { map: idOf(to.key), x: s16(bytes, at), y: s16(bytes, at + 2), dir: there ? BACK[there] : 'down' } : null, ...(opened ? { shut: true } : {}), ...(later ? { showIf: { kind: 'form', id: later.id } } : {}), ...(exit ? { exit } : {}), ...(b === 'MOSSDEEP_GYM_WARP' && to?.key === r.key ? { keep: true } : {}) }, k)
      })
      events(r, 0).forEach((o, k) => {
        const look = bytes[o + 1], x = s16(bytes, o + 4), y = s16(bytes, o + 6), script = ptr(bytes, o + 16), flag = u16(bytes, o + 20)
        if (bytes[o + 2] === 255 || (flag && flags.has(flag))) return
        const t = script === null ? ({ blocks: [], flags: [] } as Told) : told.play(script), found = t.found
        // Nobody to see, but something still happens when you press the button here.
        if (F.movements[bytes[o + 9]] === 'INVISIBLE') { if (t.blocks.length && !t.fight) put({ kind: 'sign', name: 'Hidden event', x, y, script: t.blocks }, k); return }
        if (F.pictures.ball.includes(look)) { const it = itemId(wide && u16(bytes, o + 14) ? u16(bytes, o + 14) : (found?.item ?? 0)); if (it) put({ kind: 'item', name: 'Item', x, y, item: it, qty: found?.qty ?? 1 }, k); return }
        // 240 to 255 stand for whoever the story puts there (OBJ_EVENT_GFX_VAR_0 on).
        if (/^BERRY_TREE/.test(F.looks[look] ?? '')) { const it = patch(u16(bytes, o + 14)); put({ kind: 'character', name: 'Berry patch', x, y, sprite: items[it]?.grows?.sprite ?? [...orchard.values()].map((i) => items[i].grows?.sprite).find(Boolean) ?? '', dir: 'down', movement: 'still', trainer: null, script: [], patch: { item: it } }, k); return }
        const sprite = !wide && look >= 240 ? undefined : cast.get(look)
        if (!sprite) { note('Things on maps without a matching character', F.looks[look] && F.looks[look] !== '-' ? calm(F.looks[look].replace(/_/g, ' ')) : look >= 240 && !wide ? 'people whose looks depend on the story' : `number ${look}`); return }
        const block = (['cut', 'rocksmash', 'strength'] as const).find((b) => F.pictures[b].includes(look))
        if (block) { put({ kind: 'character', name: { cut: 'Small tree', rocksmash: 'Cracked rock', strength: 'Boulder' }[block], x, y, sprite, dir: 'down', movement: 'still', script: [], trainer: null, obstacle: block }, k); return }
        const mv = F.movements[bytes[o + 9]] ?? '', dir = (/FACE_(UP|DOWN|LEFT|RIGHT)|WALK_(?:SEQUENCE_)?(UP|DOWN|LEFT|RIGHT)/.exec(mv)?.slice(1).find(Boolean) ?? 'DOWN').toLowerCase() as Dir
        const fight = t.fight, who = fight && trainers[`${P}-${fight.trainer}`]
        if (who && fight) { who.before = fight.before || who.before; who.defeat = fight.defeat || who.defeat; const after = t.blocks.find((b) => b.t === 'say'); if (after?.t === 'say') who.after = after.text }
        const nurse = F.pictures.nurse.includes(look) && [...walkBlocks(t.blocks)].some((b) => b.t === 'heal' || b.t === 'ask')
        put({ kind: 'character', name: who ? who.name : characters[sprite].name, x, y, sprite, dir, movement: /WANDER|WALK_/.test(mv) ? 'wander' : /LOOK_AROUND|ROTATE|FACE_\w+_AND_/.test(mv) ? 'look' : 'still',
          script: who ? [] : nurse ? [{ t: 'ask', text: 'Welcome! Shall I heal your Pokémon?', yes: [{ t: 'heal' }, { t: 'say', text: 'Your Pokémon are fighting fit. We hope to see you again!' }], no: [{ t: 'say', text: 'We hope to see you again!' }] }] : once(t.blocks, () => told.play(script!, t.flags).blocks, `${id}-gift${k + 1}`, characters[sprite].name, switches),
          trainer: who ? { id: who.id, sight: u16(bytes, o + 12) ? Math.max(0, Math.min(9, u16(bytes, o + 14))) : 0 } : null }, k)
      })
      events(r, 3).forEach((o, k) => {
        const x = u16(bytes, o), y = u16(bytes, o + 2), kind = bytes[o + 5]
        if (kind === 7) { const it = itemId(u16(bytes, o + 8) & (wide ? 0x7ff : 0xffff)), n = frlg || wide ? bytes[o + 11] & 0x7f : 1; if (it) put({ kind: 'item', name: 'Hidden item', x, y, item: it, qty: n || 1, hidden: true }, 500 + k); return }
        const s = kind <= 4 ? ptr(bytes, o + 8) : null, blocks = s === null ? [] : told.play(s).blocks
        if (blocks.length) put({ kind: 'sign', name: 'Sign', x, y, script: blocks }, k)
      })
      for (let i = 0; i < r.w * r.h; i++) if (does(r, i % r.w, Math.floor(i / r.w)) === 'TELEVISION') put({ kind: 'sign', name: 'Television', x: i % r.w, y: Math.floor(i / r.w), script: [{ t: 'tv' }] }, 900 + i)
      for (let i = 0; i < r.w * r.h; i++) if (does(r, i % r.w, Math.floor(i / r.w)) === 'PC') put({ kind: 'sign', name: 'Storage computer', x: i % r.w, y: Math.floor(i / r.w), script: [{ t: 'say', text: '{player} switched on the computer.' }, { t: 'storage' }] }, 700 + i)
      for (let i = 0; i < r.w * r.h; i++) if (does(r, i % r.w, Math.floor(i / r.w)) === 'SECRET_BASE_PC') put({ kind: 'sign', name: 'Decorating computer', x: i % r.w, y: Math.floor(i / r.w), script: [{ t: 'decorate' }] }, 700 + i)
      const sides = ptr(bytes, r.header + 12), list = sides === null ? null : ptr(bytes, sides + 4)
      if (sides !== null && list !== null) for (let i = 0; i < Math.min(8, u32(bytes, sides)); i++) {
        const c = list + i * 12, side = ([null, 'south', 'north', 'west', 'east'] as (Edge | null)[])[bytes[c]], to = places.get(`${bytes[c + 8]}.${bytes[c + 9]}`)
        if (bytes[c] === 5 && to) m.dive = { map: idOf(to.key) }
        if (bytes[c] === 6 && to) m.surface = { map: idOf(to.key) }
        if (side && to) m.connections = joinUp([...joins(m), { edge: side, map: idOf(to.key), offset: u32(bytes, c + 4) | 0 }])
      }
      // How likely each slot is, from wild_encounter.c.
      const RATES: Record<string, number[]> = { Land: [20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1], Water: [60, 30, 5, 4, 1], Fishing: [70, 30, 60, 20, 20, 40, 40, 15, 4, 1] }
      const table = (name: 'Land' | 'Water' | 'Fishing', from = 0, to = 99) => {
        const old = { Land: 'Grass / cave', Water: 'Surfing', Fishing: 'Fishing' }[name]
        // Some hacks have a list for each time of day; the first is used.
        const w = wild.get(r.key)?.find((x) => x.name.split(' — ').pop() === name || x.name === old), by = new Map<string, Encounter>()
        w?.slots.slice(from, to).forEach((s, i) => { const sp = monIds.get(s.species), n = RATES[name][from + i]; if (!sp) return; const e = by.get(sp); if (e) { e.min = Math.min(e.min, s.minLevel); e.max = Math.max(e.max, s.maxLevel); e.weight += n } else by.set(sp, { species: sp, min: s.minLevel, max: s.maxLevel, weight: n }) })
        return { rate: Math.max(1, Math.round(((w?.rate ?? 0) * 1600) / 2880)), list: [...by.values()] }
      }
      if (table('Land').list.length) m.encounters = table('Land')
      if (table('Water').list.length) m[kind === 5 ? 'encounters' : 'water'] = table('Water')
      const fish = ([[0, 2, 1], [2, 5, 2], [5, 10, 3]] as const).flatMap(([a, b, rod]) => table('Fishing', a, b).list.map((e) => ({ ...e, rod })))
      if (fish.length) m.fishing = fish
      out[id] = m
    }
    await say('Reading the story', 0.94)
    waysUp(out, ups)
    const story = await readStory()
    const sets = sheets.finish(files, (id) => `rom/tilesets/${id.slice(P.length + 1)}.png`)
    for (const m of Object.values(out)) if (m.tilesets.some((x) => !sets[x])) { note('Maps that couldn’t be read', m.name); delete out[m.id] }
    for (const m of Object.values(out)) { for (const o of m.objects) if (o.kind === 'door' && o.to && !out[o.to.map]) o.to = null; m.connections = joinUp(joins(m).filter((j) => out[j.map])) }
    if (story) for (const k of Object.keys(story.objects)) if (!out[k]) delete story.objects[k]
    return { maps: out, tilesets: sets, story }

    async function readStory(): Promise<StoryPack | undefined> {
      const looksLike = (n: number) => F.looks[n] ?? '', person = (...names: string[]) => { for (const n of names) { const c = cast.get(F.looks.indexOf(n)); if (c) return c } return '' }
      const boy = person('BRENDAN_NORMAL', 'RED_NORMAL'), girl = person('MAY_NORMAL', 'GREEN_NORMAL', 'LEAF_NORMAL')
      // Scripts are read by command number, so an odd table of them gives nonsense; most should end properly.
      const from = [...new Set([...starts.values()].flat())], fine = from.filter((s) => { for (let o = s, n = 0; n < 500; n++) { const c = lines.read(o); if (!c) return false; if (/^(end|return|goto|gotostd|returnram|endram|killscript)$/.test(c.name)) return true; o = c.next } return false }).length
      if (!from.length || fine < from.length * 0.9 || !flags.size) { note('Not found in this ROM', 'the story (its scripts don’t work the way the original game’s do)'); return undefined }
      const values = new Map<string, number>([['MALE', 0], ['FEMALE', 1], ['TRUE', 1], ['FALSE', 0], ['PARTY_SIZE', 6], ['MON_GIVEN_TO_PARTY', 0], ...NUMBERS])
      for (let n = 1; n < 0x20; n++) values.set(lines.flag(n), n)
      for (let n = 0; n < 0x10; n++) values.set(lines.variable(0x4000 + n), 0x4000 + n)
      for (const n of cast.keys()) values.set(`OBJ_EVENT_GFX_${n}`, n)
      const num = (c: string) => Number(/(\d+)$/.exec(c)?.[1] ?? 0), spelled = (c: string) => toID(c.replace(/^[A-Z]+_/, ''))
      const name = (n: number) => species[monIds.get(n) ?? '']?.name ?? '', titles = new Map<string, string>(), many = new Map<string, number>()
      const trades = new Map(findTrades(bytes, (n) => monIds.has(n)).map((t, i) => [String(i), { want: monIds.get(t.want)!, species: monIds.get(t.species)!, nickname: calm(t.nickname), words: [name(t.want), name(t.species)] as [string, string] }]))
      const first = familyName === 'firered' ? [] : (findStarters(bytes) ?? []).filter((n) => monIds.has(n)), begins = places.get(`${F.begin.group}.${F.begin.map}`), at = F.begin
      if (familyName !== 'firered' && !first.length) note('Not found in this ROM', 'the choice of a first Pokémon')
      const starting = begins && begins.w === at.w && begins.h === at.h ? { map: `MAP_${begins.key.replace('.', '_')}`, x: at.x < 0 ? at.w >> 1 : at.x, y: at.y < 0 ? at.h >> 1 : at.y } : null
      if (!starting || !boy || !girl) note('Not found in this ROM', 'where a new game begins')
      const partner = () => {
        const id = `${P}-partner`, l = trainers[id] ? null : findPartner(bytes, (n) => monIds.has(n)), like = Object.values(trainers).find((t) => /^steven$/i.test(t.name))
        // Their training is listed with Speed fourth, as everywhere in these games.
        if (l && like) trainers[id] = { ...like, id, title: '', party: l.map((m) => ({ species: monIds.get(m.species)!, level: m.level, item: '', moves: m.moves.flatMap((x) => moveIds.get(x) ?? []), nature: Object.keys(NATURES)[m.nature], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: m.evs[0], atk: m.evs[1], def: m.evs[2], spe: m.evs[3], spa: m.evs[4], spd: m.evs[5] } })) }
        return trainers[id] ? id : ''
      }
      const foe = first.length ? [...monIds.values()].find((k) => species[k]?.name === (familyName === 'ruby' ? 'Poochyena' : 'Zigzagoon')) : undefined
      /* People whose job is a screen of its own, told by the routines they use. */
      const jobs: [RegExp, () => Block[]][] = [
        [/^(TeachMoveRelearnerMove|DisplayMoveTutorMenu|ChooseMonForMoveRelearner)$/, () => offer('I can help Pokémon remember moves they have forgotten. Shall I?', { t: 'moves', how: 'remember' })],
        [/^(MoveDeleterForgetMove|DeleteMonMove)$/, () => offer('I can make a Pokémon forget a move. Shall I?', { t: 'moves', how: 'forget' })],
        [/^(IsMonOTNameNotPlayers|MonOTNameNotPlayer|TV_CheckMonOTIDEqualsPlayerID|IsMonOTIDNotPlayers)$/, () => offer('I know all about names. Would you like to change a nickname?', { t: 'moves', how: 'rename' })],
        [/^(StoreSelectedPokemonInDaycare|ChooseSendDaycareMon|TakePokemonFromDaycare|GiveEggFromDaycare)$/, () => [{ t: 'nursery' }]],
        [/^StartContest$/, () => [{ t: 'choose', text: 'Welcome to the Pokémon contests! Which rank would you like to enter?', options: [...['Normal', 'Super', 'Hyper', 'Master'].map((n, k) => ({ label: n, then: [{ t: 'contest', kind: '', rank: (k + 1) as 1, then: [{ t: 'say', text: 'Congratulations! What a wonderful show.' }], else: [{ t: 'say', text: 'We hope to see you again!' }] } as Block] })), { label: 'Not now', then: [] }] }]],
        [/^DoBerryBlending$/, () => offer('Shall we blend a berry? Pokémon that like what we make do better in contests.', { t: 'blend' })],
      ]
      const byId = new Map([...places.values()].map((r) => [idOf(r.key), r])), inside = (r: Place) => [8, 9].includes(bytes[r.header + (moved ? 0x16 : 0x17)])
      const rooms = [...places.values()].filter((r) => bytes[r.header + (moved ? 0x16 : 0x17)] === 9), bank = rooms[0]?.key.split('.')[0], bases = frlg ? [] : findBases(bytes, new Map(rooms.filter((r) => r.key.startsWith(`${bank}.`)).map((r) => [Number(r.key.split('.')[1]), r])))
      if (!frlg && !bases.length) note('Not found in this ROM', 'secret bases')
      const helped = new Map<string, Block[] | null>()
      const longer = findLists(bytes), medals = (longer.get('scroll-0') ?? []).slice(0, 8).flatMap((x) => { const m = /^([A-Z]+?) ?BADGE$/i.exec(x)?.[1]; return m ? [`${m[0].toUpperCase()}${m.slice(1).toLowerCase()} Badge`] : [] })
      const given: Given = {
        medals: medals.length === 8 ? medals : [], lady: ownLady((i) => !!items[i]),
        rests: findRests(bytes, (g, n, x, y) => { const r = places.get(`${g}.${n}`); return !!r && x < r.w && y < r.h }),
        values, ferry: findFerry(bytes, (g, n, x, y) => { const r = places.get(`${g}.${n}`); return !!r && x < r.w && y < r.h }), menus: new Map([...findMenus(bytes), ...longer]), trades, firsts: first.map((n) => ({ species: monIds.get(n)!, name: name(n) })), foe: foe ? { species: foe, level: 2 } : null, boy, girl, rivals: frlg ? ['Blue', 'Blue'] : ['May', 'Brendan'],
        trainer: (c) => c === 'TRAINER_PARTNER' ? partner() : (/^TRAINER_N\d+$/.test(c) && trainers[`${P}-${num(c)}`] ? `${P}-${num(c)}` : ''),
        label: (l, map) => { if (!titles.has(l)) { const n = (many.get(map) ?? 0) + 1; many.set(map, n); titles.set(l, `${map || 'Scene'}: scene ${n}`) } return titles.get(l)! },
        called: (op, n) => { const v = Number(n); return op === 'bufferstdstring' ? (frlg ? (given.medals[v - 15] ?? '') : '') : /decoration/.test(op) ? (items[furniture(n)]?.name ?? '') : /item/.test(op) ? (items[itemId(v)]?.name ?? '') : /species/.test(op) ? name(v) : /move/.test(op) ? (moves[moveIds.get(v) ?? '']?.name ?? (moveIds.has(v) ? gen3.moves.get(moveIds.get(v)!).name : '')) : /trainername/.test(op) ? (trainers[`${P}-${v}`]?.name ?? '') : '' },
        helper: (l) => {
          if (!helped.has(l)) { const m = /^S_([0-9A-F]+)/.exec(l), uses = m ? new Set([...lines.all(parseInt(m[1], 16))].flatMap((c) => (c.name === 'startcontest' || c.name === 'choosecontestmon' ? ['StartContest'] : c.name === 'special' ? [F.specials[c.args[0]]] : c.name === 'specialvar' ? [F.specials[c.args[1]]] : []))) : new Set<string>(); helped.set(l, jobs.find(([re]) => [...uses].some((u) => re.test(u ?? '')))?.[1]() ?? null) }
          return structuredClone(helped.get(l) ?? null)
        },
        // Challenges and contests are run from code; people there keep to what they say first.
        skip: (id) => {
          const r = byId.get(id)!, did = calls.get(r.key)!, name = (c: (typeof did)[number]) => (c.name === 'special' || c.name === 'specialvar' ? (F.specials[c.args[c.name === 'special' ? 0 : 1]] ?? '') : '')
          if (bytes[r.header + (moved ? 0x16 : 0x17)] === 9) return true
          if (!inside(r)) return false
          // Ordinary places borrow the odd routine from there; the real thing uses plenty.
          return did.some((c) => c.name === 'startcontest' || c.name === 'showcontestresults' || /^(Call(Battle\w*|TrainerHill\w*|TrainerTower\w*|\w*Tent\w*)Func\w*|SetBattleTower\w*|StartSpecialBattle|ChooseBattleTower\w*|sub_8135\w*)$/.test(name(c))) || did.filter((c) => /^CallFrontier\w*Func/.test(name(c))).length > 4
        },
        puzzles: { ...PUZZLES, ...(familyName === 'ruby' ? OLDER : {}), gates: {} }, clearing: ((c) => c && { map: `MAP_${c.map.replace('.', '_')}`, steps: c.steps })(CLEARING[wide ? 'emerald' : familyName!]), trips: Object.fromEntries(Object.entries(TRIPS[wide ? 'emerald' : familyName!] ?? {}).map(([k, l]) => [k, l.map(([m, x, y]) => [`MAP_${m.replace('.', '_')}`, String(x), String(y)])])), safari: { balls: 30, steps: frlg ? 600 : 500 },
        start: starting && boy && girl ? starting : null,
      }
      if (!given.menus.size) note('Not found in this ROM', 'the menus people offer')
      /* Dolls have sprites; the rest is made of the tiles that every hideout shares. */
      const store = findDecor(bytes), hideout = [...places.values()].find((r) => r.grid.some((v) => r.p.look(v & 0x3ff)?.does === 'SECRET_BASE_PC')), known = new Map<number, string>()
      if (!store.length && !frlg) note('Not found in this ROM', 'furniture')
      const furniture = (c: string): string => {
        const n = num(c), d = store[n]
        if (!n || !d) return ''
        if (known.has(n)) return known.get(n)!
        const label = calm(d.name), key = items[toID(d.name)] ? `${toID(d.name)}decor` : toID(d.name)
        let who = d.rule === 4 ? characters[cast.get(d.tiles[0]) ?? ''] : undefined, how = {}
        const a = hideout && half(hideout.one, hideout.split, false), b = hideout && half(hideout.two, hideout.split, true), pic = !who && d.rule < 4 && a && b ? furniturePic(a, b, d.tiles, d.w, d.h, hideout.split) : null
        if (pic) {
          const image = `rom/furniture/${n}.png`, id = `${P}-decor${n}`
          files.set(image, pic)
          who = characters[id] = { id, name: label, image, frameW: d.w * 16 + (d.w % 2 ? 0 : 16), frameH: d.h * 16, layout: 'still', group: 'Furniture' }
          how = standing(d.rule, d.w, d.h)
        }
        known.set(n, who ? key : '')
        if (!who) { note('Furniture that couldn’t be drawn', label); return '' }
        items[key] = { id: key, name: label, desc: d.desc, pocket: 'items', price: d.price, icon: who.image, effect: { kind: 'decor', sprite: who.id, ...how } }
        return known.get(n)!
      }
      const t: MapTools = {
        cpp: new Cpp(), have: new Set(), files, bytes: async () => null, read: async () => '', note, trainers, tree: () => '', tick: async (d) => say('Reading the story', 0.94 + d * 0.02),
        species: (c) => (/\d$/.test(c) && !/^SPECIES_[A-Z]/.test(c) ? (monIds.get(num(c)) ?? '') : ([...monIds.values()].find((k) => toID(species[k]?.name ?? '') === spelled(c)) ?? '')),
        character: (c) => cast.get(/^OBJ_EVENT_GFX_\d+$/.test(c) ? num(c) : F.looks.indexOf(c.replace('OBJ_EVENT_GFX_', ''))) ?? '',
        move: (c) => moveIds.get(num(c)) ?? '', ...(wide ? {} : { tutor: (n: number) => moveIds.get(tutors?.moves[n] ?? 0) ?? '' }),
        spelled: (l, what) => (what ? Object.values(items) : [...moveIds.values()].map((id) => ({ id, name: moves[id]?.name ?? '' }))).find((x) => x.id === toID(l) || toID(x.name) === toID(l))?.id ?? '',
        item: (c) => (/^DECOR/.test(c) ? furniture(c) : /^ITEM_(?!N\d+$)[A-Z]/.test(c) ? (items[spelled(c)] ? spelled(c) : '') : itemId(num(c))),
        song: (c) => heard.id(/^\d+$/.test(c) ? Number(c) : F.songs.indexOf(c)),
      }
      const pack: StoryPack = { objects: {}, events: {}, switches: {}, variables: {}, on: [], badges: [] }
      for (const r of places.values()) for (const o of events(r, 0)) {
        const s = ptr(bytes, o + 16)
        if (s === null || !F.pictures.nurse.includes(bytes[o + 1])) continue
        for (const c of lines.all(s)) if (c.name === 'call') { const to = c.args[0] - 0x08000000; if ([...lines.all(to)].some((x) => x.name === 'yesnobox' || (x.name === 'callstd' && x.args[0] === 5))) lines.nurse.add(to); break }
      }
      // Others who are more than their script says, told by the routines or things in it.
      for (const r of places.values()) for (const o of events(r, 0)) {
        const s = ptr(bytes, o + 16)
        if (s === null) continue
        const own = [...lines.all(s)], uses = own.map((c) => (c.name === 'special' ? F.specials[c.args[0]] : c.name === 'specialvar' ? F.specials[c.args[1]] : '') ?? ''), checks = own.filter((c) => c.name === 'checkitem').map((c) => itemId(c.args[0]))
        const job = uses.some((u) => /GetCurrentMauvilleMan$/.test(u)) ? 'MauvilleOldMan' : uses.includes('Script_GetLilycoveLadyId') ? 'LilycoveLady' : uses.includes('CapeBrinkGetMoveToTeachLeadPokemon') ? 'StarterTutor' : ['redshard', 'yellowshard', 'blueshard', 'greenshard'].every((i) => checks.includes(i)) ? 'TreasureHunter' : ''
        if (job) lines.jobs.set(s, job)
      }
      const raw = new Map<string, StoryRaw>(), code2 = (b: number, n: number) => (b === 127 && n === 127 ? 'MAP_DYNAMIC' : `MAP_${b}_${n}`)
      for (const r of places.values()) {
        const key = `MAP_${r.key.replace('.', '_')}`, title = out[idOf(r.key)].name
        const j = {
          puzzle: calls.get(r.key)!.some((c) => c.name === 'initrotatingtilepuzzle' && c.args[0] === 1) ? 'TrickHouse' : '', id: key, title, layout: String(u16(bytes, r.header + 0x12)), connections: joins(out[idOf(r.key)]),
          object_events: events(r, 0).map((o) => {
            const look = bytes[o + 1], x = s16(bytes, o + 4), y = s16(bytes, o + 6), flag = u16(bytes, o + 20), known = looksLike(look)
            const varies = !wide && look >= 240 ? look - 240 : /^VAR_(\w)$/.test(known) ? parseInt(known.slice(4), 16) : -1
            return {
              type: bytes[o + 2] === 255 ? 'clone' : 'object', local_id: String(bytes[o]), graphics_id: varies >= 0 ? `OBJ_EVENT_GFX_VAR_${varies.toString(16).toUpperCase()}` : `OBJ_EVENT_GFX_${look}`, title: characters[cast.get(look) ?? '']?.name ?? 'Person', x, y,
              movement_type: `MOVEMENT_TYPE_${F.movements[bytes[o + 9]] ?? ''}`, trainer_type: u16(bytes, o + 12) > 3 && F.pictures.strength.includes(look) ? lines.flag(u16(bytes, o + 12)) : u16(bytes, o + 12) ? 'TRAINER_TYPE_NORMAL' : 'TRAINER_TYPE_NONE', trainer_sight_or_berry_tree_id: String(u16(bytes, o + 14)), script: lines.script(ptr(bytes, o + 16)), flag: flag ? lines.flag(flag) : '0',
            }
          }),
          warp_events: events(r, 1).map((o) => ({ x: s16(bytes, o), y: s16(bytes, o + 2), dest_warp_id: String(bytes[o + 5]), dest_map: code2(bytes[o + 7], bytes[o + 6]) })),
          coord_events: events(r, 2).flatMap((o): object[] => { const s = ptr(bytes, o + 12), v = u16(bytes, o + 6); if (s === null && v && v < 22) return [{ type: 'weather', x: u16(bytes, o), y: u16(bytes, o + 2), weather: v < 20 ? weather([0, 1, 2, 3, 4, 5, 6, 9, 7, 8, 11, 12][v] ?? 0) : v === 20 ? 'ROUTE119_CYCLE' : '' }]; return s === null || (v && v < 0x4000) ? [] : [{ type: 'trigger', x: u16(bytes, o), y: u16(bytes, o + 2), var: v ? lines.variable(v) : '', var_value: String(u16(bytes, o + 8)), script: lines.script(s) }] }),
          bg_events: events(r, 3).map((o) => ({ ...(bytes[o + 5] === 8 ? { type: 'secret_base', secret_base_id: String(u32(bytes, o + 8)), ...((b) => (b ? { base: { map: `MAP_${bank}_${b.map}`, x: b.x, y: b.y } } : {}))(bases[Math.floor(u32(bytes, o + 8) / 10)]) } : { type: bytes[o + 5] <= 4 ? 'sign' : 'other' }), x: u16(bytes, o), y: u16(bytes, o + 2), script: lines.script(bytes[o + 5] <= 4 ? ptr(bytes, o + 8) : null) })),
        }
        raw.set(key, { j, name: key, id: idOf(r.key), p: r.p, grid: r.grid, w: r.w, h: r.h, forms: forms.get(r.key)! })
        const KINDS = ['', 'ON_LOAD', 'ON_FRAME_TABLE', 'ON_TRANSITION', 'ON_WARP_INTO_MAP_TABLE', 'ON_RESUME', 'ON_DIVE_WARP', 'ON_RETURN_TO_FIELD']
        lines.put(`${key}_MapScripts`, heads.get(r.key)!.map((h) => { const l = h.rows ? `${key}_${KINDS[h.kind]}` : lines.script(h.at); if (h.rows) lines.put(l, [...h.rows.map(([v, n, s]) => `map_script_2 ${lines.variable(v)}, ${n}, ${lines.script(s)}`), '.2byte 0']); return `map_script MAP_SCRIPT_${KINDS[h.kind]}, ${l}` }))
      }
      const teller = await storyteller({ t, story: pack, shared: lines, raw, sheets, hidden: new Set([...flags].map((n) => lines.flag(n))), given })
      let n = 0
      for (const r of raw.values()) { if (++n % 20 === 0) await t.tick(n / raw.size); teller.map(r, out[r.id], lines.at(starts.get(r.id.slice(P.length + 4).replace('-', '.'))!)) }
      await teller.finish()
      unstick(pack.events)
      const id = (f: string) => `ex-${f.replace(/^FLAG_/, '').toLowerCase().replace(/_/g, '-')}`, frontier = familyName === 'emerald' && !wide
      if (frontier) phones(id)
      if (frontier) arena(id)
      return own(pack)

      // Everything from this ROM goes by the ROM's own name, so two of them can share a game.
      function own<X>(x: X): X { return JSON.parse(JSON.stringify(x).replace(/(?<!\\)"ex-(?=[a-z0-9])/g, `"${P}-`).replace(/\{(var|text|size):ex-/g, `{$1:${P}-`)) as X }

      function phones(id: (f: string) => string) {
        const calls = findCalls(bytes), known = (n: number) => !!pack.switches[id(lines.flag(n))]
        if (!calls.length) { note('Not found in this ROM', 'the people you can ring'); return }
        calls.forEach((c, k) => {
          const got = c.flag === 0xffff ? 'FLAG_SYS_POKENAV_GET' : lines.flag(c.flag), said: [string, string][] = []
          if (!pack.switches[id(got)]) return
          for (const [at, flag] of c.lines) {
            const text = lines.text(`T_${at.toString(16).toUpperCase()}`, false, () => '…'), always = flag === 0xffff || flag === c.flag
            // What comes after is about battles over again, which work in their own way here.
            if (flag === 0xfffe) { if (!said.length && text) said.push([text, '']); break }
            if (text && (always || known(flag))) said.push([text, always ? '' : id(lines.flag(flag))])
          }
          // Those listed without a name are named by the switch that lets you ring them.
          addCall(pack, String(k), calm(c.name) || /(?:ENABLE|REGISTERED)_([A-Z_]+?)(?:_MATCH_CALL|_POKENAV)?$/.exec(got)?.[1] || 'Someone', c.about, id(got), said, c.type === 4 ? (c.who ? girl : boy) : undefined)
        })
      }

      function arena(id: (f: string) => string) {
        /* Who stands at which counter, told by what their script sets first. */
        const desks: { r: Place; k: number; kind?: Kind; double?: boolean; stop?: string; shelf?: number; start: number }[] = []
        const value = (l: string[], v: string) => { const m = l.map((x) => new RegExp(`^setvar VAR_${v}, (\\d+)$`).exec(x)).find(Boolean); return m ? Number(m[1]) : -1 }
        for (const r of places.values()) events(r, 0).forEach((o, k) => {
          const s = ptr(bytes, o + 16)
          if (s === null) return
          const l = lines.find(lines.script(s))?.[0] ?? [], place = value(l, 'FRONTIER_FACILITY'), mode = value(l, 'FRONTIER_BATTLE_MODE'), clerk = value(l, 'TEMP_2')
          const uses = [...lines.all(s)].map((c) => (c.name === 'special' ? (F.specials[c.args[0]] ?? '') : '')), stop = uses.map((u) => /^Call(Slateport|Verdanturf|Fallarbor)Tent|^Call(Trainer)Hill/.exec(u)).find(Boolean)
          // Tents borrow the rules of the bigger places, so they're looked at first.
          if (stop) desks.push({ r, k, stop: stop[2] ? 'hill' : stop[1].toLowerCase(), start: s })
          else if (place >= 0 && place < 7 && (mode === 0 || mode === 1)) desks.push({ r, k, kind: KINDS[place], double: mode === 1, start: s })
          else if (clerk >= 0 && uses.includes('TakeFrontierBattlePoints')) desks.push({ r, k, shelf: clerk, start: s })
        })
        if (!desks.some((d) => d.kind)) return
        const moveName = (n: number) => (moves[moveIds.get(n) ?? '']?.name ?? Dex.moves.get(moveIds.get(n) ?? '').name).toLowerCase()
        const found = readRomFrontier(bytes, {
          species: (n) => monIds.get(n) ?? '', move: (n) => (n ? (moveIds.get(n) ?? '') : ''), held: (n) => { const it = itemId(n); return it && items[it] && Dex.items.get(it).exists && !items[it].effect?.kind.startsWith('ball') ? it : '' }, speciesName: name, moveName,
          pairs: new Set((T?.entries ?? []).map((e) => { const t = T!.read(e.id); return `${t.trainerClass}.${t.pic}` })),
        })
        if (!found) { note('Not found in this ROM', 'who fights in the Battle Frontier'); return }
        const made: Record<string, Trainer> = {}, job = (n: number) => calm(T!.classOptions?.find((c) => c.value === n)?.label ?? '').replace(/^Pkmn|^Pok[eé]mon/i, 'Pokémon'), everyone: string[] = []
        found.fighters.forEach((f, n) => {
          if (f.team.length < 3) return
          const key = `ex-frontier-${n}`, walk = cast.get(f.walk)
          made[key] = { id: key, name: calm(f.name), title: f.cls < 0 ? '' : job(f.cls), sprite: f.pic < 0 ? '' : portrait(f.pic), party: f.team, money: 0, before: f.before || "Let's battle!", defeat: f.defeat || 'I lost!', after: '', skill: n > 199 ? 'smart' : n > 79 ? 'normal' : 'easy', music: heard.against(f.cls) || heard.music.trainer || 'chip:trainer', ...(walk ? { walk } : {}) }
          everyone.push(key)
        })
        const heads = new Map<Kind, Head>()
        for (const [kind, h] of found.heads ?? []) {
          const e = T!.entries.find((x) => x.id === h.trainer), t = e && T!.read(e.id), flags = ['SILVER', 'GOLD'].map((m) => `FLAG_SYS_${kind.toUpperCase()}_${m}`), who = e?.name.trim().toUpperCase() ?? ''
          if (!e || !t || !who || flags.some((f) => !F.flags.includes(f.slice(5)))) continue
          heads.set(kind, { flags: flags.map(id) as [string, string], at: h.at, party: h.party, said: h.said, walk: person(who), leader: { id: '', name: calm(e.name), title: job(t.trainerClass), sprite: portrait(t.pic), party: [], money: 0, before: '', defeat: 'I lost!', after: '', skill: 'smart', music: heard.against(t.trainerClass) || heard.music.trainer || 'chip:trainer' } })
        }
        if (heads.size < 7) note('Not found in this ROM', 'some of the people in charge of the Battle Frontier')
        /* What each prize costs is said right where it's sold. */
        const shelves = new Map<string, [string, number][]>()
        for (const d of desks) if (d.shelf !== undefined) {
          const seen = new Set<string>(), todo = [lines.script(d.start)], stock: [string, number][] = []
          while (todo.length) {
            const l = todo.shift()!, body = seen.has(l) ? [] : (lines.find(l)?.[0] ?? []), cost = value(body, '0x8008'), what = value(body, '0x8009')
            seen.add(l)
            if (cost > 0 && what > 0) { const it = d.shelf < 2 ? furniture(`DECOR_N${what}`) : itemId(what); if (it && items[it] && !stock.some(([x]) => x === it)) stock.push([it, cost]); continue }
            for (const x of body) { const to = /^(?:goto|goto_if\w*) .*?(S_[0-9A-F]+)$/.exec(x)?.[1]; if (to) todo.push(to) }
          }
          if (stock.length) shelves.set(String(d.shelf), stock)
        }
        const gift = (x: string) => (items[x] ? x : '')
        // The maze is laid from sixteen small squares that nothing leads to.
        const small = new Map<string, Place[]>()
        for (const r of places.values()) if (r.w === 8 && r.h === 8 && !events(r, 1).length && events(r, 0).length > 4 && out[idOf(r.key)]) { const bank = r.key.split('.')[0]; small.set(bank, [...(small.get(bank) ?? []), r]) }
        const squares = [...small.values()].find((l) => l.length === 16) ?? [], mazes = squares.map((r) => idOf(r.key))
        mazes.forEach((m, i) => { out[m].name = `Battle Pyramid: piece ${i + 1}` })
        if (!mazes.length) note('Not found in this ROM', 'the floors of the Battle Pyramid')
        layFrontier({ trainers: made, variables: pack.variables, switches: pack.switches }, {
          everyone, heads, pieces: mazes, shelves, award: found.award, gifts: { slateport: gift('fullheal'), verdanturf: gift('nestball'), fallarbor: gift('hyperpotion'), hill: '' },
          desk: (d, make) => {
            const who = desks.filter((x) => ('kind' in d ? x.kind === d.kind && x.double === d.double : 'stop' in d ? x.stop === d.stop : x.shelf === Number(d.shelf)))
            for (const w of who) for (const l of [out[idOf(w.r.key)]?.objects, pack.objects[idOf(w.r.key)]]) { const o = l?.find((x) => x.id === `character${w.k + 1}`); if (o?.kind === 'character') { o.script = l === out[idOf(w.r.key)]?.objects ? own(make()) : make(); o.trainer = null; o.name = 'Attendant' } }
            return who.length > 0
          },
        })
        for (const t of Object.values(own(made))) trainers[t.id] = t
      }
    }
  }

  for (const m of Object.values(maps)) for (const l of wildLists(m)) for (let i = l.length; i--;) if (!species[l[i].species]) l.splice(i, 1)
  for (const t of Object.values(trainers)) for (const m of t.party) if (m.item && !items[m.item]) m.item = ''
  for (const w of g.warnings) note('The ROM reader said', w)

  await say('Finishing', 0.96)
  const screens = readRomArt(bytes, P, title, files, note)
  const pack: Pack = {
    ...(Object.keys(screens.art).length ? { art: screens.art, look: { scenes: screens.scenes } } : {}),
    format: 1, id: P, name: title, version: code || 'ROM', hash: await hashOf([['rom', bytes], ['reader', new TextEncoder().encode('5')]]), species, characters, trainers, items, ...(Object.keys(moves).length ? { moves } : {}), tilesets, maps, switches, ...(story ? { story } : {}), audio: heard.audio, music: heard.music,
    credits: [{ what: `Pokémon, characters, maps and music from the ROM “${title}”`, who: 'Its original creators' }, { what: 'Pokémon', who: 'Nintendo, Creatures Inc. and GAME FREAK inc. This is an unofficial fan project.' }],
    notes: [...notes].map(([k, v]) => `${k} (${v.size}): ${[...v].slice(0, 12).join(', ')}${v.size > 12 ? '…' : ''}`),
  }
  await say('Done', 1)
  return { pack, files }
}
const offer = (text: string, ...yes: Block[]): Block[] => [{ t: 'ask', text, yes, no: [{ t: 'say', text: 'Come back any time!' }] }]
export type { GameAdapter }
