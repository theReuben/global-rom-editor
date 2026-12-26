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
import { checkProject, kindAt } from '../src/engine/project'
import { tinyProject } from './studio-fixture'

const enc = (s: string) => new TextEncoder().encode(s)
/** A made-up 16-colour picture; `ink` changes its pixels. */
function png(w: number, h: number, ink = 1, blankFirst = false): Uint8Array {
  const chunk = (t: string, d: Uint8Array) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, 'latin1'); b.set(d, 8); return b }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 4; head[9] = 3
  const raw = Buffer.alloc((w / 2 + 1) * h, (ink << 4) | ink); for (let y = 0; y < h; y++) raw[y * (w / 2 + 1)] = 0
  if (blankFirst) for (let y = 0; y < 8; y++) raw.fill(0, y * (w / 2 + 1), y * (w / 2 + 1) + 5)
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', new Uint8Array(48).map((_, i) => i * 5)), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]))
}
const pal = (first: string) => `JASC-PAL\r\n0100\r\n16\r\n${first}\r\n${'10 20 30\r\n'.repeat(15)}`

const words16 = (...v: number[]) => new Uint8Array(Uint16Array.from(v).buffer)
/** An invented town of 4 × 3 with a shop, next to a meadow. */
function world(): Record<string, string | Uint8Array> {
  const T = (tile: number, pal = 0) => tile | (pal << 12), flat = (a: number, b = 0) => [a, a, a, a, b, b, b, b]
  const tiles = png(16, 16, 1, true), base = 'data/tilesets/primary/plain', more = 'data/tilesets/secondary/shop'
  // Blocks: 0 floor, 1 grass, 2 roof over people, 3 door, 4 ledge, 5 exit mat, 6 water. Tile 0 is see-through.
  const pals = (d: string) => Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`${d}/palettes/${String(i).padStart(2, '0')}.pal`, `JASC-PAL\r\n0100\r\n16\r\n${`${i} ${d === more ? 200 : 100} 7\r\n`.repeat(16)}`]))
  const list = (d: string) => Array.from({ length: 16 }, (_, i) => `INCGFX_U16("${d}/palettes/${String(i).padStart(2, '0')}.pal", ".gbapal")`).join(', ')
  const map = (o: object) => JSON.stringify({ connections: null, object_events: [], warp_events: [], coord_events: [], bg_events: [], ...o })
  const person = (o: object) => ({ graphics_id: 'OBJ_EVENT_GFX_BOY_1', movement_type: 'MOVEMENT_TYPE_FACE_LEFT', trainer_type: 'TRAINER_TYPE_NONE', trainer_sight_or_berry_tree_id: '0', flag: '0', elevation: 3, ...o })
  return {
    'include/constants/metatile_behaviors.h': 'enum { MB_NORMAL, MB_TALL_GRASS, MB_ANIMATED_DOOR, MB_JUMP_SOUTH, MB_SOUTH_ARROW_WARP, MB_OCEAN_WATER, };',
    'src/data/tilesets/graphics.h': `const u32 gTilesetTiles_Plain[] = INCGFX_U32("${base}/tiles.png", ".4bpp");\nconst u16 gTilesetPalettes_Plain[][16] = { ${list(base)} };\nconst u32 gTilesetTiles_Shop[] = INCGFX_U32("${more}/tiles.png", ".4bpp");\nconst u16 gTilesetPalettes_Shop[][16] = { ${list(more)} };`,
    'src/data/tilesets/metatiles.h': `const u16 gMetatiles_Plain[] = INCBIN_U16("${base}/metatiles.bin");\nconst u16 gMetatileAttributes_Plain[] = INCBIN_U16("${base}/metatile_attributes.bin");\nconst u16 gMetatiles_Shop[] = INCBIN_U16("${more}/metatiles.bin");\nconst u16 gMetatileAttributes_Shop[] = INCBIN_U16("${more}/metatile_attributes.bin");`,
    'src/data/tilesets/headers.h': ['Plain', 'Shop'].map((n) => `const struct Tileset gTileset_${n} = { .tiles = gTilesetTiles_${n}, .palettes = gTilesetPalettes_${n}, .metatiles = gMetatiles_${n}, .metatileAttributes = gMetatileAttributes_${n}, };`).join('\n'),
    [`${base}/tiles.png`]: tiles, [`${more}/tiles.png`]: tiles, ...pals(base), ...pals(more),
    [`${base}/metatiles.bin`]: words16(...flat(T(1)), ...flat(T(1, 1)), ...flat(T(1), T(2, 2)), ...flat(T(1, 3)), ...flat(T(1, 4)), ...flat(T(1, 5)), ...flat(T(2, 1))),
    // Behaviour in the low byte, layering in the top four bits.
    [`${base}/metatile_attributes.bin`]: words16(0x1000, 0x1001, 0x0000, 0x1002, 0x1003, 0x1004, 0x1005),
    [`${more}/metatiles.bin`]: words16(...flat(T(513, 6))), [`${more}/metatile_attributes.bin`]: words16(0x1000),
    'data/layouts/layouts.json': JSON.stringify({ layouts: [{ id: 'L_TOWN', width: 4, height: 3 }, { id: 'L_SHOP', width: 2, height: 2 }, { id: 'L_FIELD', width: 4, height: 2 }].map((l) => ({ ...l, primary_tileset: 'gTileset_Plain', secondary_tileset: 'gTileset_Shop', border_filepath: 'data/layouts/b.bin', blockdata_filepath: `data/layouts/${l.id}.bin`, layout_version: 'emerald' })) }),
    'data/layouts/b.bin': words16(2, 2, 2, 2),
    // 0xC00 marks a solid cell. The roof is solid twice and open once.
    'data/layouts/L_TOWN.bin': words16(2 | 0xc00, 3 | 0xc00, 2 | 0xc00, 0, 0, 0, 2, 0xc00, 4 | 0xc00, 6, 1, 512),
    'data/layouts/L_SHOP.bin': words16(512, 512, 5, 512), 'data/layouts/L_FIELD.bin': words16(1, 1, 1, 1, 1, 1, 1, 1),
    'data/maps/TinyTown/map.json': map({ id: 'MAP_TINY_TOWN', layout: 'L_TOWN', map_type: 'MAP_TYPE_TOWN', connections: [{ map: 'MAP_FIELD', offset: 1, direction: 'down' }], warp_events: [{ x: 1, y: 0, dest_map: 'MAP_TINY_TOWN_SHOP', dest_warp_id: '0' }],
      object_events: [person({ x: 0, y: 1, script: 'Town_Boy' }), person({ x: 1, y: 1, script: 'Town_Rocky', trainer_type: 'TRAINER_TYPE_NORMAL', trainer_sight_or_berry_tree_id: '3' }), person({ x: 2, y: 1, script: 'Town_Boy', flag: 'FLAG_LATER' }), person({ x: 3, y: 0, graphics_id: 'OBJ_EVENT_GFX_ITEM_BALL', trainer_sight_or_berry_tree_id: 'ITEM_TONIC', script: 'Common_EventScript_FindItem' })],
      bg_events: [{ type: 'sign', x: 3, y: 1, script: 'Town_Sign' }] }),
    'data/maps/TinyTown/scripts.inc': 'Town_Boy::\n\tlock\n\tgoto_if_set FLAG_DONE, Town_Late\n\tgoto_if_unset FLAG_DONE, Town_Early\n\tend\nTown_Late::\n\tmsgbox T_Late, MSGBOX_NPC\n\tend\nTown_Early::\n\tmsgbox T_Ask, MSGBOX_YESNO\n\tgoto_if_eq VAR_RESULT, NO, Town_No\n\tmsgbox T_Yes, MSGBOX_DEFAULT\n\tend\nTown_No::\n\tmsgbox T_No, MSGBOX_DEFAULT\n\tend\nTown_Rocky::\n\ttrainerbattle_single TRAINER_ROCKY_1, T_Go, T_Lost\n\tmsgbox T_After, MSGBOX_AUTOCLOSE\n\tend\nTown_Sign::\n\tmsgbox T_Sign, MSGBOX_SIGN\n\tend\nT_Late:\n\t.string "Late$"\nT_Ask:\n\t.string "Hi {PLAYER}!\\n"\n\t.string "All well?$"\nT_Yes:\n\t.string "Good.$"\nT_No:\n\t.string "Oh.$"\nT_Go:\n\t.string "Go!$"\nT_Lost:\n\t.string "Lost!$"\nT_After:\n\t.string "After.$"\nT_Sign:\n\t.string "TINY TOWN\\n"\n\t.string "Small.$"\n',
    'data/maps/TinyTown_Shop/map.json': map({ id: 'MAP_TINY_TOWN_SHOP', layout: 'L_SHOP', map_type: 'MAP_TYPE_INDOOR', warp_events: [{ x: 0, y: 1, dest_map: 'MAP_TINY_TOWN', dest_warp_id: '0' }], object_events: [person({ x: 1, y: 0, script: 'Shop_Clerk' }), person({ x: 0, y: 0, script: 'Shop_Giver' }), person({ x: 1, y: 1, movement_type: 'MOVEMENT_TYPE_INVISIBLE', script: 'Shop_Nap' })] }),
    'data/maps/TinyTown_Shop/scripts.inc': 'Shop_Clerk::\n\tpokemart Shop_List\n\tend\n\t.align 2\nShop_List:\n\t.2byte ITEM_TONIC\n\tpokemartlistend\nShop_Giver::\n\tgoto_if_set FLAG_GOT, Shop_Thanks\n\tmsgbox T_Here, MSGBOX_DEFAULT\n\tgiveitem ITEM_TM01, 2\n\tsetflag FLAG_GOT\n\tend\nShop_Thanks::\n\tmsgbox T_Thanks, MSGBOX_DEFAULT\n\tend\nShop_Nap::\n\tspecial HealPlayerParty\n\tend\nT_Here:\n\t.string "Here!$"\nT_Thanks:\n\t.string "Bye!$"\n',
    'data/maps/Field/map.json': map({ id: 'MAP_FIELD', battle_scene: 'MAP_BATTLE_SCENE_GYM', layout: 'L_FIELD', map_type: 'MAP_TYPE_ROUTE', object_events: [person({ x: 2, y: 0, graphics_id: 'OBJ_EVENT_GFX_CUTTABLE_TREE' }), person({ x: 0, y: 0, graphics_id: 'OBJ_EVENT_GFX_BERRY_TREE', trainer_sight_or_berry_tree_id: 'BERRY_TREE_ONE' }), person({ x: 1, y: 0, graphics_id: 'OBJ_EVENT_GFX_BERRY_TREE', trainer_sight_or_berry_tree_id: 'BERRY_TREE_BARE' })], connections: [{ map: 'MAP_TINY_TOWN', offset: -1, direction: 'up' }] }), 'data/maps/Field/scripts.inc': '',
    'data/scripts/new_game.inc': 'Reset::\n\tsetflag FLAG_LATER\n\tsetberrytree BERRY_TREE_ONE, BERRY_ID_ZING, BERRY_STAGE_BERRIES\n\tend\n',
    'src/data/graphics/battle_environment.h': ['Tiles', 'Tilemap', 'Palette'].map((k, i) => `const u32 gBattleEnvironment${k}_Meadow[] = INCGFX_U32("graphics/battle_environment/meadow/${['tiles.png', 'map.bin', 'palette.pal'][i]}", ".x");`).join('\n'),
    'src/data/battle_environment.h': 'const struct BattleEnvironment gBattleEnvironmentInfo[BATTLE_ENVIRONMENT_COUNT] =\n{\n    [BATTLE_ENVIRONMENT_GRASS] =\n    {\n        .name = _("Meadow"),\n        .background = ENVIRONMENT_BACKGROUND(Meadow),\n        .palette = gBattleEnvironmentPalette_Meadow,\n    },\n};\nx[] = { {MAP_BATTLE_SCENE_GYM, BATTLE_ENVIRONMENT_GRASS}, };',
    'graphics/battle_environment/meadow/tiles.png': png(128, 128), 'graphics/battle_environment/meadow/map.bin': new Uint8Array(4096).map((_, i) => (i % 2 ? 0x30 : 0)), 'graphics/battle_environment/meadow/palette.pal': `JASC-PAL\n0100\n48\n${Array.from({ length: 48 }, (_, i) => `${i} 7 9`).join('\n')}\n`,
    'graphics/text_window/1.png': png(24, 24),
    'charmap.txt': `' ' = 00\n${[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'].map((c, i) => `'${c}' = ${(i + 1).toString(16).toUpperCase().padStart(2, '0')}`).join('\n')}\n'あ' = 01\n`,
    'src/fonts.c': `const u16 gFontPlainLatinGlyphs[] = INCGFX_U16("graphics/fonts/latin_plain.png", ".latfont");\nconst u8 gFontPlainLatinGlyphWidths[] = { ${Array(256).fill(6).join(', ')} };`, 'graphics/fonts/latin_plain.png': png(256, 512),
    'src/berry.c': 'const struct BerryInfo gBerries[] = { [BERRY_ID_ZING] = { .berryTreePicTable = gPicTable_ZingBerryTree, .berryTreePaletteSlotTable = gBerryTreePaletteSlotTable_Zing, }, };',
    'src/data/object_events/berry_tree_graphics_tables.h': 'const struct SpriteFrameImage gPicTable_ZingBerryTree[] = {\n overworld_frame(gObjectEventPic_Dirt, 2, 2, 0),\n overworld_frame(gObjectEventPic_ZingBerryTree, 2, 4, 0),\n overworld_frame(gObjectEventPic_ZingBerryTree, 2, 4, 5),\n};\nconst u8 gBerryTreePaletteSlotTable_Zing[] = {3, 4, 4};',
    'graphics/object_events/pics/berry_trees/zing.png': png(96, 32),
    'src/data/wild_encounters.json': JSON.stringify({ wild_encounter_groups: [{ for_maps: true, fields: [{ type: 'land_mons', encounter_rates: [70, 20, 10] }, { type: 'water_mons', encounter_rates: [100] }, { type: 'fishing_mons', encounter_rates: [100, 100], groups: { old_rod: [0], good_rod: [1], super_rod: [] } }], encounters: [{ map: 'MAP_FIELD', land_mons: { encounter_rate: 18, mons: [{ min_level: 2, max_level: 3, species: 'SPECIES_SPROUT' }, { min_level: 5, max_level: 5, species: 'SPECIES_BLOOM' }, { min_level: 4, max_level: 4, species: 'SPECIES_SPROUT' }] }, water_mons: { encounter_rate: 4, mons: [{ min_level: 7, max_level: 9, species: 'SPECIES_BLOOM' }] }, fishing_mons: { encounter_rate: 30, mons: [{ min_level: 3, max_level: 3, species: 'SPECIES_SPROUT' }, { min_level: 6, max_level: 6, species: 'SPECIES_BLOOM' }] } }] }] }),
    'src/data/object_events/object_event_graphics_info.h': 'const struct ObjectEventGraphicsInfo gObjectEventGraphicsInfo_Boy1 = { .images = sPicTable_Boy, };\nconst struct ObjectEventGraphicsInfo gObjectEventGraphicsInfo_CuttableTree = { .images = sPicTable_CuttableTree, };', 'src/data/object_events/object_event_graphics_info_pointers.h': 'x[] = { [OBJ_EVENT_GFX_BOY_1] = &gObjectEventGraphicsInfo_Boy1, [OBJ_EVENT_GFX_CUTTABLE_TREE] = &gObjectEventGraphicsInfo_CuttableTree, };',
    'src/data/pokemon/form_change_tables.h': 'static const struct FormChange sBloomFormChangeTable[] =\n{\n    {FORM_CHANGE_BATTLE_MEGA_EVOLUTION_ITEM, SPECIES_BLOOM_DUSK, ITEM_BLOOMITE},\n    {FORM_CHANGE_BATTLE_WEATHER, SPECIES_SPROUT, B_WEATHER_RAIN},\n    {FORM_CHANGE_BATTLE_WEATHER, SPECIES_BLOOM, B_WEATHER_NONE},\n    {FORM_CHANGE_BATTLE_HP_PERCENT_TURN_END, SPECIES_SPROUT, ABILITY_OVERGROW, HP_LOWER_EQ_THAN, 40, 20},\n    {FORM_CHANGE_TERMINATOR},\n};',
    'include/constants/tms_hms.h': '#define FOREACH_TM(F) \\\n    F(ICE_BEAM) \\\n    F(RETURN) \\\n    F(RELIC_SONG)\n#define FOREACH_HM(F) \\\n    F(CUT)',
    'src/data/pokemon/all_learnables.json': JSON.stringify({ SPROUT: ['MOVE_CUT', 'MOVE_TACKLE'], BLOOM: ['MOVE_ICE_BEAM', 'MOVE_RELIC_SONG'], BLOOM_DUSK: ['MOVE_CUT'] }), 'src/data/pokemon/special_movesets.json': JSON.stringify({ universalMoves: ['MOVE_RETURN'], signatureTeachables: ['MOVE_RELIC_SONG'] }),
    'graphics/object_events/pics/misc/cuttable_tree.png': png(64, 16),
    'include/constants/item_effects.h': '#define ITEM4_HEAL_HP 0x4\n#define ITEM6_HEAL_HP_FULL ((u8) -1)', 'src/data/pokemon/item_effects.h': 'const u8 gItemEffect_Tonic[7] = { [4] = ITEM4_HEAL_HP, [6] = 25, // HP\n};',
  }
}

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
#define BLOOM_INFO(pic, ...) { .baseHP = 80, .baseAttack = 82, .baseDefense = 83, .baseSpeed = 80, .baseSpAttack = 100, .baseSpDefense = 100, .types = MON_TYPES(TYPE_GRASS), .catchRate = 45, .expYield = 200, \\
      .genderRatio = MON_GENDERLESS, .growthRate = GROWTH_SLOW, .abilities = { ABILITY_OVERGROW, ABILITY_NONE, ABILITY_NONE }, .speciesName = _("Bloom"), .natDexNum = NATIONAL_DEX_BLOOM, .height = 20, .weight = 1000, .description = gBloomText, \\
      .frontPic = gMonFrontPic_ ##pic, .backPic = gMonBackPic_ ##pic, .palette = gMonPalette_Sprout, .shinyPalette = gMonShinyPalette_Sprout, .iconSprite = gMonIcon_Sprout, .levelUpLearnset = sSproutLevelUpLearnset, __VA_ARGS__ }
    [SPECIES_BLOOM] = BLOOM_INFO(Sprout, .noFlip = TRUE, .formChangeTable = sBloomFormChangeTable),
    [SPECIES_BLOOM_DUSK] = BLOOM_INFO(Sprout, .noFlip = FALSE, .formChangeTable = sBloomFormChangeTable),`,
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
    'src/data/items.h': '#define ITEM_NAME(s) COMPOUND_STRING(s)\n[ITEM_SUN_STONE] = { .name = ITEM_NAME("Sun Stone"), .price = 3000, .description = COMPOUND_STRING("Warm\\n" "stone."), .iconPic = gItemIcon_SunStone, .iconPalette = gItemIconPalette_SunStone },\n[ITEM_ZING_BERRY] = { .name = ITEM_NAME("Zing Berry"), .price = 20, .description = COMPOUND_STRING("Sharp.") },\n[ITEM_TONIC] = { .name = ITEM_NAME("Tonic"), .price = 100, .description = COMPOUND_STRING("Fizzy."), .effect = gItemEffect_Tonic },\n[ITEM_BLOOMITE] = { .name = ITEM_NAME("Bloomite"), .price = 0, .description = COMPOUND_STRING("Glows.") },\n[ITEM_TM_ICE_BEAM] = { .name = ITEM_NAME("TM01"), .price = 10, .description = COMPOUND_STRING("Cold."), .fieldUseFunc = ItemUseOutOfBattle_TMHM },\n[ITEM_HM_CUT] = { .name = ITEM_NAME("HM01"), .price = 0, .description = COMPOUND_STRING("Cuts."), .fieldUseFunc = ItemUseOutOfBattle_TMHM },\n[ITEM_GOOD_ROD] = { .name = ITEM_NAME("Good Rod"), .price = 0, .description = COMPOUND_STRING("Fish."), .fieldUseFunc = ItemUseOutOfBattle_Rod },',
    'src/data/trainers.party': '/*\nnotes\n*/\n=== TRAINER_NONE ===\nName:\n\n=== TRAINER_ROCKY_1 ===\nName: ROCKY\nClass: Hiker\nPic: Hiker\nAI: Basic Trainer\n\nSprout @ Oran Berry\nLevel: 12\nIVs: 1 HP\n- Tackle\n- Vine Whip\n\nBloom\nLevel: 14\n',
    'src/data/object_events/object_event_graphics.h': '#if IS_FRLG\nconst u32 gObjectEventPic_Boy[] = INCGFX_U32("graphics/object_events/pics/people/boy.png", ".4bpp", "-mwidth 2 -mheight 4");\n#endif\nconst u32 gObjectEventPic_CuttableTree[] = INCGFX_U32("graphics/object_events/pics/misc/cuttable_tree.png", ".4bpp", "-mwidth 2 -mheight 2");\nconst u32 gObjectEventPic_ZingBerryTree[] = INCGFX_U32("graphics/object_events/pics/berry_trees/zing.png", ".4bpp", "-mwidth 2 -mheight 4");',
    'src/data/object_events/object_event_pic_tables.h': 'static const struct SpriteFrameImage sPicTable_Boy[] = {\n overworld_ascending_frames(gObjectEventPic_Boy, 2, 4),\n};',
    '.all-contributorsrc': JSON.stringify({ contributors: [{ name: 'Ann', contributions: ['design'] }, { name: 'Bob', contributions: ['code'] }] }),
    'graphics/pokemon/sprout/anim_front.png': png(64, 128), 'graphics/pokemon/sprout/back.png': png(64, 64), 'graphics/pokemon/sprout/icon.png': png(32, 64), 'graphics/pokemon/sprout/overworld.png': png(192, 32),
    'graphics/pokemon/sprout/normal.pal': pal('1 2 3'), 'graphics/pokemon/sprout/shiny.pal': pal('9 9 9'), 'graphics/trainers/front_pics/hiker.png': png(64, 64), 'graphics/items/icons/sun_stone.png': png(24, 24), 'graphics/items/icon_palettes/sun_stone.pal': pal('0 0 0'),
    'graphics/object_events/pics/people/boy.png': png(144, 32), 'sound/ignored.wav': 'x', ...world(), ...over,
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
  it('reads maps: tiles, walls, layers above people, and where things lead', () => {
    const m = x.pack.maps!['ex-tinytown'], at = (X: number, Y: number) => kindAt({ ...tinyProject(), tilesets: x.pack.tilesets! }, m, X, Y)
    expect([m.name, m.w, m.h, m.indoor, m.connections]).toEqual(['Tiny Town', 4, 3, false, { south: { map: 'ex-field', offset: 1 } }])
    expect([0, 1, 2].map((Y) => [0, 1, 2, 3].map((X) => at(X, Y)))).toEqual([['wall', 'wall', 'wall', 'floor'], ['floor', 'floor', 'floor', 'wall'], ['ledge-down', 'water', 'grass', 'floor']])
    // Only the roof, drawn over people, has something in the top layer.
    expect(m.layers.over.map((v) => (v ? 1 : 0))).toEqual([1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0])
    expect(m.objects.find((o) => o.kind === 'door')).toMatchObject({ x: 1, y: 0, to: { map: 'ex-tinytownshop', x: 0, y: 1, dir: 'up' } })
    expect(x.pack.maps!['ex-tinytownshop'].objects[0]).toMatchObject({ kind: 'door', exit: 'down', to: { map: 'ex-tinytown', x: 1, y: 0, dir: 'down' } })
    for (const t of Object.values(x.pack.tilesets!)) expect(pngInfo(x.files.get(t.image)!)).toMatchObject({ w: 256, indexed: true })
  })
  it('draws tiles with the right palette, from either half of the tileset', () => {
    // The test palettes hold (their number, 100 or 200 for the second half, 7).
    const first = (set: string, tile: number) => pixels(x.files.get(x.pack.tilesets![set].image)!)[tile * 16]
    expect(first('ex-plain', 1)).toBe(0xff016407)
    expect(first('ex-plain', 3)).toBe(0xff026407) // the roof, on its own
    expect(first('ex-plain', 6)).toBe(0xff056407)
    expect(first('ex-plain-shop', 0)).toBe(0xff06c807)
  })
  it('reads people, trainers, signs, shops, items and wild Pokémon', () => {
    const m = x.pack.maps!['ex-tinytown'], who = m.objects.filter((o) => o.kind === 'character')
    expect(who).toHaveLength(2) // the third only appears later in the story
    expect(who[0]).toMatchObject({ sprite: 'ex-boy', dir: 'left', script: [{ t: 'ask', text: 'Hi {player}! All well?', yes: [{ t: 'say', text: 'Good.' }], no: [{ t: 'say', text: 'Oh.' }] }] })
    expect(who[1]).toMatchObject({ trainer: { id: 'ex-rocky1', sight: 3 }, script: [] })
    expect(x.pack.trainers['ex-rocky1']).toMatchObject({ before: 'Go!', defeat: 'Lost!', after: 'After.' })
    expect(m.objects.find((o) => o.kind === 'sign')).toMatchObject({ script: [{ t: 'say', text: 'TINY TOWN\nSmall.' }] })
    expect(m.objects.find((o) => o.kind === 'item')).toMatchObject({ item: 'tonic' })
    expect(x.pack.items.tonic.effect).toEqual({ kind: 'heal', hp: 25 })
    expect(x.pack.maps!['ex-tinytownshop'].objects.find((o) => o.kind === 'character')).toMatchObject({ script: [{ t: 'shop', items: ['tonic'] }] })
    expect(x.pack.maps!['ex-field'].encounters).toEqual({ rate: 10, list: [{ species: 'sprout', min: 2, max: 4, weight: 80 }, { species: 'bloom', min: 5, max: 5, weight: 20 }] })
  })
  it('reads presents once, by their other names too, and unseen spots', () => {
    const shop = x.pack.maps!['ex-tinytownshop'], [, giver] = shop.objects.filter((o) => o.kind === 'character'), gift = { kind: 'switch', id: 'ex-tinytownshop-gift2' }
    expect(giver).toMatchObject({ script: [{ t: 'if', cond: gift, then: [{ t: 'say', text: 'Bye!' }], else: [{ t: 'say', text: 'Here!' }, { t: 'giveItem', item: 'tmicebeam', qty: 2 }, { t: 'switch', id: gift.id, on: true }] }] })
    expect(shop.objects.find((o) => o.kind === 'sign')).toMatchObject({ name: 'Hidden event', script: [{ t: 'heal' }] })
    const r = addFromPack(tinyProject(), x.pack, x.files, { maps: ['ex-tinytownshop'] }).project
    expect([!!r.items.tmicebeam, r.switches[gift.id]]).toEqual([true, x.pack.switches![gift.id]])
  })
  it('reads what lives in water, and what is in the way', () => {
    const m = x.pack.maps!['ex-field']
    expect(m.water).toEqual({ rate: 2, list: [{ species: 'bloom', min: 7, max: 9, weight: 100 }] })
    expect(m.fishing).toEqual([{ species: 'sprout', min: 3, max: 3, weight: 100, rod: 1 }, { species: 'bloom', min: 6, max: 6, weight: 100, rod: 2 }])
    expect(m.objects.find((o) => o.x === 2)).toMatchObject({ kind: 'character', obstacle: 'cut', sprite: 'ex-cuttabletree' })
    expect(x.pack.characters['ex-cuttabletree']).toMatchObject({ layout: 'still', frameW: 16 })
  })
  it('reads frames, places behind battles and fonts', () => {
    const { art, look, maps } = x.pack
    expect(Object.keys(art!).sort()).toEqual(['ex-font-plain', 'ex-frame1', 'ex-scene-grass'])
    expect(art!['ex-scene-grass']).toMatchObject({ name: 'Meadow', use: 'scene', pads: true })
    // Every square asks for the second of its three palettes.
    expect(new Set(pixels(x.files.get(art!['ex-scene-grass'].file)!))).toEqual(new Set([(0xff000000 | (17 << 16) | (7 << 8) | 9) >>> 0]))
    expect(art!['ex-font-plain'].letters).toMatchObject({ A: [1, 6], ' ': [0, 6] })
    expect(Object.keys(art!['ex-font-plain'].letters!)).not.toContain('あ')
    expect([look!.scenes, maps!['ex-field'].scene, maps!['ex-tinytown'].scene]).toEqual([{ field: 'ex-scene-grass' }, 'ex-scene-grass', undefined])
  })
  it('a first map brings what is behind battles, unless the maker chose', () => {
    const r = addFromPack(tinyProject(), x.pack, x.files, { maps: ['ex-tinytown'] }).project
    expect([r.look?.scenes?.field, !!r.art?.['ex-scene-grass'], !!r.art?.['ex-frame1']]).toEqual(['ex-scene-grass', true, false])
    const mine = addFromPack({ ...tinyProject(), look: { scenes: { field: 'my.png' } } }, x.pack, x.files, { maps: ['ex-tinytown'] }).project
    expect([mine.look?.scenes, mine.art]).toEqual([{ field: 'my.png' }, undefined])
  })
  it('makes a berry patch of every tree, empty where nothing grows yet', () => {
    const trees = x.pack.maps!['ex-field'].objects.filter((o) => o.kind === 'character' && o.patch)
    expect(trees).toMatchObject([{ sprite: 'ex-berryzing', script: [], patch: { item: 'zingberry' } }, { sprite: 'ex-berryzing', patch: { item: '' } }])
    expect(x.pack.items.zingberry.grows).toMatchObject({ crop: 2, sprite: 'ex-berryzing' })
    expect(addFromPack(tinyProject(), x.pack, x.files, { maps: ['ex-field'] }).project.items.zingberry?.grows).toBeTruthy()
    expect(x.pack.characters['ex-berryzing']).toMatchObject({ frameH: 32, still: 5 })
  })
  it('reads Mega Evolution and what items can teach', () => {
    const { bloom, bloomdusk, sprout } = x.pack.species
    expect([bloom.mega, bloomdusk.mega, sprout.mega]).toEqual([[{ to: 'bloomdusk', item: 'bloomite' }], undefined, undefined])
    expect([bloom.forms, bloomdusk.forms, sprout.forms]).toEqual([[{ to: 'sprout', when: 'weather', weather: 'rain' }, { to: 'sprout', when: 'hpBelow', percent: 40, level: 20, ability: 'overgrow' }], undefined, undefined])
    expect([sprout.teach, bloom.teach]).toEqual([['return', 'cut'], ['icebeam', 'return', 'relicsong']])
    expect([x.pack.items.bloomite.effect, x.pack.items.hmcut, x.pack.items.goodrod.effect]).toMatchObject([{ kind: 'mega' }, { name: 'HM01 Cut', effect: { kind: 'teach', move: 'cut' } }, { kind: 'rod', rod: 2 }])
    const p = addFromPack(tinyProject(), x.pack, x.files, { species: ['bloom'] }).project
    expect([!!p.species.bloomdusk, !!p.items.bloomite]).toEqual([true, true])
  })
  it('adds a place with its buildings, and joins neighbours as they arrive', () => {
    const one = addFromPack(tinyProject(), x.pack, x.files, { maps: ['ex-tinytown'] }), p1 = one.project
    expect(Object.keys(p1.maps)).toEqual(expect.arrayContaining(['ex-tinytown', 'ex-tinytownshop']))
    expect([p1.maps['ex-field'], p1.maps['ex-tinytown'].connections, !!p1.trainers['ex-rocky1'], !!p1.items.tonic]).toEqual([undefined, {}, true, true])
    expect(p1.mapOrder).toEqual(Object.keys(p1.maps))
    const p2 = addFromPack(p1, x.pack, x.files, { maps: ['ex-field'] }).project
    expect([p2.maps['ex-tinytown'].connections.south, p2.maps['ex-field'].connections.north]).toEqual([{ map: 'ex-field', offset: 1 }, { map: 'ex-tinytown', offset: -1 }])
    expect(p2.species.sprout).toBeTruthy()
    const files = new Map([...one.files])
    expect(checkProject(p2, files).filter((e) => e.severity === 'error' && /Tiny|Field/.test(e.text))).toEqual([])
    // Nothing was edited, so an identical pack changes nothing.
    expect(updateFromPack(p2, x.pack, x.files)).toMatchObject({ changed: [], kept: [], gone: [] })
  })
  it('leaves maps out of "everything"', () => { expect([everything(x.pack).maps, everything(x.pack).tilesets]).toEqual([undefined, undefined]) })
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
  it('tracks no pictures, sounds, archives or packs besides the starter art, our own icon and the guide’s screenshots', () => {
    expect(tracked.filter((f) => /\.(png|gif|jpe?g|webp|bmp|pal|ogg|mp3|wav|mid|flac|zip|7z|gba|gbc?|nds|gamepack|gamestudio|pack|smol|4bpp)$/i.test(f) && !f.startsWith('src/starter/assets/') && f !== 'desktop/icon.png' && !/^docs\/images\/[\w-]+\.png$/.test(f))).toEqual([])
  })
  it('keeps the guide’s screenshots out of the website and the workflows', () => {
    for (const f of [...readdirSync('.github/workflows').map((w) => `.github/workflows/${w}`), 'vite.config.ts', 'electron-builder.yml', 'desktop/build.ts']) expect(readFileSync(f, 'utf8'), f).not.toContain('docs/images')
    const used = readFileSync('README.md', 'utf8')
    for (const f of tracked.filter((f) => f.startsWith('docs/images/'))) expect(used, f).toContain(f)
  })
  it('has no two files that Windows and Macs would mix up', () => {
    const seen = new Map<string, string>()
    for (const f of tracked.filter((f) => existsSync(f))) { const k = f.toLowerCase().replace(/\.tsx?$/, ''), was = seen.get(k); expect(was === undefined || was === f ? '' : `${was} and ${f}`).toBe(''); seen.set(k, f) }
  })
  it('uploads nothing from workflows except the website and the studio’s installers', () => {
    for (const f of readdirSync('.github/workflows')) {
      const text = readFileSync(`.github/workflows/${f}`, 'utf8')
      expect([...text.matchAll(/uses:\s*(\S*(?:upload|cache|release)\S*)/g)].map((m) => m[1]).filter((u) => !(f === 'ci.yml' && u.startsWith('actions/upload-pages-artifact@')) && !(f === 'release.yml' && u.startsWith('actions/upload-artifact@')))).toEqual([])
    }
  })
  it('makes installers only from a clean checkout, and publishes nothing else', () => {
    const text = readFileSync('.github/workflows/release.yml', 'utf8').replace(/^\s*#.*$/gm, '')
    expect(text.match(/upload-artifact@/g)).toHaveLength(1)
    expect([...text.matchAll(/path: (release.*)/g)].map((m) => m[1])).toEqual(['release/Game-Studio-*.*'])
    expect(text.match(/gh release .*/g)).toEqual(['gh release create "$TAG" Game-Studio-* SHA256SUMS.txt \\'])
    // Nothing that could bring somebody else's files into the build.
    expect(text).not.toMatch(/expansion|import|curl|wget|git clone|repository:|\.gba/i)
  })
})
