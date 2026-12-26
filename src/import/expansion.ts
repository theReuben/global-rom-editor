/**
 * Reads a pokeemerald-expansion source tree: Pokémon with their sprites,
 * stats, moves and evolutions, plus characters, trainers and credits.
 * Field names and layouts were checked against the 1.18 sources.
 */
import { animFiles, readClips } from './anims'
import { without } from './gifts'
import { Dex } from '@pkmn/sim'
import { walkBlocks, wildLists, type Block } from '../engine/project'
import type { BattleForm, CharacterSprite, Credit, Evolution, EvolutionNeed, Growth, Item, Species, Trainer } from '../engine/project'
import { clean, Cpp, entries, enumValues, fields, parts, tokens, type Tok } from './cpp'
import { hashOf, type Pack, type PackFiles, type Source } from './pack'
import { readFrontier } from './frontier'
import { readMaps } from './maps'
import { readArt } from './screens'
import { furniturePic, standing, type Half } from './tiles'
import { NATURES } from '../engine/battle/formulas'
import { sourceCries } from './cries'
import { sourceMusic } from './music'
import { pngInfo, paletteOf, pixelsOf, readPal, recolour, writePng } from './png'

const MARK = 'src/data/pokemon/species_info/'
export const EXPANSION = 'emerald-expansion'

/** Everything the importer may read; lets ZIP reading skip the other 80%. */
export const wanted = (p: string) =>
  /^(charmap\.txt|graphics\/trainer_card\/(frlg\/)?badges\.png|src\/data\/(script_menu|safaris|trade|lilycove_lady|decoration\/(header|tiles))\.h|src\/(secret_base|starter_choose|battle_controllers|strings|rotating_gate|field_specials|pokenav_match_call_data|field_control_avatar|frontier_util|battle_tower|battle_tent|trainer_hill|seagallop|fonts|graphics|berry|pokemon|tileset_anims)\.c|sound\/(voice_groups|keysplit_tables|direct_sound_data|programmable_wave_data)\.inc|sound\/(voicegroups|programmable_wave_samples)\/|sound\/songs\/midi\/((mus|se)_\w+\.mid|midi\.cfg)$|sound\/direct_sound_samples\/(cries\/)?[^/]*\.wav$|include\/config\/.*\.h|include\/constants\/(expansion|species|pokedex|items|item_effects|metatile_behaviors|tms_hms|global|flags|flags_frlg|vars|vars_frlg|event_objects|metatile_labels|battle|party_menu|pokemon|field_weather|weather|trainers|script_menu|event_object_movement|daycare|battle_frontier|field_specials|seagallop|pokemon_size_record|easy_chat|tv)\.h|src\/data\/(battle_frontier\/battle_frontier_(trainers|trainer_mons|mons)\.h|pokemon\/trainer_class_lookups\.h|pokemon\/(species_info|level_up_learnsets)\/|graphics\/(pokemon|trainers|items)\.h|pokemon\/(item_effects\.h|form_change_tables\.h|all_learnables\.json|special_movesets\.json)|items\.h|(trainers(_frlg)?|battle_partners)\.party|wild_encounters\.json|heal_locations\.json|tilesets\/(graphics|headers|metatiles)\.h|object_events\/berry_tree_graphics_tables\.h|object_events\/object_event_(graphics|pic_tables|graphics_info|graphics_info_pointers)\.h)|data\/(layouts\/.*\.(bin|json)|maps\/[^/]+\/(map\.json|scripts\.inc)|(text|scripts)\/[^/]+\.inc|event_scripts\.s|tilesets\/.*\.(png|bin|pal))|\.all-contributorsrc|CREDITS\.md|graphics\/(pokemon|trainers|items|object_events\/(pics\/(people|misc|pokemon_old|dolls|cushions)|palettes))\/.*\.(png|pal)|src\/data\/(graphics\/)?battle_environment\.h|graphics\/battle_environment\/[^/]+\/([^/]+\.pal|tiles\.png|map\.bin)$|graphics\/text_window\/\d+\.png$|graphics\/fonts\/latin_\w+\.png$|graphics\/object_events\/pics\/berry_trees\/.*\.png$|graphics\/object_events\/pics\/misc\/(cuttable_tree|breakable_rock|pushable_boulder)(_frlg)?\.png)/.test(p) || animFiles(p)

/** Finds the project inside whatever folder or ZIP was chosen. */
export function findRoot(paths: string[]): string | null {
  const hit = paths.find((p) => p.includes(MARK))
  return hit === undefined ? null : hit.slice(0, hit.indexOf(MARK))
}

const toID = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const title = (s: string) => s.toLowerCase().replace(/(^|[\s_-])([a-z])/g, (_, a, b) => (a === '_' ? ' ' : a) + b.toUpperCase())
/** Names the simulator spells differently. */
const ALIAS: Record<string, string> = { asoneicerider: 'asoneglastrier', asoneshadowrider: 'asonespectrier' }
const GROWTH: Record<string, Growth> = { GROWTH_MEDIUM_FAST: 'mediumFast', GROWTH_ERRATIC: 'erratic', GROWTH_FLUCTUATING: 'fluctuating', GROWTH_MEDIUM_SLOW: 'mediumSlow', GROWTH_FAST: 'fast', GROWTH_SLOW: 'slow' }

