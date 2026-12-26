/** Reads the community source's box frames, places behind battles and fonts. */
import type { Art, Look, SceneKind } from '../engine/project'
import { pixelsOf, readPal, recolour, writePng } from './png'
import type { PackFiles } from './pack'

interface Tools { have: Set<string>; read: (p: string) => Promise<string>; bytes: (p: string) => Promise<Uint8Array | null>; files: PackFiles }
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const spaced = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
/** Symbol → file, as the source's own lists give them. */
const listed = (text: string) => new Map([...text.matchAll(/(\w+)\[\]\s*=\s*INC(?:GFX|BIN)_\w+\(\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]))

/** The top of a battle background: 30 × 14 squares of 8, in three palettes that start at the third. */
export function scenePicture(tiles: { w: number; px: Uint8Array }, map: Uint8Array, pal: number[][]): Uint8Array {
  const w = 240, h = 112, px = new Uint8Array(w * h), colours = [[0, 0, 0], ...Array.from({ length: 48 }, (_, i) => pal[i] ?? [0, 0, 0])], per = tiles.w / 8
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = ((y >> 3) * 32 + (x >> 3)) * 2, v = map[at] | (map[at + 1] << 8), n = v & 0x3ff, a = v & 0x400 ? 7 - (x & 7) : x & 7, b = v & 0x800 ? 7 - (y & 7) : y & 7
    const c = (tiles.px[((n / per | 0) * 8 + b) * tiles.w + (n % per) * 8 + a] ?? 0) & 15, set = (v >> 12) - 2
    px[y * w + x] = 1 + (c && set >= 0 && set < 3 ? set * 16 + c : 0)
  }
  return writePng(w, h, px, colours)
}

export async function readArt(t: Tools): Promise<{ art: Record<string, Art>; scenes: NonNullable<Look['scenes']>; byMap: Record<string, string> }> {
  const art: Record<string, Art> = {}, scenes: NonNullable<Look['scenes']> = {}, byMap: Record<string, string> = {}

  /* Frames for text boxes */
  for (let n = 1; t.have.has(`graphics/text_window/${n}.png`); n++) {
    const b = await t.bytes(`graphics/text_window/${n}.png`), p = b && pixelsOf(b)
    if (!b || !p || p.w !== 24 || p.h !== 24) continue
    const file = `expansion/frames/${n}.png`
    t.files.set(file, recolour(b))
    art[`ex-frame${n}`] = { id: `ex-frame${n}`, name: `Frame ${n}`, use: 'frame', file, group: 'Emerald' }
  }

  /* Behind battles */
  const where = listed(await t.read('src/data/graphics/battle_environment.h')), info = await t.read('src/data/battle_environment.h')
  const ids = new Map<string, string>()
  for (const [, c, body] of info.matchAll(/^\s+\[BATTLE_ENVIRONMENT_(\w+)\]\s*=\s*\{([\s\S]*?)\n {4}\},/gm)) {
    const back = /\.background\s*=\s*ENVIRONMENT_BACKGROUND\((\w+)\)/.exec(body)?.[1], colours = /\.palette\s*=\s*(\w+)/.exec(body)?.[1]
    const from = [`gBattleEnvironmentTiles_${back}`, `gBattleEnvironmentTilemap_${back}`, colours ?? ''].map((s) => where.get(s) ?? '')
    if (!from.every((f) => t.have.has(f))) continue
    const [tiles, map, pal] = [await t.bytes(from[0]), await t.bytes(from[1]), readPal(await t.read(from[2]))], p = tiles && pixelsOf(tiles)
    if (!p || !map || map.length < 1024 || pal.length < 48) continue
    const id = `ex-scene-${slug(c)}`, file = `expansion/scenes/${slug(c)}.png`
    t.files.set(file, scenePicture(p, map, pal))
    ids.set(c, id)
    art[id] = { id, name: /\.name\s*=\s*_\("([^"]+)"\)/.exec(body)?.[1] ?? spaced(c.toLowerCase()), use: 'scene', file, pads: true, group: 'Emerald' }
  }
  for (const [k, c] of [['field', 'GRASS'], ['water', 'WATER'], ['cave', 'CAVE'], ['indoor', 'BUILDING']] as [SceneKind, string][]) if (ids.has(c)) scenes[k] = ids.get(c)!
  for (const [, map, c] of info.matchAll(/\{\s*(MAP_BATTLE_SCENE_\w+)\s*,\s*BATTLE_ENVIRONMENT_(\w+)\s*\}/g)) if (ids.has(c)) byMap[map] = ids.get(c)!

  /* Fonts: sheets of 16 × 16 squares, in the order of the game's own alphabet */
  const letters = new Map<string, number>(), fonts = await t.read('src/fonts.c')
  for (const m of (await t.read('charmap.txt')).matchAll(/^'(\\?.)'\s*=\s*([0-9A-F]{2})\s*(?:@.*)?$/gmu)) {
    const ch = m[1].replace(/^\\/, ''), at = parseInt(m[2], 16)
    if (/[\u3040-\u30ff]/.test(ch)) break
    if (at < 0xf7 && ch !== '_') letters.set(ch, at)
  }
  if (letters.size > 60) for (const [, sym, path] of fonts.matchAll(/gFont(\w+)LatinGlyphs\[\]\s*=\s*INC(?:GFX|BIN)_\w+\(\s*"(graphics\/fonts\/latin_\w+)\./g)) {
    const b = await t.bytes(`${path}.png`), p = b && pixelsOf(b), widths = new RegExp(`gFont${sym}LatinGlyphWidths\\[\\]\\s*=\\s*\\{([^}]*)\\}`).exec(fonts)?.[1].match(/\d+/g)?.map(Number)
    if (!p || p.w !== 256 || p.h < 256 || !widths || widths.length < 256) continue
    const px = p.px.slice(0, 256 * 256).map((v) => ((v & 3) === 1 ? 1 : (v & 3) === 2 ? 2 : 0)), id = `ex-font-${slug(sym)}`, file = `expansion/fonts/${slug(sym)}.png`
    if (![...'AZaz09'].every((c) => letters.has(c) && widths[letters.get(c)!] > 1)) continue
    t.files.set(file, writePng(256, 256, px, [[0, 0, 0], [56, 56, 56], [216, 216, 216]]))
    art[id] = { id, name: `Emerald ${spaced(sym).toLowerCase()}`, use: 'font', file, cell: [16, 16], letters: Object.fromEntries([...letters].map(([c, i]) => [c, [i, widths[i]]])), ink: '#383838', group: 'Emerald' }
  }
  return { art, scenes, byMap }
}
