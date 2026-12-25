import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { zipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import bundled from '../community/emerald-expansion.json'
import { concerns, faults, pixels, type Loaded } from '../scripts/expansion/compare'
import { inUse, newer, readApproved } from '../src/import/approved'
import { clean, Cpp, entries, fields } from '../src/import/cpp'
import { findRoot, importExpansion } from '../src/import/expansion'
import { addFromPack, emptyPack, everything, keep, leftovers, MINE, outdated, updateFromPack } from '../src/import/library'
import { openPack, savePack } from '../src/import/pack'
import { pngInfo, recolour } from '../src/import/png'
import { zipSource } from '../src/import/zip-source'
import { usedAssets } from '../src/engine/pack'
import { tinyProject } from './studio-fixture'

const enc = (s: string) => new TextEncoder().encode(s)
/** A made-up 16-colour picture; `ink` changes its pixels. */
function png(w: number, h: number, ink = 1): Uint8Array {
  const chunk = (t: string, d: Uint8Array) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, 'latin1'); b.set(d, 8); return b }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 4; head[9] = 3
  const raw = Buffer.alloc((w / 2 + 1) * h, (ink << 4) | ink); for (let y = 0; y < h; y++) raw[y * (w / 2 + 1)] = 0
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', new Uint8Array(48).map((_, i) => i * 5)), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]))
}
const pal = (first: string) => `JASC-PAL\r\n0100\r\n16\r\n${first}\r\n${'10 20 30\r\n'.repeat(15)}`

