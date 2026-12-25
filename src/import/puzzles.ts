/**
 * Gym puzzles that the original runs from its own code instead of scripts,
 * read out of that code: Mauville's beams, Mossdeep's moving floor and the turning gates of Fortree and the Trick House.
 */
import type { Block, Cells, Dir, GateObject } from '../engine/project'

export interface PuzzlePlace {
  map: string
  w: number
  h: number
  /** Which block the map starts with there, and whether it's shut. */
  at(x: number, y: number): { id: number; solid: boolean }
  tile(id: number, solid: boolean): Cells | null
}
type Look = { id: number; solid: boolean }
/** Tiles that turn into others: from, to, and whether that one's shut. */
type Rule = [number, number, boolean]
/** What the code says, as numbers, so the same can be known about a ROM. */
export interface Puzzles {
  beams?: { switches: [number, number][]; pressed: number; raised: number; floor: number; /** What a beam's lower half is, under a green one or not. */ under: [number, number, number]; range: number[]; toggle: Rule[]; off: Rule[] }
  /** The doors out of each numbered room, and the two tiles of an open one. */
  doors?: { open: number; row: number; rooms: Record<string, [number, number][]> }
  /** The first arrow of a moving floor, in a gym and in the Trick House. */
  arrows: [number | null, number | null]
  gates: Record<string, GateObject[]>
}

const body = (src: string, fn: string) => new RegExp(`\\b${fn}\\((?:void|u8 roomNumber, u16 metatileId)\\)\\s*\\{([\\s\\S]*?)\\n\\}`).exec(src)?.[1] ?? ''

