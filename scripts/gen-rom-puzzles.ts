/**
 * Writes src/import/rom-puzzles.ts: where the gym puzzles that run from game
 * code have their switches, doors and gates. Facts only; no code or pictures.
 *
 *   npx tsx scripts/gen-rom-puzzles.ts <pokeemerald> <pokefirered> <pokeruby> > src/import/rom-puzzles.ts
 */
import { existsSync, readFileSync } from 'node:fs'
import { OLD, puzzlesOf } from '../src/import/puzzles'

const root = process.argv[2], read = (f: string) => (existsSync(`${root}/${f}`) ? readFileSync(`${root}/${f}`, 'utf8') : '').replace(/\/\*[\s\S]*?\*\//g, '')
const names = new Map([...`${read('include/constants/metatile_labels.h')}\n${read('include/global.fieldmap.h')}`.matchAll(/#define (METATILE_\w+)\s+(0x[0-9A-Fa-f]+|\d+)\b/g)].map((m) => [m[1], Number(m[2])]))
const z = puzzlesOf(read('src/field_specials.c'), read('src/rotating_gate.c'), (n) => names.get(n) ?? null)
/** Ruby's source says the same with older names, and its switches are elsewhere. */
const older = (() => {
  const at = process.argv[4], text = (f: string) => (existsSync(`${at}/${f}`) ? readFileSync(`${at}/${f}`, 'utf8') : '').replace(/\/\*[\s\S]*?\*\//g, '')
  let code = text('src/field_specials.c').replace(/METATILE_ID\((\w+),\s*(\w+)\)/g, 'METATILE_$1_$2').replace(/(sMauvilleGymSwitchCoords)\[\d+\]( = \{)/, '$1[]$2').replace(/MAPGRID_COLLISION_MASK/g, 'MAPGRID_IMPASSABLE')
  for (const [a, b] of Object.entries(OLD)) code = code.replace(new RegExp(`\\b${a}\\b`, 'g'), b)
  const n = new Map([...text('include/constants/metatile_labels.h').matchAll(/#define (METATILE_\w+)\s+(0x[0-9A-Fa-f]+|\d+)\b/g)].map((m) => [m[1], Number(m[2])]))
  // Its numbers count the seven tiles around every map.
  const z = puzzlesOf(code, '', (k) => n.get(k) ?? null), b = z.beams!
  return { ...z, beams: { ...b, switches: b.switches.map(([x, y]) => [x - 7, y - 7]), range: b.range.map((v) => v - 7) } }
})()
const groups = JSON.parse(readFileSync(`${root}/data/maps/map_groups.json`, 'utf8')), where = Object.fromEntries(Object.keys(z.gates).map((m) => { const g = groups.group_order.findIndex((k: string) => groups[k].includes(m)); return [m, `${g}.${groups[groups.group_order[g]].indexOf(m)}`] }))
const clearing: Record<string, unknown> = {}
/** Rides that code takes you on: where to, by what the script asked for (anything but 0 first). */
const trips = Object.fromEntries([['emerald', 2], ['firered', 3], ['ruby', 4]].map(([family, k]) => {
  const at = process.argv[k as number], j = JSON.parse(readFileSync(`${at}/data/maps/map_groups.json`, 'utf8')), key = new Map<string, string>()
  j.group_order.forEach((g: string, i: number) => j[g].forEach((m: string, n: number) => key.set(JSON.parse(readFileSync(`${at}/data/maps/${m}/map.json`, 'utf8')).id, `${i}.${n}`)))
  const found = [...readFileSync(`${at}/src/field_specials.c`, 'utf8').matchAll(/^void (\w+Warp)\(void\)\s*\{([\s\S]*?)\n\}/gm)].flatMap(([, name, body]) => { const to = [...body.matchAll(/SetWarpDestination\(MAP_GROUP\((\w+)\)[^;]*?(?:WARP_ID_NONE|-1),\s*(\d+),\s*(\d+)\)/g)].map((m) => [key.get(m[1]), Number(m[2]), Number(m[3])]); return to.length ? [[name, to]] : [] })
  // The one place where breaking rocks is part of the story.
  const code = readFileSync(`${at}/src/field_specials.c`, 'utf8'), tunnel = /\b(?:u8|bool8) \w*RusturfTunnel\w*\(void\)\s*\{([\s\S]*?)\n\}/.exec(code)?.[1] ?? '', where = key.get(/MAP_NUM\((MAP_RUSTURF_TUNNEL)\)/.exec(tunnel)?.[1] ?? '')
  if (where) clearing[family] = { map: where, steps: Object.fromEntries([...tunnel.matchAll(/FlagGet\((\w+)\)[^{;]*\)\s*\{\s*VarSet\((\w+),\s*(\d+)\)/g)].map((m) => [m[1], [m[2], Number(m[3])]])) }
  return [family, Object.fromEntries(found)]
}))
console.log(`/** Made by scripts/gen-rom-puzzles.ts; don't edit by hand. */
import type { Puzzles } from './puzzles'

export const PUZZLES = ${JSON.stringify(z)} as unknown as Puzzles
/** What Ruby and Sapphire have instead. */
export const OLDER = ${JSON.stringify({ beams: older.beams, doors: older.doors })} as unknown as Partial<Puzzles>
/** The maps the turning gates are on, by group and number. */
export const GATE_MAPS: Record<string, string> = ${JSON.stringify(where)}
/** Rides that code takes you on, by game: where to when the script asks for anything but 0, then for 0. */
export const TRIPS: Record<string, Record<string, [string, number, number][]>> = ${JSON.stringify(trips)}
/** Where breaking rocks moves the story on: the switch each rock leaves, and the number that follows. */
export const CLEARING: Record<string, { map: string; steps: Record<string, [string, number]> }> = ${JSON.stringify(clearing)}`)