/** Invented creatures in the real project's file layout. */
function tree(over: Record<string, string | Uint8Array> = {}): Record<string, Uint8Array> {
  const files: Record<string, string | Uint8Array> = {
    'include/config/general.h': '#define GEN_3 2\n#define GEN_9 8\n#define GEN_LATEST GEN_9\n#define GEN_6 5',
    'include/config/pokemon.h': '#define P_UPDATED_TYPES GEN_LATEST // a note\n#define P_UPDATED_STATS GEN_LATEST\n#define P_LVL_UP_LEARNSETS GEN_LATEST\n#define P_GBA_STYLE FALSE',
    'include/constants/expansion.h': '#define EXPANSION_VERSION_MAJOR 1\n#define EXPANSION_VERSION_MINOR 2\n#define EXPANSION_VERSION_PATCH 3',
    'include/constants/pokedex.h': 'enum NationalDexOrder { NATIONAL_DEX_NONE, NATIONAL_DEX_SPROUT, NATIONAL_DEX_BLOOM, };',
    'include/constants/species.h': 'enum { SPECIES_NONE = 0, SPECIES_SPROUT = 1, SPECIES_BLOOM = 2, SPECIES_BLOOM_DUSK = 3, };',
    'src/data/pokemon/species_info/shared_dex_text.h': 'const u8 gBloomText[] = _("It blooms\\n" "at noon.");',
    'src/data/pokemon/species_info/gen_1_families.h': `
#if P_UPDATED_TYPES >= GEN_6
#define SPROUT_TYPES { TYPE_GRASS, TYPE_FAIRY }
#else
#define SPROUT_TYPES { TYPE_GRASS, TYPE_NORMAL }
#endif
    [SPECIES_SPROUT] =
    {
        .baseHP = 45, .baseAttack = 49, .baseDefense = 49, .baseSpeed = 45, .baseSpAttack = P_UPDATED_STATS >= GEN_6 ? 65 : 60, .baseSpDefense = 65,
        .types = SPROUT_TYPES, .catchRate = 45, .expYield = (P_UPDATED_STATS >= GEN_6) ? 64 : 50, .genderRatio = PERCENT_FEMALE(12.5), .growthRate = GROWTH_MEDIUM_SLOW,
        .abilities = { ABILITY_OVERGROW, ABILITY_NONE, ABILITY_CHLOROPHYLL }, .speciesName = _("Sprout"), .natDexNum = NATIONAL_DEX_SPROUT, .categoryName = _("Bud"), .height = 7, .weight = 69,
        .description = COMPOUND_STRING("Small, round\\n" "and green."),
        .frontPic = gMonFrontPic_Sprout, .backPic = gMonBackPic_Sprout, .palette = gMonPalette_Sprout, .shinyPalette = gMonShinyPalette_Sprout, .iconSprite = gMonIcon_Sprout,
        OVERWORLD(sPicTable_Sprout, SIZE_32x32, SHADOW_SIZE_M, TRACKS_FOOT, sAnimTable_Following, gOverworldPalette_Sprout, gShinyOverworldPalette_Sprout)
        .levelUpLearnset = sSproutLevelUpLearnset,
        .evolutions = EVOLUTION({EVO_LEVEL, 16, SPECIES_BLOOM}, {EVO_ITEM, ITEM_SUN_STONE, SPECIES_BLOOM_DUSK}),
    },
#define BLOOM_INFO(pic, extra) { .baseHP = 80, .baseAttack = 82, .baseDefense = 83, .baseSpeed = 80, .baseSpAttack = 100, .baseSpDefense = 100, .types = MON_TYPES(TYPE_GRASS), .catchRate = 45, .expYield = 200, \\
      .genderRatio = MON_GENDERLESS, .growthRate = GROWTH_SLOW, .abilities = { ABILITY_OVERGROW, ABILITY_NONE, ABILITY_NONE }, .speciesName = _("Bloom"), .natDexNum = NATIONAL_DEX_BLOOM, .height = 20, .weight = 1000, .description = gBloomText, \\
      .frontPic = gMonFrontPic_ ##pic, .backPic = gMonBackPic_ ##pic, .palette = gMonPalette_Sprout, .shinyPalette = gMonShinyPalette_Sprout, .iconSprite = gMonIcon_Sprout, .levelUpLearnset = sSproutLevelUpLearnset, extra }
    [SPECIES_BLOOM] = BLOOM_INFO(Sprout, .noFlip = TRUE),
    [SPECIES_BLOOM_DUSK] = BLOOM_INFO(Sprout, .noFlip = FALSE),`,
    'src/data/pokemon/level_up_learnsets/gen_9.h': '#define LEVEL_UP_MOVE(lvl, moveLearned) {.move = moveLearned, .level = lvl}\nstatic const struct LevelUpMove sSproutLevelUpLearnset[] = { LEVEL_UP_MOVE( 9, MOVE_VINE_WHIP), LEVEL_UP_MOVE( 1, MOVE_TACKLE), LEVEL_UP_MOVE( 5, MOVE_MADE_UP), LEVEL_UP_END };',
    'src/data/graphics/pokemon.h': `
const u32 gMonFrontPic_Sprout[] = INCGFX_U32("graphics/pokemon/sprout/anim_front.png", ".4bpp.smol");
const u32 gMonBackPic_Sprout[] = INCGFX_U32("graphics/pokemon/sprout/back.png", ".4bpp.smol");
const u16 gMonPalette_Sprout[] = INCGFX_U16("graphics/pokemon/sprout/normal.pal", ".gbapal");
const u16 gMonShinyPalette_Sprout[] = INCGFX_U16("graphics/pokemon/sprout/shiny.pal", ".gbapal");
const u8 gMonIcon_Sprout[] = INCGFX_U8("graphics/pokemon/sprout/icon.png", ".4bpp");
const u32 gObjectEventPic_Sprout[] = INCGFX_COMP("graphics/pokemon/sprout/overworld.png", ".4bpp");
const u16 gOverworldPalette_Sprout[] = INCGFX_U16("graphics/pokemon/sprout/normal.pal", ".gbapal");`,
    'src/data/graphics/trainers.h': 'const u32 gTrainerFrontPic_Hiker[] = INCGFX_U32("graphics/trainers/front_pics/hiker.png", ".4bpp.smol");\nconst u16 gTrainerPalette_Hiker[] = INCGFX_U16("graphics/trainers/front_pics/hiker.png", ".gbapal");',
    'src/data/graphics/items.h': 'const u32 gItemIcon_SunStone[] = INCGFX_U32("graphics/items/icons/sun_stone.png", ".4bpp.smol");\nconst u16 gItemIconPalette_SunStone[] = INCGFX_U16("graphics/items/icon_palettes/sun_stone.pal", ".gbapal");',
    'src/data/items.h': '#define ITEM_NAME(s) COMPOUND_STRING(s)\n[ITEM_SUN_STONE] = { .name = ITEM_NAME("Sun Stone"), .price = 3000, .description = COMPOUND_STRING("Warm\\n" "stone."), .iconPic = gItemIcon_SunStone, .iconPalette = gItemIconPalette_SunStone },',
    'src/data/trainers.party': '/*\nnotes\n*/\n=== TRAINER_NONE ===\nName:\n\n=== TRAINER_ROCKY_1 ===\nName: ROCKY\nClass: Hiker\nPic: Hiker\nAI: Basic Trainer\n\nSprout @ Oran Berry\nLevel: 12\nIVs: 1 HP\n- Tackle\n- Vine Whip\n\nBloom\nLevel: 14\n',
    'src/data/object_events/object_event_graphics.h': 'const u32 gObjectEventPic_Boy[] = INCGFX_U32("graphics/object_events/pics/people/boy.png", ".4bpp", "-mwidth 2 -mheight 4");',
    'src/data/object_events/object_event_pic_tables.h': 'static const struct SpriteFrameImage sPicTable_Boy[] = {\n overworld_ascending_frames(gObjectEventPic_Boy, 2, 4),\n};',
    '.all-contributorsrc': JSON.stringify({ contributors: [{ name: 'Ann', contributions: ['design'] }, { name: 'Bob', contributions: ['code'] }] }),
    'graphics/pokemon/sprout/anim_front.png': png(64, 128), 'graphics/pokemon/sprout/back.png': png(64, 64), 'graphics/pokemon/sprout/icon.png': png(32, 64), 'graphics/pokemon/sprout/overworld.png': png(192, 32),
    'graphics/pokemon/sprout/normal.pal': pal('1 2 3'), 'graphics/pokemon/sprout/shiny.pal': pal('9 9 9'), 'graphics/trainers/front_pics/hiker.png': png(64, 64), 'graphics/items/icons/sun_stone.png': png(24, 24), 'graphics/items/icon_palettes/sun_stone.pal': pal('0 0 0'),
    'graphics/object_events/pics/people/boy.png': png(144, 32), 'sound/ignored.wav': 'x', ...over,
  }
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [`pokeemerald-expansion-abc/${k}`, typeof v === 'string' ? enc(v) : v]))
}
const load = (over?: Record<string, string | Uint8Array>) => importExpansion(zipSource(zipSync(tree(over))))
const bumped = { 'include/constants/expansion.h': '#define EXPANSION_VERSION_MAJOR 1\n#define EXPANSION_VERSION_MINOR 3\n#define EXPANSION_VERSION_PATCH 0' }