/** Reads the puzzles out of field_specials.c and rotating_gate.c. */
export function puzzlesOf(code: string, gates: string, number: (name: string) => number | null): Puzzles {
  const id = (n: string) => number(`METATILE_MauvilleGym_${n}`) ?? -1
  const rules = (fn: string): Rule[] => [...fn.matchAll(/((?:case METATILE_MauvilleGym_\w+:\s*)+)MapGridSetMetatileIdAt\(x, y, METATILE_MauvilleGym_(\w+)( \| MAPGRID_IMPASSABLE)?\)/g)].flatMap((m) => [...m[1].matchAll(/Gym_(\w+)/g)].map((k): Rule => [id(k[1]), id(m[2]), !!m[3]]))
  const switches = [.../sMauvilleGymSwitchCoords\[\]\s*=\s*\{([\s\S]*?)\};/.exec(code)?.[1].matchAll(/\{\s*(\d+)[^,]*,\s*(\d+)/g) ?? []].map((m): [number, number] => [Number(m[1]), Number(m[2])])
  const fn = body(code, 'MauvilleGymSetDefaultBarriers'), range = /for \(y = (\d+)[^;]*; y < (\d+)[\s\S]*?for \(x = (\d+)[^;]*; x < (\d+)/.exec(fn)?.slice(1).map(Number), toggle = rules(fn)
  const slide = body(code, 'PetalburgGymSetDoorMetatiles'), open = number('METATILE_PetalburgGym_SlidingDoor_Frame4'), rooms: Record<string, [number, number][]> = {}
  for (const [, n, b] of slide.matchAll(/case (\d+):([\s\S]*?)break;/g)) rooms[n] = [...b.matchAll(/doorCoordsX\[(\d)\] = (\d+)/g)].map((m) => [Number(m[2]), Number(new RegExp(`doorCoordsY\\[${m[1]}\\] = (\\d+)`).exec(b)?.[1] ?? 0)])
  return {
    ...(switches.length && range && toggle.length ? { beams: { switches, pressed: id('PressedSwitch'), raised: id('RaisedSwitch'), floor: id('FloorTile'), under: [id('GreenBeamV1_On'), id('GreenBeamV2_On'), id('RedBeamV2_On')], range, toggle, off: rules(body(code, 'MauvilleGymDeactivatePuzzle')) } } : {}),
    ...(open !== null && Object.keys(rooms).length ? { doors: { open, row: number('METATILE_ROW_WIDTH') ?? 8, rooms } } : {}),
    arrows: [number('METATILE_MossdeepGym_YellowArrow_Right'), number('METATILE_TrickHousePuzzle_Arrow_YellowOnWhite_Right')],
    gates: Object.fromEntries(Object.keys(TABLE).flatMap((m) => { const l = gatesOf(gates, m); return l.length ? [[m, l]] : [] })),
  }
}

/** The names Ruby and Sapphire's source has for the same routines. */
export const OLD: Record<string, string> = { MauvilleGymSpecial1: 'MauvilleGymPressSwitch', MauvilleGymSpecial2: 'MauvilleGymSetDefaultBarriers', MauvilleGymSpecial3: 'MauvilleGymDeactivatePuzzle', PetalburgGymOpenDoorsInstantly: 'PetalburgGymUnlockRoomDoors', PetalburgGymSlideOpenDoors: 'PetalburgGymSlideOpenRoomDoors' }

/** What a routine does to the ground, by its name; null when this isn't one of them. */
export function groundRoutine(z: Puzzles, name: string, arg: number | null, p: PuzzlePlace): Block[] | null {
  name = OLD[name] ?? name
  if (name === 'moverotatingtileobjects') return arg === null ? null : arrows(z, arg, p)
  if (/^PetalburgGym(SlideOpen|Unlock)RoomDoors$/.test(name) && z.doors) {
    const { open, row, rooms } = z.doors
    return (rooms[String(arg)] ?? []).flatMap(([x, y]) => [0, 1].flatMap((k) => { const cells = p.tile(open + row * k, true); return cells ? [{ t: 'tile', x, y: y + k, cells } as Block] : [] }))
  }
  if (/^MauvilleGym/.test(name) && z.beams) return beams(z.beams, name, arg, p)
  return null
}

/** Mossdeep's moving floor: five colours of arrows, eight tiles a row, right down left up. */
function arrows(z: Puzzles, colour: number, p: PuzzlePlace): Block[] | null {
  const find = (first: number | null) => {
    const tiles: { x: number; y: number; dir: Dir }[] = []
    if (first !== null) for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const k = p.at(x, y).id - first - colour * 8
      if (k >= 0 && k < 4) tiles.push({ x, y, dir: (['right', 'down', 'left', 'up'] as Dir[])[k] })
    }
    return tiles
  }
  const tiles = find(z.arrows[/TrickHouse/.test(p.map) ? 1 : 0])
  return tiles.length ? [{ t: 'shift', tiles, turn: true }] : null
}

function beams(z: NonNullable<Puzzles['beams']>, name: string, arg: number | null, p: PuzzlePlace): Block[] | null {
  // A map that doesn't have the switches where they should be isn't this gym.
  if (!z.switches.length || !z.switches.every(([x, y]) => x < p.w && y < p.h && [z.pressed, z.raised].includes(p.at(x, y).id))) return null
  const press = (on: (i: number) => boolean): Block[] => z.switches.flatMap(([x, y], i) => { const cells = p.tile(on(i) ? z.pressed : z.raised, false); return cells ? [{ t: 'tile', x, y, cells } as Block] : [] })
  if (name === 'MauvilleGymPressSwitch') return arg === null ? null : press((i) => i === arg)
  const toggles = name === 'MauvilleGymSetDefaultBarriers', { range } = z, [above1, under1, under2] = z.under
  const run = (list: Rule[], half: boolean) => {
    const rules = new Map(list.map(([a, b, solid]) => [a, { id: b, solid }])), now = new Map<string, Look>()
    for (let y = range[0]; y < range[1]; y++) for (let x = range[2]; x < range[3]; x++) {
      const was = p.at(x, y), above = now.get(`${x},${y - 1}`)?.id, beam = half && was.id === z.floor ? (above === above1 ? under1 : under2) : -1
      now.set(`${x},${y}`, beam >= 0 ? { id: beam, solid: true } : (rules.get(was.id) ?? was))
    }
    return now
  }
  const change = (now: Map<string, Look>) => [...now].flatMap(([k, to]) => {
    const [x, y] = k.split(',').map(Number), was = p.at(x, y)
    if (was.id === to.id) return []
    const a = p.tile(was.id, was.solid), b = p.tile(to.id, to.solid)
    return a && b ? [{ x, y, a, b }] : []
  })
  const turned = change(run(z.toggle, true))
  if (toggles) return [{ t: 'swap', cells: turned }]
  // Everything off, wherever the switches had it: beams that start off are off again.
  const rules = new Map(z.off.map(([a, b, solid]) => [a, { id: b, solid }])), off = (l: Look) => rules.get(l.id) ?? l
  const all = [...new Set([...change(run(z.off, false)), ...turned].map((c) => `${c.x},${c.y}`))].flatMap((k) => {
    const [x, y] = k.split(',').map(Number), to = off(p.at(x, y)), a = p.tile(to.id, to.solid)
    return a ? [{ x, y, a, b: a }] : []
  })
  return [...press(() => true), { t: 'swap', cells: all, to: 'a' }]
}

const TABLE: Record<string, string> = { FortreeCity_Gym: 'Fortree', Route110_TrickHousePuzzle6: 'TrickHouse' }
export function gatesOf(code: string, map: string): GateObject[] {
  const key = TABLE[map], list = key && new RegExp(`sRotatingGate_${key}PuzzleConfig\\[\\]\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(code)?.[1]
  if (!list) return []
  const shapes = [...(/enum\s*\{((?:(?!enum)[\s\S])*?GATE_SHAPE_L1[\s\S]*?)\};/.exec(code)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/GATE_SHAPE_\w+/g)].map((m) => m[0])
  const arms = [...(/sRotatingGate_ArmLayout\[\]\[4 \* 2\]\s*=\s*\{([\s\S]*?)\n\};/.exec(code)?.[1] ?? '').replace(/\/\/.*/g, '').matchAll(/\{([^}]*)\}/g)].map((m) => m[1].split(',').map((x) => x.trim()).filter(Boolean).map(Number))
  return [...list.matchAll(/\{\s*(\d+),\s*(\d+),\s*(GATE_SHAPE_\w+),\s*GATE_ORIENTATION_(\d+)\s*\}/g)].flatMap((m, i): GateObject[] => {
    const a = arms[shapes.indexOf(m[3])]
    if (!a) return []
    const len = (k: number) => (a[k * 2 + 1] ? 2 : a[k * 2] ? 1 : 0)
    return [{ kind: 'gate', id: `gate${i + 1}`, name: 'Turning gate', x: Number(m[1]), y: Number(m[2]), arms: [len(0), len(1), len(2), len(3)], turn: (Number(m[4]) / 90) as 0 }]
  })
}