export async function importExpansion(raw: Source, say: (text: string, done: number) => void = () => {}): Promise<{ pack: Pack; files: PackFiles }> {
  const root = findRoot(raw.list())
  if (root === null) throw new Error("This doesn't look like pokeemerald-expansion. Choose the whole folder, or the ZIP from its GitHub page.")
  const have = new Set(raw.list().filter((p) => p.startsWith(root)).map((p) => p.slice(root.length)))
  const used = new Map<string, Uint8Array>()
  const bytes = async (p: string) => {
    if (used.has(p)) return used.get(p)!
    const b = have.has(p) ? await raw.read(root + p) : null
    if (b) used.set(p, b)
    return b
  }
  const read = async (p: string) => { const b = await bytes(p); return b ? new TextDecoder().decode(b) : '' }
  const files: PackFiles = new Map()
  const notes = new Map<string, Set<string>>()
  const note = (kind: string, what: string) => { if (!notes.has(kind)) notes.set(kind, new Set()); notes.get(kind)!.add(what) }

  /* Settings and constants */
  say('Reading settings', 0)
  const cpp = new Cpp()
  cpp.define('TRUE', '1'); cpp.define('FALSE', '0')
  const configs = [...have].filter((p) => /^include\/config\/.*\.h$/.test(p)).sort((a, b) => Number(b.endsWith('/general.h')) - Number(a.endsWith('/general.h')) || (a < b ? -1 : 1))
  for (const f of configs) cpp.run(await read(f))
  const versionText = await read('include/constants/expansion.h')
  const ver = (k: string) => new RegExp(`EXPANSION_VERSION_${k}\\s+(\\d+)`).exec(versionText)?.[1]
  const version = ver('MAJOR') ? `${ver('MAJOR')}.${ver('MINOR')}.${ver('PATCH')}` : 'unknown'
  const dexNo = enumValues(cpp, cpp.run(await read('include/constants/pokedex.h')))
  // SPECIES_DEOXYS = SPECIES_DEOXYS_NORMAL and friends share a number.
  const speciesText = await read('include/constants/species.h')
  const numbers = enumValues(cpp, cpp.run(speciesText))
  const byNumber = new Map<number, string[]>()
  for (const [k, n] of numbers) if (k.startsWith('SPECIES_')) byNumber.set(n, [...(byNumber.get(n) ?? []), k])
  const defined = new Map([...clean(speciesText).matchAll(/#define\s+(SPECIES_\w+)\s+(SPECIES_\w+)/g)].map((m) => [m[1], m[2]]))

  /* Symbol → picture file */
  const pictures = new Map<string, { path: string; tiles?: [number, number] }>()
  const readGraphics = async (file: string) => {
    const t = cpp.run(await read(file))
    for (let i = 0; i < t.length; i++) {
      if (!/^INC(GFX|BIN)_/.test(t[i]) || t[i + 1] !== '(') continue
      let j = i
      while (j > 0 && t[j] !== '[') j--
      const args = parts(t.slice(i, i + 40)), first = args[0]?.[0]?.slice(1, -1)
      if (!first) continue
      // Older versions name the converted file; the picture has the same stem.
      const ext = /\.gbapal/.test(first) ? '.pal' : /\.(png|pal)$/.test(first) ? '' : '.png'
      let path = ext ? first.replace(/\.[^/]*$/, ext) : first
      if (!have.has(path) && path.endsWith('.pal') && have.has(path.replace(/\.pal$/, '.png'))) path = path.replace(/\.pal$/, '.png')
      const size = /-mwidth (\d+) -mheight (\d+)/.exec(args[2]?.[0] ?? '')
      pictures.set(t[j - 1], { path, tiles: size ? [Number(size[1]), Number(size[2])] : undefined })
    }
  }
  for (const f of ['pokemon', 'trainers', 'items']) await readGraphics(`src/data/graphics/${f}.h`)
  // FireRed's people are only compiled into FireRed builds, but its maps are always here.
  const kanto = cpp.macros.get('IS_FRLG')
  cpp.define('IS_FRLG', '1')
  await readGraphics('src/data/object_events/object_event_graphics.h')
  if (kanto) cpp.macros.set('IS_FRLG', kanto); else cpp.macros.delete('IS_FRLG')

  /** Copies a picture in, with the right palette, and returns its new path. */
  const take = async (symbol: string, to: string, paletteSymbol?: string): Promise<string | undefined> => {
    const src = pictures.get(symbol)?.path
    const b = src ? await bytes(src) : null
    if (!b || !pngInfo(b)) return undefined
    const pal = paletteSymbol ? pictures.get(paletteSymbol)?.path : undefined
    files.set(to, recolour(b, pal?.endsWith('.pal') ? readPal(await read(pal)) : undefined))
    return to
  }

  /* Pokémon */
  const strings = new Map<string, string>()
  const readStrings = (t: Tok[]) => { for (let i = 0; i + 4 < t.length; i++) if (isGlobal(t[i]) && t[i + 1] === '[' && t[i + 2] === ']' && t[i + 3] === '=') strings.set(t[i], cpp.text(t.slice(i + 4, t.indexOf(';', i)))) }
  readStrings(cpp.run(await read(`${MARK}shared_dex_text.h`)))
  const gen = Math.max(1, Math.min(9, cpp.number(['P_LVL_UP_LEARNSETS']) + 1))
  const learnsets = new Map<string, { level: number; move: string }[]>()
  const moveIds = new Map<string, string>()
  const moveId = (c: string) => {
    if (!moveIds.has(c)) { const id = toID(c.replace(/^MOVE_/, '')); const m = Dex.moves.get(id); if (!m.exists) note('Moves the battle engine doesn’t know', title(c.replace(/^MOVE_/, ''))); moveIds.set(c, m.exists ? m.id : '') }
    return moveIds.get(c)!
  }
  {
    const files2 = [`src/data/pokemon/level_up_learnsets/gen_${gen}.h`, 'src/data/pokemon/level_up_learnsets.h'].filter((f) => have.has(f))
    // Keep LEVEL_UP_MOVE(…) as written: it is easier to read than its expansion.
    const t = cpp.run((await read(files2[0] ?? '')).replace(/^\s*#define LEVEL_UP_.*$/gm, ''))
    for (let i = 0; i < t.length; i++) {
      if (!/LevelUpLearnset$/.test(t[i]) || t[i + 1] !== '[') continue
      const list: { level: number; move: string }[] = []
      const end = t.indexOf(';', i)
      for (let j = i; j < end; j++) if (t[j] === 'LEVEL_UP_MOVE') { const [lv, mv] = parts(t.slice(j, j + 12)); const move = moveId(mv[0]); if (move) list.push({ level: Math.max(1, cpp.number(lv)), move }) }
      learnsets.set(t[i], list.sort((a, b) => a.level - b.level))
      i = end
    }
  }

  const species: Record<string, Species> = {}, characters: Record<string, CharacterSprite> = {}
  const rows = new Map<string, Map<string, Tok[]>>()
  const infoFiles = [...have].filter((p) => new RegExp(`^${MARK}gen_\\d+_families\\.h$`).test(p)).sort()
  for (const f of infoFiles) {
    const t = cpp.run(await read(f))
    readStrings(t)
    for (const [k, v] of entries(t)) if (k.startsWith('SPECIES_')) {
      // Battle shapes are written straight in the table; OVERWORLD(…) is a helper macro.
      const row = fields(cpp.resolve(v)), ow = v.indexOf('OVERWORLD')
      if (ow >= 0) row.set('overworld', v.slice(ow, ow + 60))
      rows.set(k, row)
    }
  }
  const speciesId = (c: string) => {
    let k = c
    for (let i = 0; i < 4 && !rows.has(k) && defined.has(k); i++) k = defined.get(k)!
    if (!rows.has(k)) k = byNumber.get(numbers.get(k) ?? -1)?.find((x) => rows.has(x)) ?? k
    return rows.has(k) ? toID(k.replace('SPECIES_', '')) : ''
  }
  const abilityId = (c: string) => {
    const id = toID(c.replace(/^ABILITY_/, ''))
    if (!c || id === 'none') return ''
    const a = Dex.abilities.get(ALIAS[id] ?? id)
    if (!a.exists) note('Abilities the battle engine doesn’t know', title(c.replace(/^ABILITY_/, '')))
    return a.exists ? a.id : ''
  }
  const itemsUsed = new Map<string, 'evolve' | 'held' | 'found'>()
  // Some items go by two names: older ones (X Defend), and machines by number.
  const alias = new Map([...clean(await read('include/constants/items.h')).matchAll(/\b(ITEM_\w+)\s*=\s*(ITEM_\w+)\s*,/g)].map((m) => [m[1], m[2]]))
  for (const list of clean(await read('include/constants/tms_hms.h')).matchAll(/#define\s+FOREACH_([TH]M)\(F\)((?:\s*F\(\w+\))+)/g)) [...list[2].matchAll(/F\((\w+)\)/g)].forEach((m, i) => alias.set(`ITEM_${list[1]}${String(i + 1).padStart(2, '0')}`, `ITEM_${list[1]}_${m[1]}`))
  const same = (c: string) => alias.get(c) ?? c
  let done = 0
  const cryOf = await sourceCries({ files, read, bytes, note })
  for (const [key, f] of rows) {
    if (++done % 40 === 0) { say('Reading Pokémon', 0.05 + (done / rows.size) * 0.75); await pause() }
    const id = toID(key.replace('SPECIES_', '')), n = (k: string) => (f.has(k) ? cpp.number(f.get(k)!) : 0)
    if (key === 'SPECIES_NONE' || key === 'SPECIES_EGG' || !n('baseHP')) continue
    const dir = `expansion/pokemon/${id}`, sym = (k: string) => cpp.name(f.get(k))
    const front = await take(sym('frontPic'), `${dir}/front.png`, sym('palette'))
    const back = await take(sym('backPic'), `${dir}/back.png`, sym('palette'))
    if (!front) { note('Pokémon without a front picture', title(key.replace('SPECIES_', ''))); continue }
    const name = cpp.text(f.get('speciesName')).replace(/\{[^}]*\}/g, '') || title(key.replace('SPECIES_', ''))
    const types = [...new Set(parts(cpp.resolve(f.get('types') ?? [])).map((t) => title(cpp.name(t).replace('TYPE_', ''))))].filter(Boolean)
    const gender = f.get('genderRatio') ?? [], g0 = cpp.name(gender)
    const abilities = parts(cpp.resolve(f.get('abilities') ?? [])).map((a) => abilityId(cpp.name(a)))
    const desc = f.get('description') ?? []
    const learnset = learnsets.get(cpp.name(f.get('levelUpLearnset'))) ?? []
    if (!learnset.length) note('Pokémon without level-up moves', name)
    const num = dexNo.get(cpp.name(f.get('natDexNum'))) ?? 0
    const rest = key.replace('SPECIES_', '').split('_').slice(toID(name) === id ? 99 : 0).join(' ')
    const form = title(rest).replace(new RegExp(`^${name.replace(/[^A-Za-z0-9]+/g, '.?').replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === '.' || c === '?' ? c : '\\' + c))}\\s*`, 'i'), '').trim()
    const ow = parts(f.get('overworld')), owSym = cpp.name(ow[0]).replace('sPicTable_', 'gObjectEventPic_')
    const s: Species = {
      id, name, num, types: types.length ? types.slice(0, 2) : ['Normal'], ...(form && toID(form) !== id ? { form } : {}),
      stats: { hp: n('baseHP'), atk: n('baseAttack'), def: n('baseDefense'), spa: n('baseSpAttack'), spd: n('baseSpDefense'), spe: n('baseSpeed') },
      abilities: [abilities[0] ?? '', abilities[1] ?? '', abilities[2] ?? ''],
      catchRate: Math.max(1, n('catchRate')), expYield: Math.max(1, Math.round(n('expYield'))), growth: GROWTH[cpp.name(f.get('growthRate'))] ?? 'mediumFast',
      female: g0 === 'MON_GENDERLESS' ? null : g0 === 'MON_FEMALE' ? 100 : g0 === 'MON_MALE' ? 0 : g0 === 'PERCENT_FEMALE' ? cpp.number(parts(gender)[0]) : 50,
      height: n('height') / 10, weight: n('weight') / 10, category: cpp.text(f.get('categoryName')),
      dex: (cpp.text(desc) || strings.get(cpp.name(desc)) || '').replace(/-\n/g, '-').replace(/\s*\n\s*/g, ' ').trim(),
      learnset, evolutions: evolutions(f.get('evolutions')),
      sprites: { front, back: back ?? front, shinyFront: await take(sym('frontPic'), `${dir}/shiny-front.png`, sym('shinyPalette')), icon: await take(sym('iconSprite'), `${dir}/icon.png`) },
    }
    if (back) s.sprites.shinyBack = await take(sym('backPic'), `${dir}/shiny-back.png`, sym('shinyPalette'))
    const walk = await take(owSym, `${dir}/overworld.png`, cpp.name(ow[5]))
    if (walk) {
      const i = pngInfo(files.get(walk)!)!
      if (i.w >= i.h * 6) { s.sprites.overworld = walk; characters[`mon-${id}`] = { id: `mon-${id}`, name: form ? `${name} (${form})` : name, image: walk, frameW: i.h, frameH: i.h, layout: 'pairs6', group: 'Pokémon' } } else files.delete(walk)
    }
    const cry = await cryOf(cpp.name(f.get('cryId')))
    if (cry) s.cry = cry
    species[id] = s
  }

  function evolutions(t: Tok[] | undefined): Evolution[] {
    const out: Evolution[] = [], trades: Evolution[] = []
    const thing = (by: string, how: 'evolve' | 'held') => { const c = same(by); if (how === 'evolve' || !itemsUsed.has(c)) itemsUsed.set(c, how); return toID(c.replace('ITEM_', '')) }
    const words = (s: string) => title(s.replace(/^(TIME|ITEM|MOVE|SPECIES|TYPE|REGION|MAPSEC|MAP|WEATHER)_/, ''))
    for (const e of parts(t)) {
      const [how, arg, target, cond] = parts(e), to = target ? speciesId(cpp.name(target)) : '', kind = cpp.name(how)
      if (!to || kind === 'EVO_NONE') continue
      const needs: EvolutionNeed[] = [], odd: string[] = []
      for (const c of cond ? parts(cond) : []) {
        const [is, a, b] = parts(c), v = cpp.name(a), n = a ? cpp.number(a) : 0
        switch (cpp.name(is)) {
          case 'IF_TIME': case 'IF_NOT_TIME': needs.push({ k: 'time', is: v.replace('TIME_', '').toLowerCase() as 'day', ...(cpp.name(is) === 'IF_NOT_TIME' ? { not: true } : {}) }); break
          case 'IF_MIN_FRIENDSHIP': needs.push({ k: 'friendship' }); break
          case 'IF_HOLD_ITEM': needs.push({ k: 'hold', item: thing(v, 'held') }); break
          case 'IF_KNOWS_MOVE': { const m = moveId(v); if (m) needs.push({ k: 'move', move: m }); else odd.push(`knows ${words(v)}`); break }
          case 'IF_KNOWS_MOVE_TYPE': needs.push({ k: 'moveType', type: words(v) }); break
          case 'IF_GENDER': needs.push({ k: 'gender', is: v === 'MON_MALE' ? 'M' : 'F' }); break
          case 'IF_ATK_GT_DEF': needs.push({ k: 'stats', is: 'attack' }); break
          case 'IF_ATK_EQ_DEF': needs.push({ k: 'stats', is: 'equal' }); break
          case 'IF_ATK_LT_DEF': needs.push({ k: 'stats', is: 'defence' }); break
          case 'IF_SPECIES_IN_PARTY': case 'IF_TRADE_PARTNER_SPECIES': needs.push({ k: 'member', species: speciesId(v) }); break
          case 'IF_TYPE_IN_PARTY': needs.push({ k: 'memberType', type: words(v) }); break
          case 'IF_IN_MAP': case 'IF_IN_MAPSEC': case 'IF_REGION': needs.push({ k: 'map', map: '', hint: words(v) }); break
          // Our games have no regions, so "not in Alola" is always so.
          case 'IF_NOT_REGION': break
          case 'IF_AMPED_NATURE': needs.push({ k: 'nature', is: 'lively' }); break
          case 'IF_LOW_KEY_NATURE': needs.push({ k: 'nature', is: 'calm' }); break
          case 'IF_PID_MODULO_100_GT': needs.push({ k: 'chance', from: n + 1, to: 100 }); break
          case 'IF_PID_MODULO_100_EQ': needs.push({ k: 'chance', from: n, to: n + 1 }); break
          case 'IF_PID_UPPER_MODULO_10_GT': needs.push({ k: 'chance', from: (n + 1) * 10, to: 100 }); break
          case 'IF_PID_UPPER_MODULO_10_LT': needs.push({ k: 'chance', from: 0, to: n * 10 }); break
          case 'IF_BAG_ITEM_COUNT': needs.push({ k: 'bag', item: thing(v, 'held'), qty: b ? cpp.number(b) : 1 }); break
          case 'IF_MIN_OVERWORLD_STEPS': needs.push({ k: 'steps', steps: n }); break
          default: odd.push(parts(c).map((x) => words(x.join(' ').replace(/^IF_/, ''))).join(' '))
        }
      }
      const also = needs.length ? { needs } : {}, level = cpp.number(arg ?? [])
      if (!odd.length && kind === 'EVO_ITEM') out.push({ method: 'item', item: thing(cpp.name(arg), 'evolve'), to, ...also })
      else if (!odd.length && kind === 'EVO_TRADE') trades.push({ method: 'item', item: '', to, ...also })
      else if (!odd.length && kind === 'EVO_SPLIT_FROM_EVO') out.push({ method: 'extra', to, ...also })
      else if (!odd.length && (kind === 'EVO_LEVEL' || kind === 'EVO_LEVEL_BATTLE_ONLY')) out.push(level < 2 && needs.length === 1 && needs[0].k === 'friendship' ? { method: 'friendship', to } : { method: 'level', level: Math.max(1, level), to, ...also })
      else out.push({ method: 'other', to, ...(level > 1 && kind === 'EVO_LEVEL' ? { level } : {}), note: [kind === 'EVO_LEVEL' ? (level > 1 ? `Level ${level}` : 'Level up') : title(kind.replace('EVO_', '')), ...odd].join(', ') })
    }
    // There's no trading here. Most of these also have an item that does the same job; the rest get the Linking Cord.
    for (const e of trades) if (!out.some((x) => x.to === e.to && x.method !== 'other')) out.push({ ...e, item: thing('ITEM_LINKING_CORD', 'evolve') })
    return out
  }
  // Names such as SPECIES_CASTFORM that stand for a form.
  const aliases = new Map<string, string>()
  for (const k of [...defined.keys(), ...numbers.keys()]) if (k.startsWith('SPECIES_') && !rows.has(k)) { const id = speciesId(k); if (species[id]) aliases.set(toID(k.replace('SPECIES_', '')), id) }
  if (!Object.keys(species).length) throw new Error('No Pokémon could be read from this copy. It may be from a version this studio doesn’t support yet.')
  // Evolutions can only point at Pokémon that made it in.
  for (const s of Object.values(species)) s.evolutions = s.evolutions.filter((e) => species[e.to])

  /* Mega Evolution. Every form of a Pokémon points at the same table; only ordinary ones can change. */
  const changes = new Map([...clean(await read('src/data/pokemon/form_change_tables.h')).matchAll(/\bs(\w+)FormChangeTable\[\]\s*=\s*\{([\s\S]*?)\n\};/g)].map((m) => [`s${m[1]}FormChangeTable`, m[2]]))
  const megas = new Set<string>()
  for (const t of changes.values()) for (const m of t.matchAll(/(?:MEGA_EVOLUTION_\w+|ULTRA_BURST)\s*,\s*(SPECIES_\w+)/g)) megas.add(speciesId(m[1]))
  /* Every other change of form during a battle. */
  const battleForms = (s: Species, t: string) => {
    const lines = [...t.matchAll(/\{\s*FORM_CHANGE_(\w+)\s*,\s*(SPECIES_\w+)\s*(?:,([^}]*))?\}/g)].map((m) => ({ on: m[1], to: speciesId(m[2]), more: (m[3] ?? '').split(',').map((x) => x.trim()) }))
    const usual = lines.find((l) => l.on === 'END_BATTLE')?.to, out: BattleForm[] = []
    for (const { on, to, more } of lines) {
      if (!species[to] || to === s.id) continue
      const able = more.find((x) => x.startsWith('ABILITY_')), ability = able && abilityId(able), item = more.find((x) => x.startsWith('ITEM_'))
      // The simulator already plays this one out in full.
      if (ability === 'gulpmissile') continue
      const put = (f: Omit<BattleForm, 'to'>) => {
        const one = { to, ...f, ...(ability ? { ability } : {}) }, held = item && item !== 'ITEM_NONE' ? toID(item.replace('ITEM_', '')) : ''
        if (item === 'ITEM_NONE') return
        if (held) { if (!itemsUsed.has(item!)) itemsUsed.set(item!, 'held'); (one as BattleForm).item = held }
        if (!out.some((x) => JSON.stringify(x) === JSON.stringify(one))) out.push(one)
      }
      if (on === 'ITEM_HOLD' || on === 'BATTLE_PRIMAL_REVERSION') put({ when: 'start', keep: true })
      else if (on === 'BATTLE_SWITCH_IN' || (on === 'BEGIN_BATTLE' && usual && usual !== to)) put({ when: 'start', keep: true })
      else if (on === 'BATTLE_SWITCH_OUT' && usual && usual !== to) put({ when: 'out', keep: true })
      else if (on === 'BATTLE_GIGANTAMAX') put({ when: 'dynamax' })
      else if (on === 'BATTLE_TERASTALLIZATION') put({ when: 'tera', type: title(more[0].replace('TYPE_', '')), keep: true })
      else if (on === 'BATTLE_BOND') put({ when: 'win', keep: true })
      else if (on === 'BATTLE_TURN_END') put({ when: 'turn' })
      else if (on === 'BATTLE_AFTER_MOVE' || on === 'BATTLE_BEFORE_MOVE') put({ when: on === 'BATTLE_AFTER_MOVE' ? 'after' : 'move', move: moveId(more[0]) })
      else if (on === 'BATTLE_BEFORE_MOVE_CATEGORY') put({ when: 'attack' })
      else if (on === 'BATTLE_HP_PERCENT_TURN_END' || on === 'BATTLE_HP_PERCENT_SEND_OUT') put({ when: more[1] === 'HP_HIGHER_THAN' ? 'hpAbove' : 'hpBelow', percent: Number(more[2]) || 50, ...(Number(more[3]) ? { level: Number(more[3]) } : {}), ...(ability === 'powerconstruct' ? { keep: true } : {}) })
      else if (on === 'BATTLE_HIT_BY_MOVE_CATEGORY') {
        const hit = /SPECIAL/.test(more[1] ?? '') ? 'special' as const : 'physical' as const, twin = out.find((x) => x.when === 'hit' && x.to === to && x.hit && x.hit !== hit)
        if (twin) delete twin.hit
        else put({ when: 'hit', hit, blocks: true })
      } else if (on === 'BATTLE_WEATHER') {
        const sky = /~|NONE/.test(more[0]) ? undefined : /RAIN/.test(more[0]) ? 'rain' as const : /SUN/.test(more[0]) ? 'sun' as const : /SAND/.test(more[0]) ? 'sand' as const : /ICY|HAIL|SNOW/.test(more[0]) ? 'snow' as const : undefined
        if (sky) put({ when: 'weather', weather: sky })
      }
    }
    if (out.length) s.forms = out
  }
  for (const [key, f] of rows) {
    const s = species[speciesId(key)], t = changes.get(cpp.name(f.get('formChangeTable')))
    if (!s || !t || /_GMAX$/.test(key)) continue
    if (!megas.has(s.id)) battleForms(s, t)
    if (megas.has(s.id)) continue
    for (const m of t.matchAll(/FORM_CHANGE_BATTLE_(?:MEGA_EVOLUTION_|ULTRA_)(ITEM|MOVE|BURST)\s*,\s*(SPECIES_\w+)\s*,\s*(\w+)/g)) {
      const to = speciesId(m[2])
      if (!species[to] || to === s.id || s.mega?.some((x) => x.to === to)) continue
      if (m[1] === 'MOVE') { const move = moveId(m[3]); if (move) (s.mega ??= []).push({ to, move }); continue }
      itemsUsed.set(m[3], 'held')
      ;(s.mega ??= []).push({ to, item: toID(m[3].replace('ITEM_', '')) })
    }
  }

  /* What TMs can teach, the way make_teachables.py works it out */
  const machines = new Map<string, string>()
  for (const m of clean(await read('include/constants/tms_hms.h')).matchAll(/\bF\((\w+)\)/g)) if (!machines.has(m[1])) machines.set(m[1], moveId(`MOVE_${m[1]}`))
  const json = async (f: string) => { try { return JSON.parse(await read(f)) } catch { return null } }
  const learnable = await json('src/data/pokemon/all_learnables.json'), odd = await json('src/data/pokemon/special_movesets.json')
  if (learnable && machines.size) for (const [key, f] of rows) {
    const s = species[speciesId(key)]
    if (!s) continue
    const own = key.replace('SPECIES_', ''), via = cpp.name(f.get('teachableLearnset')).replace(/^s(\w+)TeachableLearnset$/, '$1').replace(/(?!^)([A-Z]+)/g, '_$1').toUpperCase()
    const known: string[] | undefined = learnable[own] ?? learnable[via], how = cpp.name(f.get('teachingType'))
    if (!known && how !== 'ALL_TEACHABLES') continue
    const list = new Set([...(known ?? []), ...(how === 'TM_ILLITERATE' ? [] : (odd?.universalMoves ?? []))])
    s.teach = [...machines].filter(([m, id]) => id && (how === 'ALL_TEACHABLES' ? !odd?.signatureTeachables?.includes(`MOVE_${m}`) : list.has(`MOVE_${m}`))).map(([, id]) => id)
  }

  /* Characters */
  say('Reading characters', 0.82)
  const tables = await read('src/data/object_events/object_event_pic_tables.h')
  for (const m of clean(tables).matchAll(/sPicTable_(\w+)\[\]\s*=\s*\{([\s\S]*?)\};/g)) {
    const pic = /(overworld_ascending_frames|overworld_frame)\((\w+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(m[2])
    const src = pic && pictures.get(pic[2])
    if (!pic || !src?.path.startsWith('graphics/object_events/pics/people/')) continue
    const b = await bytes(src.path), info = b && pngInfo(b)
    if (!b || !info) continue
    const frameW = Number(pic[3]) * 8, frameH = Number(pic[4]) * 8
    const order = pic[1] === 'overworld_frame' ? [...m[2].matchAll(/overworld_frame\(\w+\s*,\s*\d+\s*,\s*\d+\s*,\s*(\d+)\s*\)/g)].map((x) => Number(x[1])) : Array.from({ length: info.w / frameW }, (_, i) => i)
    // Standing: down, up, left. Special poses such as fishing are laid out differently.
    if (info.h !== frameH || order[0] !== 0 || order[1] !== 1 || order[2] !== 2) continue
    const walks = order.length >= 9 && order.slice(0, 9).every((x, i) => x === i)
    if (/(Bike(?!r)|Fishing|Surfing|Underwater|FieldMove|Decorating|Watering)/.test(m[1])) continue
    const stem = src.path.split('/').pop()!.replace('.png', ''), path = `expansion/characters/${src.path.slice('graphics/object_events/pics/people/'.length)}`
    const id = `ex-${toID(m[1])}`
    if (!files.has(path)) files.set(path, recolour(b))
    characters[id] = { id, name: title(m[1].replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/ Normal$/, '')) || title(stem), image: path, frameW, frameH, layout: walks ? 'walk9' : 'stand3', group: /Frlg$/.test(m[1]) || /_frlg\b/.test(src.path) ? 'FireRed' : 'Emerald' }
  }

  // Things in the way: the first picture of each is it standing there.
  for (const [sym, name] of [['CuttableTree', 'Small tree'], ['BreakableRock', 'Cracked rock'], ['PushableBoulder', 'Boulder']]) for (const v of ['', 'Frlg']) {
    const id = `ex-${toID(sym + v)}`, src = pictures.get(`gObjectEventPic_${sym}${v}`)?.path, b = src ? await bytes(src) : null, info = b && pngInfo(b)
    if (!b || !info || info.w % 16 || info.h !== 16) continue
    const path = `expansion/characters/${src!.split('/').pop()}`
    files.set(path, recolour(b))
    characters[id] = { id, name: v ? `${name} (Kanto)` : name, image: path, frameW: 16, frameH: 16, layout: 'still', group: 'Obstacles' }
  }

  // Everything else that stands about on maps: machines, boxes, legendary Pokémon.
  const about = clean(await read('src/data/object_events/object_event_graphics_info.h')), sizes = new Map([...about.matchAll(/ObjectEventGraphicsInfo_\w+\s*=\s*\{([^;]*?)\};/g)].map((m) => { const g = (k: string) => new RegExp(`\\.${k}\\s*=\\s*(\\w+)`).exec(m[1])?.[1] ?? ''; return [g('images'), { w: Number(g('width')), h: Number(g('height')), pal: g('paletteTag').replace('OBJ_EVENT_PAL_TAG_', '').toLowerCase() }] }))
  for (const m of clean(tables).matchAll(/sPicTable_(\w+)\[\]\s*=\s*\{([\s\S]*?)\};/g)) {
    const id = `ex-${toID(m[1])}`, one = /(overworld_ascending_frames|overworld_frame|obj_frame_tiles)\((\w+)(?:\s*,\s*\d+\s*,\s*\d+\s*,\s*(\d+))?/.exec(m[2]), path = one && pictures.get(one[2])?.path, size = sizes.get(`sPicTable_${m[1]}`)
    if (characters[id] || !path || !size?.w || !/^graphics\/object_events\/pics\/(misc|pokemon_old|dolls|cushions)\//.test(path)) continue
    const b = await bytes(path), info = b && pngInfo(b), n = info ? info.w / size.w : 0, pal = `graphics/object_events/palettes/${size.pal}.pal`
    if (!b || !info || info.h !== size.h || !Number.isInteger(n) || !n) continue
    const order = [...m[2].matchAll(/overworld_frame\(\w+\s*,\s*\d+\s*,\s*\d+\s*,\s*(\d+)\s*\)/g)].map((x) => Number(x[1])), layout = one[1] === 'overworld_ascending_frames' ? (n >= 9 ? 'walk9' : n >= 3 ? 'stand3' : 'still') : order.length >= 3 && order[0] === 0 && order[1] === 1 && order[2] === 2 ? 'stand3' : 'still'
    const to = `expansion/characters/things/${toID(m[1])}.png`
    files.set(to, recolour(b, have.has(pal) ? readPal(await read(pal)) : undefined))
    characters[id] = { id, name: title(m[1].replace(/Frlg$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2')), image: to, frameW: size.w, frameH: size.h, layout, ...(layout === 'still' && order[0] ? { still: order[0] } : {}), group: 'Things' }
  }

  // Some berries share a tree and only change its colours.
  const orchard = clean(await read('src/data/object_events/berry_tree_graphics_tables.h'))
  for (const m of clean(await read('src/berry.c')).matchAll(/\[BERRY_ID_(\w+)\]\s*=(?:(?!\[BERRY_ID_)[\s\S])*?berryTreePicTable\s*=\s*(\w+)\s*,\s*\.berryTreePaletteSlotTable\s*=\s*(\w+)/g)) {
    const berry = title(m[1]), body = new RegExp(`\\b${m[2]}\\[\\]\\s*=\\s*\\{([\\s\\S]*?)\\};`).exec(orchard)?.[1] ?? '', last = [...body.matchAll(/overworld_frame\((\w+)\s*,\s*2\s*,\s*4\s*,\s*(\d+)\)/g)].pop()
    const from = last && pictures.get(last[1])?.path, b = from ? await bytes(from) : null, info = b && pngInfo(b)
    if (!last || !b || !info || info.h !== 32 || info.w % 16) continue
    const slot = Number(new RegExp(`\\b${m[3]}\\[\\]\\s*=\\s*\\{([^}]*)\\}`).exec(orchard)?.[1].split(',').pop()), pal = `graphics/object_events/palettes/npc_${slot - 1}.pal`
    const id = `ex-berry${toID(berry)}`, path = `expansion/characters/berry-${toID(berry)}.png`
    files.set(path, recolour(b, have.has(pal) ? readPal(await read(pal)) : undefined))
    // The last picture has the berries on.
    characters[id] = { id, name: `${berry} Berry tree`, image: path, frameW: 16, frameH: 32, layout: 'still', still: Math.min(Number(last[2]), info.w / 16 - 1), group: 'Plants' }
  }

  /* Music, which trainers and maps ask for */
  say('Reading music', 0.86)
  const heard = await sourceMusic({ have, files, read, bytes, note, tick: async (d) => { say('Reading music', 0.86 + d * 0.02); await pause() } })

  /* Trainers */
  say('Reading trainers', 0.88)
  const portraitBySlug = new Map<string, string>()
  for (const [sym, { path }] of pictures) {
    if (!sym.startsWith('gTrainerFrontPic_') || sym.endsWith('_None')) continue
    const id = toID(sym.slice(17)), to = await take(sym, `expansion/trainers/${path.split('/').pop()}`, sym.replace('FrontPic', 'Palette'))
    if (!to) continue
    portraitBySlug.set(id, to)
    portraitBySlug.set(toID(path.split('/').pop()!.replace('.png', '')), to)
  }
  const trainers: Record<string, Trainer> = {}
  const nameToId = new Map(Object.values(species).map((s) => [toID(s.name) + toID(s.form ?? ''), s.id]))
  for (const s of Object.values(species)) if (!s.form) nameToId.set(toID(s.name), s.id)
  const spread = (text: string | undefined, rest: number) => {
    if (text === undefined) return undefined
    const out = { hp: rest, atk: rest, def: rest, spa: rest, spd: rest, spe: rest }
    for (const m of text.matchAll(/(\d+)\s*(HP|Atk|Def|SpA|SpD|Spe)\b/gi)) out[m[2].toLowerCase() as keyof typeof out] = Number(m[1])
    return out
  }
  const training = (lines: string[], sp: string): Partial<Trainer['party'][number]> => {
    const of = (k: string) => lines.find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1).trim(), nature = toID((of('Nature') ?? '').replace(/^NATURE_/, '')), own = of('Ability')
    const ability = own && abilityId(/^ABILITY_/.test(own) ? own : `ABILITY_${own.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`), ivs = spread(of('IVs'), 31), evs = spread(of('EVs'), 0)
    return { ...(ability && species[sp].abilities.includes(ability) ? { ability } : {}), ...(nature && NATURES[nature] ? { nature } : {}), ...(ivs ? { ivs } : {}), ...(evs ? { evs } : {}), ...(/^yes/i.test(of('Shiny') ?? '') ? { shiny: true } : {}), ...(of('Tera Type') ? { tera: title(of('Tera Type')!.trim()) } : {}), ...(of('Dynamax Level') || /^yes/i.test(of('Gigantamax') ?? '') ? { huge: true } : {}) }
  }
  for (const block of `${clean(await read('src/data/trainers.party'))}\n${clean(await read('src/data/trainers_frlg.party'))}\n${clean(await read('src/data/battle_partners.party'))}`.split(/^===\s*/m).slice(1)) {
    const key = /^(?:TRAINER_|(?=PARTNER_))(\w+)/.exec(block)?.[1]
    if (!key || /^(PARTNER_)?NONE$/.test(key) || trainers[`ex-${toID(key)}`]) continue
    const [head, ...mons] = block.slice(block.indexOf('\n') + 1).trim().split(/\n\s*\n/)
    const h = new Map(head.split('\n').map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] as [string, string] }))
    const party: Trainer['party'] = []
    for (const m of mons) {
      const lines = m.trim().split('\n').map((l) => l.trim()), top = /^(.*?)(?:\s*@\s*(.+))?$/.exec(lines[0])!
      const plain = top[1].replace(/\s*\((M|F)\)\s*$/, ''), inner = /\(([^)]+)\)\s*$/.exec(plain)?.[1] ?? plain
      const sp = inner.startsWith('SPECIES_') ? speciesId(inner) : (nameToId.get(toID(inner)) ?? (species[toID(inner)] ? toID(inner) : (aliases.get(toID(inner)) ?? '')))
      if (!sp) { note('Trainer Pokémon that weren’t found', inner); continue }
      const heldName = top[2]?.replace(/^ITEM_/, '') ?? '', held = toID(heldName)
      if (held) itemsUsed.set(`ITEM_${heldName.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`, itemsUsed.get(`ITEM_${heldName.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`) ?? 'held')
      party.push({ species: sp, level: Number(/^Level:\s*(\d+)/m.exec(m)?.[1] ?? 100), item: held, moves: lines.filter((l) => l.startsWith('- ')).map((l) => moveId(l.slice(2).startsWith('MOVE_') ? l.slice(2) : `MOVE_${l.slice(2)}`)).filter(Boolean).slice(0, 4), ...training(lines, sp) })
    }
    if (!party.length) continue
    const pic = h.get('Pic') ?? '', sprite = portraitBySlug.get(toID(pic)) ?? portraitBySlug.get(toID(pic.replace(/^RS /, 'Ruby Sapphire ')))
    if (!sprite) note('Trainer pictures that weren’t found', pic)
    const ai = h.get('AI') ?? ''
    const items = (h.get('Items') ?? '').split('/').map((x) => x.trim().replace(/^ITEM_/, '')).filter(Boolean)
    for (const x of items) { const c = `ITEM_${x.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`; if (!itemsUsed.has(c)) itemsUsed.set(c, 'found') }
    trainers[`ex-${toID(key)}`] = {
      ...(/yes|doubles/i.test(`${h.get('Double Battle') ?? ''}${h.get('Battle Type') ?? ''}`) ? { double: true } : {}), ...(items.length ? { items: items.map(toID) } : {}),
      id: `ex-${toID(key)}`, name: title(h.get('Name') ?? ''), title: title(h.get('Class') ?? '').replace(/^Pkmn/i, 'Pokémon'), sprite: sprite ?? '', party: party.slice(0, 6),
      money: party[party.length - 1].level * 40, before: "Let's battle!", defeat: 'I lost!', after: 'That was a good battle.', skill: /Smart|Ace|Predict/i.test(ai) ? 'smart' : /Basic|Check Bad/i.test(ai) ? 'normal' : 'easy', music: heard.against(`TRAINER_CLASS_${(h.get('Class') ?? '').toUpperCase().replace(/&/g, 'AND').replace(/[^A-Z0-9]+/g, '_')}`) || heard.music.trainer || 'chip:trainer',
    }
  }

  /* Maps */
  const looks = new Map([...clean(await read('src/data/object_events/object_event_graphics_info.h')).matchAll(/gObjectEventGraphicsInfo_(\w+)\s*=\s*\{[^;]*?\.images\s*=\s*sPicTable_(\w+)/g)].map((m) => [m[1], `ex-${toID(m[2])}`]))
  const cast = new Map([...clean(await read('src/data/object_events/object_event_graphics_info_pointers.h')).matchAll(/\[(OBJ_EVENT_GFX_\w+)\]\s*=\s*&gObjectEventGraphicsInfo_(\w+)/g)].map((m) => [m[1], looks.get(m[2]) ?? '']))
  const { art, scenes, byMap } = await readArt({ have, read, bytes, files })
  const cards = new Map<boolean, { px: { w: number; h: number; px: Uint8Array }; pal: number[][] } | null>()
  /** One badge from the strip on the trainer card. */
  const badge = async (n: number, kanto: boolean) => {
    const from = `graphics/trainer_card/${kanto ? 'frlg/' : ''}badges.png`, to = `expansion/badges/${kanto ? 'kanto-' : ''}${n}.png`
    if (!cards.has(kanto)) { const b = have.has(from) ? await bytes(from) : null, px = b && pixelsOf(b), pal = b && paletteOf(b); cards.set(kanto, px && pal ? { px, pal } : null) }
    const c = cards.get(kanto)
    if (!c || c.px.w < n * 16) return ''
    const out = new Uint8Array(256)
    for (let y = 0; y < 16; y++) out.set(c.px.px.subarray(y * c.px.w + (n - 1) * 16, y * c.px.w + n * 16), y * 16)
    files.set(to, writePng(16, 16, out, c.pal))
    return to
  }
  /* Furniture: dolls have sprites, and the rest is made of map tiles. */
  const furnish = new Map([...clean(await read('src/data/decoration/header.h')).matchAll(/\[(DECOR_\w+)\]\s*=\s*\{([\s\S]*?)\n {4}\}/g)].map((m) => [m[1], m[2]])), decor: Record<string, Item> = {}
  const made = new Map([...clean(await read('src/data/decoration/tiles.h')).matchAll(/DecorGfx_(\w+)\[\]\s*=\s*\{([^}]*)\}/g)].map((m) => [m[1], m[2]]))
  const labels = new Map([...(await read('include/constants/metatile_labels.h')).matchAll(/^#define\s+METATILE_SecretBase_(\w+)\s+(0x[\dA-Fa-f]+|\d+)/gm)].map((m) => [m[1], Number(m[2]) - 512]))
  const RULES = ['SOLID_FLOOR', 'PASS_FLOOR', 'BEHIND_FLOOR', 'NA_WALL']
  let base: [Half, Half] | null = null
  const furniture = (c: string): string => {
    const f = furnish.get(c), id = toID(c.replace('DECOR_', '')), from = made.get(/\.tiles\s*=\s*DecorGfx_(\w+)/.exec(f ?? '')?.[1] ?? '') ?? ''
    if (decor[id]) return id
    if (!f || c === 'DECOR_NONE') return ''
    const label = title(/name\s*=\s*_\("([^"]*)"\)/.exec(f)?.[1].toLowerCase().replace(/é/g, 'é') ?? id), rule = RULES.indexOf(/DECORPERM_(\w+)/.exec(f)?.[1] ?? '')
    let who = characters[cast.get(/OBJ_EVENT_GFX_\w+/.exec(from)?.[0] ?? '') ?? ''], how = {}
    if (!who && rule >= 0 && base) {
      const [w, h] = /DECORSHAPE_(\d)x(\d)/.exec(f)?.slice(1).map(Number) ?? [1, 1], list = [...from.matchAll(/DECOR_TILE\((\w+)\)/g)].map((m) => labels.get(m[1]) ?? -1)
      const pic = list.length === w * h && list.every((n) => n >= 0) ? furniturePic(base[0], base[1], list, w, h) : null
      if (pic) {
        const image = `expansion/furniture/${id}.png`
        files.set(image, pic)
        who = characters[`ex-decor-${id}`] = { id: `ex-decor-${id}`, name: label, image, frameW: w * 16 + (w % 2 ? 0 : 16), frameH: h * 16, layout: 'still', group: 'Furniture' }
        how = standing(rule, w, h)
      }
    }
    if (!who) { note('Furniture that couldn’t be drawn', label); return '' }
    decor[id] = { id, name: label, desc: [...(/COMPOUND_STRING\(([\s\S]*?)\)/.exec(f)?.[1] ?? '').matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('').replace(/\\n/g, ' '), pocket: 'items', price: Number(/price\s*=\s*(\d+)/.exec(f)?.[1] ?? 0), icon: who.image, effect: { kind: 'decor', sprite: who.id, ...how } }
    return id
  }
  const called = new Map([...clean(await read('include/constants/items.h')).matchAll(/\bITEM_[A-Z]\w+/g)].map((m) => [toID(m[0].slice(5)), m[0]]))
  const { maps, tilesets, switches, story } = await readMaps({
    badge, furnish: (a, b) => { base = [a, b] },
    scene: (c) => byMap[c],
    cpp, have, files, bytes, read, note, trainers, song: (s) => heard.id(s === 'MUS_ROUTE118' ? 'MUS_ROUTE119' : s), species: speciesId,
    tree: (berry) => (characters[`ex-berry${toID(berry)}`] ? `ex-berry${toID(berry)}` : ''),
    character: (c) => { const mon = /SPECIES\w*\((\w+)\)/.exec(c)?.[1], id = mon ? `mon-${speciesId(`SPECIES_${mon.replace('SPECIES_', '')}`)}` : (cast.get(c) ?? ''); return characters[id] ? id : '' },
    move: (c) => { const m = Dex.moves.get(c.replace(/^(FIELD_)?MOVE_/, '')); return m.exists ? m.id : '' },
    spelled: (l, what) => { if (!what) { const m = Dex.moves.get(l); return m.exists ? m.id : '' } const c = called.get(toID(l)); if (!c) return ''; const k = same(c); if (!itemsUsed.has(k)) itemsUsed.set(k, 'found'); return toID(k.slice(5)) },
    item: (by) => { if (by.startsWith('DECOR_')) return furniture(by); const c = same(by); if (!itemsUsed.has(c)) itemsUsed.set(c, 'found'); return toID(c.replace('ITEM_', '')) },
    tick: async (d) => { say('Reading maps', 0.89 + d * 0.06); await pause() },
  })

  await readFrontier({
    read, note, trainers, maps, title, species: speciesId, objects: story.objects, variables: story.variables, switches: story.switches,
    move: moveId, item: (c) => { const k = same(c); if (!itemsUsed.has(k)) itemsUsed.set(k, 'held'); return toID(k.replace('ITEM_', '')) },
    prize: (c) => { if (c.startsWith('DECOR_')) return furniture(c); const k = same(c); if (!itemsUsed.has(k)) itemsUsed.set(k, 'found'); return toID(k.replace('ITEM_', '')) },
    portrait: (s) => portraitBySlug.get(toID(s)) ?? '', character: (c) => { const id = cast.get(c) ?? ''; return characters[id] ? id : '' }, music: (c) => heard.against(c),
  })

  /* Items the above rely on */
  say('Reading items', 0.95)
  const raws = new Map([...(await read('src/data/pokemon/item_effects.h')).matchAll(/(gItemEffect_\w+)\[\d*\]\s*=\s*(\{[^;]*\});/g)].map((m) => [m[1], m[2]]))
  // items.h: X items go up two stages in newer rules.
  const boost = cpp.number(['B_X_ITEMS_BUFF']) >= 6 ? 2 : 1
  const effects = new Map([...clean(await read('src/data/pokemon/item_effects.h')).matchAll(/(gItemEffect_\w+)\[\d*\]\s*=\s*(\{[^;]*\});/g)].map((m) => [m[1], m[2]]))
  cpp.run((await read('include/constants/item_effects.h')).replace(/\(u8\)/g, ''))
  /** What using it does, from the flags in item_effects.h. */
  const medicine = (sym: string): Item['effect'] | null => {
    const body = effects.get(sym)
    if (!body) return null
    const at = new Map([...body.matchAll(/\[(\d)\]\s*=\s*([^,}]+)/g)].map((m) => [m[1], cpp.number(tokens(m[2]))])), [cure, act, hp] = [at.get('3') ?? 0, at.get('4') ?? 0, (at.get('6') ?? 0) & 255]
    const five = at.get('5') ?? 0, raw = at.get('6') ?? 0
    if (cure & 0x40) return { kind: 'level' }
    if (act & 0x20) return { kind: 'ppUp', times: 1 }
    if (five & 0x10) return { kind: 'ppUp', times: 3 }
    if (act & 8) return { kind: 'pp', amount: (raw & 0x7f) === 0x7f ? 99 : raw, all: !(act & 0x10) }
    if (raw === 10) { const stat = act & 1 ? 'hp' : act & 2 ? 'atk' : five & 1 ? 'def' : five & 2 ? 'spe' : five & 4 ? 'spd' : five & 8 ? 'spa' : null; if (stat) return { kind: 'train', stat } }
    const stat = /\[1\]\s*=\s*ITEM1_X_(\w+)/.exec(body)?.[1]
    if (stat) return { kind: 'boost', stat: ({ ATTACK: 'atk', DEFENSE: 'def', SPEED: 'spe', SPATK: 'spa', SPDEF: 'spd', ACCURACY: 'accuracy' } as const)[stat as 'ATTACK'] ?? 'atk', stages: boost }
    if (/DIRE_HIT/.test(raws.get(sym) ?? '')) return { kind: 'boost', stat: 'crit', stages: 1 }
    if (act & 0x40) return { kind: 'revive', percent: hp === 255 ? 100 : 50 }
    if (act & 4) return { kind: 'heal', hp: hp === 255 ? 9999 : hp, ...((cure & 0x3e) === 0x3e ? { cure: true } : {}) }
    const one = ({ 2: 'par', 4: 'frz', 8: 'brn', 16: 'psn', 32: 'slp' } as const)[cure as 2]
    return cure & 0x3e ? { kind: 'cure', status: one ?? 'all' } : null
  }
  // battle_script_commands.c: Great ×1.5, Ultra ×2, Master always.
  const BALLS: Record<string, number> = { greatball: 1.5, ultraball: 2, masterball: 255 }
  // Always worth having: rods, and what teaches the moves that open up the map.
  for (const k of ['BICYCLE', 'BIKE', 'MACH_BIKE', 'ACRO_BIKE', 'OLD_ROD', 'GOOD_ROD', 'SUPER_ROD', 'HM_SURF', 'HM_DIVE', 'HM_WATERFALL', 'HM_CUT', 'HM_ROCK_SMASH', 'HM_STRENGTH']) if (!itemsUsed.has(`ITEM_${k}`)) itemsUsed.set(`ITEM_${k}`, 'found')
  // So is every berry that grows.
  for (const m of clean(await read('src/berry.c')).matchAll(/\[BERRY_ID_(\w+)\]\s*=/g)) if (!itemsUsed.has(`ITEM_${m[1]}_BERRY`)) itemsUsed.set(`ITEM_${m[1]}_BERRY`, 'held')
  const stones = new Set(Object.values(species).flatMap((s) => s.mega?.map((m) => m.item) ?? []))
  /** What it does out in the world, from the function items.h names. */
  const outside = (k: string, f: Map<string, Tok[]>): Item['effect'] | null => {
    const use = cpp.name(f.get('fieldUseFunc')), n = Math.round(cpp.number(f.get('holdEffectParam') ?? []))
    const machine = /^ITEM_[TH]M_(\w+)$/.exec(k), move = machine && moveId(`MOVE_${machine[1]}`)
    if (move) return { kind: 'teach', move }
    if (/_Repel$/.test(use)) return { kind: 'repel', steps: n || 100 }
    if (/_Bike$/.test(use)) return { kind: 'bike' }
    if (/_EscapeRope$/.test(use)) return { kind: 'escape' }
    if (/_Itemfinder$/.test(use)) return { kind: 'finder' }
    if (/_Rod$/.test(use)) return { kind: 'rod', rod: k === 'ITEM_SUPER_ROD' ? 3 : k === 'ITEM_GOOD_ROD' ? 2 : 1 }
    const shard = /^ITEM_(\w+)_TERA_SHARD$/.exec(k)
    if (shard) return { kind: 'tera', type: title(shard[1]) }
    return cpp.name(f.get('battleUsage')) === 'EFFECT_ITEM_ESCAPE' ? { kind: 'flee' } : null
  }
  const items: Record<string, Item> = {}, carried = new Set(Object.values(trainers).flatMap((t) => t.party.map((m) => m.item)))
  for (const [k, v] of entries(cpp.run((await read('src/data/items.h')).replace(/^\s*#define ITEM_NAME.*$/gm, '')))) {
    const use = itemsUsed.get(k)
    if (!use) continue
    const f = fields(cpp.resolve(v)), id = toID(k.replace('ITEM_', ''))
    const out = stones.has(id) ? ({ kind: 'mega' } as const) : outside(k, f)
    if (out?.kind === 'teach') { f.set('iconPic', ['gItemIcon_TM']); f.set('iconPalette', [`gItemIconPalette_${Dex.moves.get(out.move).type}TMHM`]) }
    const icon = await take(cpp.name(f.get('iconPic')), `expansion/items/${id}.png`, cpp.name(f.get('iconPalette')))
    const real = Dex.items.get(id)
    if (use === 'held' && !real.exists && carried.has(id)) note('Held items the battle engine doesn’t know', title(id))
    items[id] = { id, name: (cpp.text(f.get('name')) || title(k.replace('ITEM_', ''))) + (out?.kind === 'teach' ? ` ${Dex.moves.get(out.move).name}` : ''), desc: cpp.text(f.get('description')).replace(/-\n/g, '-').replace(/\s*\n\s*/g, ' '), pocket: real.isPokeball ? 'balls' : cpp.name(f.get('pocket')) === 'POCKET_KEY_ITEMS' ? 'key' : 'items', price: Math.round(cpp.number(f.get('price') ?? [])), icon: icon ?? '', effect: out ? out : real.isPokeball ? { kind: 'ball', bonus: BALLS[id] ?? 1 } : use === 'evolve' ? { kind: 'evolve', ...(real.exists ? { as: id } : {}) } : (!real.exists && medicine(cpp.name(f.get('effect')))) || (real.exists ? { kind: 'held', as: id } : { kind: 'none' }) }
  }
  /* Berries can be planted and blended. */
  for (const m of clean(await read('src/berry.c')).matchAll(/\[BERRY_ID_(\w+)\]\s*=((?:(?!\[BERRY_ID_)[\s\S])*)/g)) {
    const it = items[`${toID(m[1])}berry`], n = (f: string) => Number(new RegExp(`\\.${f}\\s*=\\s*(\\d+)`).exec(m[2])?.[1] ?? 0)
    if (!it) continue
    const hours = [.../GROWTH_DURATION\(([^)]*)\)/.exec(m[2])?.[1].matchAll(/\d+/g) ?? []].map(Number), tree = `ex-berry${toID(m[1])}`
    // The oldest rules come first in each list.
    it.grows = { hours: hours[0] || 12, crop: Math.max(1, Number(/minYield\s*=\s*(?:YIELD_RATE\()?(\d+)/.exec(m[2])?.[1]) || 2), ...(characters[tree] ? { sprite: tree } : {}) }
    const flavour = { cool: n('spicy'), beauty: n('dry'), cute: n('sweet'), smart: n('bitter'), tough: n('sour') }
    if (Object.values(flavour).some(Boolean)) it.flavour = flavour
  }
  Object.assign(items, Object.fromEntries(Object.entries(decor).filter(([k]) => !items[k])))
  for (const t of Object.values(trainers)) for (const m of t.party) if (m.item && !items[m.item]) m.item = ''
  for (const s of Object.values(species)) for (const e of s.evolutions) if (e.item && !items[e.item]) { note('Evolution items that weren’t found', e.item); delete e.item; if (e.method === 'item') { e.method = 'other'; e.note = 'Needs an item' } }
  for (const s of Object.values(species)) for (const e of s.evolutions) if (e.needs?.some((n) => ((n.k === 'hold' || n.k === 'bag') && !items[n.item]) || (n.k === 'member' && !species[n.species]))) { note('Evolution conditions that couldn’t be matched', s.name); e.method = 'other' }

  // Leave out what couldn't be found rather than point at nothing.
  const sound = (l: Block[]) => { const out = without(l, (b) => (b.t === 'giveItem' || b.t === 'takeItem') && !items[b.item]); for (const b of walkBlocks(out)) if (b.t === 'shop') b.items = b.items.filter((i) => items[i]); return out }
  for (const l of Object.values(story.objects)) for (const o of l) if ('script' in o) o.script = sound(o.script)
  for (const e of Object.values(story.events)) e.script = sound(e.script)
  for (const m of Object.values(maps)) {
    m.objects = m.objects.filter((o) => o.kind !== 'item' || items[o.item])
    for (const o of m.objects) if ('script' in o) o.script = without(o.script, (b) => b.t === 'giveItem' && !items[b.item])
    for (const o of m.objects) if ('script' in o) for (const b of walkBlocks(o.script)) if (b.t === 'shop') b.items = b.items.filter((i) => items[i])
    for (const l of wildLists(m)) for (let i = l.length; i--;) if (!species[l[i].species]) l.splice(i, 1)
    if (!m.water?.list.length) delete m.water
    if (!m.fishing?.length) delete m.fishing
  }

  /* What moves look like */
  say('Watching every move', 0.9)
  const clips = await readClips({
    have, files, read, bytes, note, audio: heard.audio, tick: async (d) => { say('Watching every move', 0.9 + d * 0.07); await pause() },
    move: (c) => { const m = Dex.moves.get(toID(c.replace(/^MOVE_/, ''))); return m.exists && c !== 'MOVE_NONE' ? { id: m.id, name: m.name, charge: !!m.flags.charge } : null },
  })

  /* Credits */
  const people: { name: string; art: boolean }[] = []
  try { for (const c of JSON.parse(await read('.all-contributorsrc')).contributors) people.push({ name: c.name, art: c.contributions.includes('design') }) } catch {
    for (const m of (await read('CREDITS.md')).matchAll(/<sub><b>([^<]+)<\/b><\/sub>([\s\S]*?)<\/td>/g)) people.push({ name: m[1], art: /title="Design"/.test(m[2]) })
  }
  const artists = people.filter((p) => p.art).map((p) => p.name)
  const credits: Credit[] = [
    { what: `Pokémon, characters, trainers, maps and music from pokeemerald-expansion ${version}`, who: 'RHH (Rom Hacking Hideout)' },
    ...(artists.length ? [{ what: 'pokeemerald-expansion art and design', who: artists.join(', ') }] : []),
    ...(people.length ? [{ what: 'pokeemerald-expansion contributors', who: people.map((p) => p.name).join(', ') }] : []),
    { what: 'Pokémon', who: 'Nintendo, Creatures Inc. and GAME FREAK inc. This is an unofficial fan project.' },
  ]
  if (!people.length) note('Credits', 'The list of contributors was missing from this copy.')

  say('Finishing', 0.97)
  const shown = new Set<string>()
  JSON.stringify([species, characters, trainers, items, tilesets, heard.audio, art, story.badges, clips], (_, v) => { if (typeof v === 'string') shown.add(v); return v })
  for (const k of [...files.keys()]) if (!shown.has(k)) files.delete(k)
  const pack: Pack = {
    format: 1, id: EXPANSION, name: 'Emerald Expansion', version, hash: await hashOf(used), species, characters, trainers, items, tilesets, maps, switches, story, audio: heard.audio, music: heard.music, art, clips, look: { scenes }, credits,
    notes: [...notes].map(([k, v]) => `${k} (${v.size}): ${[...v].slice(0, 12).join(', ')}${v.size > 12 ? '…' : ''}`),
  }
  say('Done', 1)
  return { pack, files }
}
const isGlobal = (t: string) => /^[gs][A-Z]\w*$/.test(t)
/** Lets the window repaint during a long import. */
const pause = () => new Promise<void>((r) => setTimeout(r))