describe('reading C sources', () => {
  it('follows conditions, macros and ternaries', () => {
    const c = new Cpp()
    const t = c.run('#define A 3\n#define PICK(x, ...) { .v = x ##_END, .n = __VA_ARGS__ }\n#if A > 2 && !defined(B)\n[K_ONE] = PICK(FOO, (A == 3) ? 7 : 8), // note\n#elif 1\n[K_BAD] = 1,\n#endif')
    const [[key, value], ...rest] = [...entries(t)]
    expect([key, rest.length]).toEqual(['K_ONE', 0])
    const f = fields(value)
    expect([c.name(f.get('v')), c.number(f.get('n')!)]).toEqual(['FOO_END', 7])
  })
  it('keeps comment marks that are inside strings', () => { expect(clean('a = "//no"; // yes')).toBe('a = "//no"; ') })
  it('does arithmetic with the usual precedence', () => { expect(new Cpp().number(['1', '+', '2', '*', '3', '-', '4', '/', '2'])).toBe(5) })
})

describe('emerald-expansion importer', () => {
  let x: Loaded
  beforeAll(async () => { x = await load() })
  it('reads a Pokémon with its config applied', () => {
    expect(x.pack.version).toBe('1.2.3')
    expect(x.pack.species.sprout).toMatchObject({
      name: 'Sprout', num: 1, types: ['Grass', 'Fairy'], stats: { hp: 45, atk: 49, def: 49, spa: 65, spd: 65, spe: 45 }, abilities: ['overgrow', '', 'chlorophyll'], expYield: 64, female: 12.5, growth: 'mediumSlow', height: 0.7, weight: 6.9,
      category: 'Bud', dex: 'Small, round and green.', learnset: [{ level: 1, move: 'tackle' }, { level: 9, move: 'vinewhip' }],
      evolutions: [{ method: 'level', level: 16, to: 'bloom' }, { method: 'item', item: 'sunstone', to: 'bloomdusk' }],
    })
    expect(x.pack.species.bloomdusk).toMatchObject({ name: 'Bloom', form: 'Dusk', female: null, dex: 'It blooms at noon.' })
  })
  it('says what it left out', () => { expect(x.pack.notes.join()).toContain('Made Up') })
  it('gives sprites their palettes, shinies and a see-through background', () => {
    const plte = (p: string) => { const b = x.files.get(p)!; const i = Buffer.from(b).indexOf('PLTE') + 4; return [...b.slice(i, i + 3)] }
    const s = x.pack.species.sprout.sprites
    expect([plte(s.front), plte(s.shinyFront!)]).toEqual([[1, 2, 3], [9, 9, 9]])
    expect(Buffer.from(x.files.get(s.front)!).includes('tRNS')).toBe(true)
    expect(pixels(recolour(png(64, 64, 0))).every((c) => c === 0)).toBe(true)
    expect(pngInfo(x.files.get(s.front)!)).toMatchObject({ w: 64, h: 128 })
  })
  it('reads characters, trainers and items', () => {
    expect(x.pack.characters['ex-boy']).toMatchObject({ layout: 'walk9', frameW: 16, frameH: 32 })
    expect(x.pack.characters['mon-sprout']).toMatchObject({ layout: 'pairs6', frameW: 32 })
    expect(x.pack.trainers['ex-rocky1']).toMatchObject({ name: 'Rocky', title: 'Hiker', party: [{ species: 'sprout', level: 12, moves: ['tackle', 'vinewhip'] }, { species: 'bloom', level: 14 }] })
    expect(x.pack.items.sunstone).toMatchObject({ name: 'Sun Stone', effect: { kind: 'evolve' } })
  })
  it('credits the project, its artists and everyone else', () => { expect(x.pack.credits.map((c) => c.who).join('|')).toMatch(/RHH.*\|Ann\|Ann, Bob\|/) })
  it('works the same from a folder, whatever it is inside', async () => {
    const t = tree(), files = Object.fromEntries(Object.entries(t).map(([k, v]) => [`Downloads/${k}`, v]))
    const y = await importExpansion({ list: () => Object.keys(files), read: async (p) => files[p] ?? null })
    expect(y.pack.hash).toBe(x.pack.hash)
  })
  it('explains a wrong folder', async () => {
    expect(findRoot(['photos/a.png'])).toBe(null)
    await expect(importExpansion({ list: () => ['photos/a.png'], read: async () => null })).rejects.toThrow(/doesn't look like/)
    expect(() => zipSource(enc('nope'))).toThrow(/couldn't be read/)
  })
})

describe('asset library', () => {
  let x: Loaded, y: Loaded
  beforeAll(async () => {
    x = await load()
    y = await load({ ...bumped, 'src/data/pokemon/species_info/gen_1_families.h': new TextDecoder().decode(tree()['pokeemerald-expansion-abc/src/data/pokemon/species_info/gen_1_families.h']).replace('.baseHP = 80', '.baseHP = 90') })
  })
  it('survives being saved', () => { const r = openPack(savePack(x.pack, x.files)); expect(r.pack).toEqual(x.pack); expect(r.files).toEqual(x.files) })
  it('adds what a pick needs, credits it, and exports only what is used', () => {
    const p = tinyProject(), r = addFromPack(p, x.pack, x.files, { trainers: ['ex-rocky1'] })
    expect(Object.keys(r.project.species)).toEqual(expect.arrayContaining(['leafling', 'sprout', 'bloom', 'bloomdusk']))
    expect(r.project.items.sunstone).toBeTruthy()
    expect(r.project.characters['ex-boy']).toBeUndefined()
    expect(r.project.credits.filter((c) => c.from === 'emerald-expansion')).toHaveLength(x.pack.credits.length)
    expect(p.species.sprout).toBeUndefined()
    const assets = new Map(r.files)
    expect(assets.has(r.project.species.sprout.sprites.front)).toBe(true)
    assets.set('packs/old/unused.png', new Uint8Array())
    expect(leftovers(r.project, assets)).toEqual(['packs/old/unused.png'])
    expect(usedAssets(r.project, assets).size).toBe(r.files.length)
  })
  it('never replaces something already in the game', () => {
    const p = tinyProject()
    p.species.sprout = { ...p.species.leafling, id: 'sprout', name: 'Mine' }
    const r = addFromPack(p, x.pack, x.files, everything(x.pack))
    expect(r.project.species.sprout.name).toBe('Mine')
    expect(r.kept).toEqual(['Mine'])
    // …not even by an update.
    expect(updateFromPack(r.project, y.pack, y.files).project.species.sprout.name).toBe('Mine')
  })
  it('updates only when asked, and leaves edits and deletions alone', () => {
    const p = addFromPack(tinyProject(), x.pack, x.files, everything(x.pack)).project
    expect(outdated(p, y.pack)).toBe(true)
    expect(p.species.bloom.stats.hp).toBe(80)
    p.species.bloomdusk = { ...p.species.bloomdusk, name: 'Duskbloom' }
    delete p.characters['ex-boy']
    const before = JSON.stringify(p), u = updateFromPack(p, y.pack, y.files)
    expect(JSON.stringify(p)).toBe(before)
    expect([u.changed, u.kept]).toEqual([['Bloom'], ['Duskbloom']])
    expect(u.project.species.bloom.stats.hp).toBe(90)
    expect(u.project.species.bloomdusk).toEqual(p.species.bloomdusk)
    expect(u.project.characters['ex-boy']).toBeUndefined()
    expect(outdated(u.project, y.pack)).toBe(false)
    expect(u.project.credits.filter((c) => c.from).map((c) => c.what).join()).toContain('1.3.0')
    // Old pictures keep their own paths, so undo still finds them.
    expect(u.project.species.sprout.sprites.front).not.toBe(p.species.sprout.sprites.front)
  })
  it('keeps your own things for other projects', () => {
    const p = tinyProject(), art = new Map([['pokemon/leafling/front.png', png(64, 64)], ['pokemon/thornling/front.png', png(64, 64, 2)]])
    const k = keep(p, art, emptyPack(MINE, 'My assets'), new Map(), 'species', 'leafling')
    k.pack.hash = 'ab'.repeat(32)
    const other = { ...tinyProject(), species: {}, moves: {} }, r = addFromPack(other, k.pack, k.files, { species: ['leafling'] })
    expect(Object.keys(r.project.species)).toEqual(['leafling', 'thornling'])
    expect(r.files).toHaveLength(2)
  })
})

describe('approving a version', () => {
  let x: Loaded
  beforeAll(async () => { x = await load() })
  const copy = (f: (l: Loaded) => void): Loaded => { const l = { pack: structuredClone(x.pack), files: new Map(x.files) }; f(l); return l }
  it('passes an unchanged version and small touch-ups', () => {
    expect(concerns(x, copy(() => {})).hold).toEqual([])
    const r = concerns(x, copy((l) => { l.pack.species.bloom.stats.hp += 5; l.files.set(l.pack.species.sprout.sprites.back, png(64, 64, 3)) }))
    expect(r.hold).toEqual([])
    expect(r.summary.join()).toMatch(/1 Pokémon with changed.*Bloom.*redrawn/)
  })
  it('holds back removals, big jumps and many changes', () => {
    expect(concerns(x, copy((l) => { delete l.pack.species.bloom })).hold.join()).toContain('1 Pokémon removed: Bloom')
    expect(concerns(x, copy((l) => { l.files.delete(l.pack.species.sprout.sprites.back) })).hold.join()).toContain('pictures removed')
    expect(concerns(x, copy((l) => { l.pack.species.bloom.stats.atk += 31 })).hold.join()).toContain('atk 82→113')
    const many = (n: number, bump: number): Loaded => ({ files: x.files, pack: { ...x.pack, species: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`s${i}`, { ...x.pack.species.sprout, stats: { ...x.pack.species.sprout.stats, hp: 45 + (i < n ? bump : 0) } }])) } })
    expect(concerns(many(0, 0), many(10, 5)).hold).toEqual([])
    expect(concerns(many(0, 0), many(11, 5)).hold).toHaveLength(1)
  })
  it('fails broken files', () => {
    const all = faults(copy((l) => { l.files.delete(l.pack.species.sprout.sprites.front); l.files.set(l.pack.species.sprout.sprites.icon!, png(16, 16)); l.pack.species.bloom.evolutions = [{ method: 'level', level: 5, to: 'gone' }]; l.files.set(l.pack.characters['ex-boy'].image, recolour(png(144, 32, 0))) })).join('\n')
    for (const w of ['Only 3 pokemon', 'Missing front picture', 'Wrong size for icon', 'Evolution leads nowhere', 'Empty character picture']) expect(all).toContain(w)
  })
  it('has a sound version file, and rolls back by changing one line', () => {
    const f = readApproved(bundled)!
    expect(inUse(f).version).toBe(f[f.use]!.version)
    const text = readFileSync('community/emerald-expansion.json', 'utf8')
    expect(inUse(readApproved(JSON.parse(text.replace('"use": "current"', '"use": "previous"')))!)).toEqual(f.previous)
    for (const bad of [null, {}, { ...f, use: 'x' }, { ...f, current: { ...f.current, commit: 'main' } }, { ...f, current: { ...f.current, sha256: '' } }, { ...f, use: 'previous', previous: null }]) expect(readApproved(bad)).toBe(null)
    expect([newer('1.10.0', '1.9.9'), newer('1.9.9', '1.10.0'), newer('1.2.3', '1.2.3')]).toEqual([true, false, false])
  })
})

describe('keeping other people’s assets out of the repository', () => {
  const tracked = existsSync('.git') ? execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n') : []
  it('tracks no pictures, sounds, archives or packs besides the starter art', () => {
    expect(tracked.filter((f) => /\.(png|gif|jpe?g|webp|bmp|pal|ogg|mp3|wav|mid|flac|zip|7z|gba|gbc?|nds|gamepack|gamestudio|pack|smol|4bpp)$/i.test(f) && !f.startsWith('src/starter/assets/'))).toEqual([])
  })
  it('uploads nothing from workflows except the website', () => {
    for (const f of readdirSync('.github/workflows')) {
      const text = readFileSync(`.github/workflows/${f}`, 'utf8')
      expect([...text.matchAll(/uses:\s*(\S*(?:upload|cache|release)\S*)/g)].map((m) => m[1]).filter((u) => !(f === 'ci.yml' && u.startsWith('actions/upload-pages-artifact@')))).toEqual([])
    }
  })
})
