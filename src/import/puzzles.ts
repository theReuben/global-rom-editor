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
  number(name: string): number | null
  tile(id: number, solid: boolean): Cells | null
}
type Look = { id: number; solid: boolean }

const body = (src: string, fn: string) => new RegExp(`\\b${fn}\\(void\\)\\s*\\{([\\s\\S]*?)\\n\\}`).exec(src)?.[1] ?? ''

/** What a routine does to the ground, by its name; null when this isn't one of them. */
export function groundRoutine(code: string, name: string, arg: number | null, p: PuzzlePlace): Block[] | null {
  if (name === 'moverotatingtileobjects') return arg === null ? null : arrows(arg, p)
  if (/^MauvilleGym/.test(name)) return beams(code, name, arg, p)
  return null
}

/** Mossdeep's moving floor: five colours of arrows, eight tiles a row, right down left up. */
function arrows(colour: number, p: PuzzlePlace): Block[] | null {
  const first = p.number(/TrickHouse/.test(p.map) ? 'METATILE_TrickHousePuzzle_Arrow_YellowOnWhite_Right' : 'METATILE_MossdeepGym_YellowArrow_Right')
  if (first === null) return null
  const tiles: { x: number; y: number; dir: Dir }[] = []
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const k = p.at(x, y).id - first - colour * 8
    if (k >= 0 && k < 4) tiles.push({ x, y, dir: (['right', 'down', 'left', 'up'] as Dir[])[k] })
  }
  return tiles.length ? [{ t: 'shift', tiles, turn: true }] : null
}

function beams(code: string, name: string, arg: number | null, p: PuzzlePlace): Block[] | null {
  const id = (n: string) => p.number(`METATILE_MauvilleGym_${n}`) ?? -1
  const switches = [.../sMauvilleGymSwitchCoords\[\]\s*=\s*\{([\s\S]*?)\};/.exec(code)?.[1].matchAll(/\{\s*(\d+)[^,]*,\s*(\d+)/g) ?? []].map((m) => [Number(m[1]), Number(m[2])] as const)
  const press = (on: (i: number) => boolean): Block[] => switches.flatMap(([x, y], i) => { const cells = p.tile(id(on(i) ? 'PressedSwitch' : 'RaisedSwitch'), false); return cells ? [{ t: 'tile', x, y, cells } as Block] : [] })
  if (name === 'MauvilleGymPressSwitch') return arg === null ? null : press((i) => i === arg)
  const fn = body(code, name)
  const rules = new Map([...fn.matchAll(/((?:case METATILE_MauvilleGym_\w+:\s*)+)MapGridSetMetatileIdAt\(x, y, METATILE_MauvilleGym_(\w+)( \| MAPGRID_IMPASSABLE)?\)/g)].flatMap((m) => [...m[1].matchAll(/Gym_(\w+)/g)].map((k) => [id(k[1]), { id: id(m[2]), solid: !!m[3] }] as const)))
  const range = /for \(y = (\d+)[^;]*; y < (\d+)[\s\S]*?for \(x = (\d+)[^;]*; x < (\d+)/.exec(fn)?.slice(1).map(Number)
  if (!rules.size || !range) return null
  const floor = id('FloorTile'), toggles = name === 'MauvilleGymSetDefaultBarriers'
  const run = (look: (x: number, y: number) => Look) => {
    const now = new Map<string, Look>()
    for (let y = range[0]; y < range[1]; y++) for (let x = range[2]; x < range[3]; x++) {
      const was = look(x, y), above = now.get(`${x},${y - 1}`)?.id
      const beam = toggles && was.id === floor ? id(above === id('GreenBeamV1_On') ? 'GreenBeamV2_On' : 'RedBeamV2_On') : -1
      now.set(`${x},${y}`, beam >= 0 ? { id: beam, solid: true } : (rules.get(was.id) ?? was))
    }
    return now
  }
  const first = (x: number, y: number) => p.at(x, y), next = run(first)
  const cells = [...next].flatMap(([k, to]) => {
    const [x, y] = k.split(',').map(Number), was = first(x, y)
    if (was.id === to.id) return []
    const a = p.tile(was.id, was.solid), b = p.tile(to.id, to.solid)
    return a && b ? [{ x, y, a, b }] : []
  })
  if (toggles) return [{ t: 'swap', cells }]
  // Everything off, wherever the switches had it: beams that start off are off again.
  const off = (l: Look) => rules.get(l.id) ?? l, other = flips(code, p)
  const all = [...new Set([...cells.map((c) => `${c.x},${c.y}`), ...other.keys()])].flatMap((k) => {
    const [x, y] = k.split(',').map(Number), to = off(first(x, y)), a = p.tile(to.id, to.solid)
    return a ? [{ x, y, a, b: a }] : []
  })
  return [...press(() => true), { t: 'swap', cells: all, to: 'a' }]
}
/** The tiles the beams' own toggle changes. */
function flips(code: string, p: PuzzlePlace): Map<string, true> {
  const b = beams(code, 'MauvilleGymSetDefaultBarriers', null, p)?.[0]
  return new Map(b?.t === 'swap' ? b.cells.map((c) => [`${c.x},${c.y}`, true]) : [])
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
