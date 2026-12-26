/** Battles in a row: one after another, as a tournament, behind doors, or up the floors of a maze. */
import { createMon, healMon, monName, setLevel, type Mon } from './battle/mon'
import { expForLevel } from './battle/formulas'
import { drawText, LINE } from './font'
import type { Game } from './game'
import { DELTA, kindAt, LAYERS, musicFor, type Block, type CharacterObject, type Dir, type GameMap, type ItemObject, type Project, type Trainer } from './project'
import { panel } from './ui'

export type SeriesBlock = Extract<Block, { t: 'series' }>
export const MAZE = '~maze'
/** What a climb through a maze remembers until it's over. */
export interface MazeState {
  b: SeriesBlock
  floor: number
  /** The way up. */
  exit: { x: number; y: number }
  /** What the player gets back afterwards. */
  party: Mon[]
  bag: Record<string, number>
  met: string[]
  from: { map: string; x: number; y: number; dir: Dir }
  over?: boolean
}

const usable = (p: Project, b: SeriesBlock) => b.trainers.filter((t) => p.trainers[t]?.party.length)
/** Whoever may turn up now: later wins reach further down the list. */
function pool(g: Game, b: SeriesBlock): string[] {
  const all = usable(g.p, b)
  if (!b.climb || all.length < 6) return all
  const size = Math.max(3, Math.ceil(all.length / 3)), stage = Math.floor((b.wins ? (g.s.vars[b.wins] ?? 0) : 0) / Math.max(1, b.battles)), from = Math.min(all.length - size, Math.round((stage * (all.length - size)) / 7))
  return all.slice(from, from + size)
}
const pickSome = <T>(g: Game, list: T[], n: number): T[] => { const l = [...list], out: T[] = []; while (l.length && out.length < n) out.push(l.splice(Math.floor(g.random() * l.length), 1)[0]); return out }
export function atLevel(g: Game, m: Mon, level: number) {
  if (level) { setLevel(g.p, m, level); m.exp = expForLevel(g.p.species[m.species].growth, level) }
  healMon(g.p, m, g.gd.ppOf)
  return m
}
const teamFor = (g: Game, t: Trainer, b: SeriesBlock, n = b.team) => pickSome(g, g.team(t), n).map((m) => atLevel(g, m, b.level))
/** Someone special who waits at a certain number of wins. */
const bossNow = (g: Game, b: SeriesBlock): Trainer | null => { const next = (b.wins ? (g.s.vars[b.wins] ?? 0) : 0) + 1; return g.p.trainers[b.bosses?.find((x) => x.at === next)?.trainer ?? ''] ?? null }
const count = (g: Game, b: SeriesBlock) => { if (b.wins) g.s.vars[b.wins] = (g.s.vars[b.wins] ?? 0) + 1 }

async function choose(g: Game, from: Mon[], n: number, what = 'Choose'): Promise<number[] | null> {
  const { s, ui } = g, mine = s.party, picks: number[] = []
  if (from.length === n) return from.map((_, i) => i)
  s.party = from
  try {
    while (picks.length < n) {
      const i = await ui.party({ title: `${what} ${n - picks.length} more`, ok: (m, k) => m.egg === undefined && !picks.includes(k) })
      if (i >= 0) picks.push(i)
      else if (picks.length) picks.pop()
      else return null
    }
  } finally { s.party = mine }
  return picks
}
async function face(g: Game, b: SeriesBlock, t: Trainer, mons: Mon[]): Promise<boolean> {
  if (t.before) await g.ui.say(t.before, { name: t.name })
  return (await g.fight(mons, { ...t, money: 0 }, t.music || musicFor(g.p, 'trainer'), true, { noExp: true, noItems: !g.s.maze, double: b.double || t.double, rule: b.rule })) === 'win'
}

/** True once every battle is won. A maze goes on by itself and says nothing here. */
export async function series(g: Game, b: SeriesBlock): Promise<boolean> {
  const { s, ui, p } = g, mine = s.party, last = s.last, bracket = b.shape === 'bracket', bring = bracket ? Math.min(6, Math.max(b.team, b.bring ?? b.team)) : Math.min(6, b.team)
  if (!usable(p, b).length) return false
  // Loans come from the teams of whoever takes part.
  let loans: Mon[] = []
  if (b.borrow) {
    const all = pool(g, b).flatMap((t) => p.trainers[t].party.filter((m) => p.species[m.species])), kinds = new Set<string>()
    for (let n = 0; n < 200 && loans.length < 6; n++) { const t = all[Math.floor(g.random() * all.length)]; if (kinds.has(t.species) && n < 120) continue; kinds.add(t.species); loans.push(createMon(p, t.species, b.level || t.level, g.gd.ppOf, { moves: t.moves, item: t.item, nature: t.nature, evs: t.evs, ability: t.ability, random: g.random })) }
    await ui.say('Choose who you would like to borrow.')
  }
  const from = b.borrow ? loans : mine, able = from.filter((m) => m.egg === undefined).length
  if (able < bring) { await ui.say(`You need ${bring} Pokémon to take part.`); return false }
  const picks = able === from.length && from.length === bring ? from.map((_, i) => i) : await choose(g, from, bring)
  if (!picks) return false
  let done = false
  try {
    const team = picks.map((i) => atLevel(g, structuredClone(from[i]), b.level))
    s.party = team
    done = bracket ? await tournament(g, b, team) : b.shape === 'doors' ? await doors(g, b) : await row(g, b)
    return done
  } finally { s.party = mine; s.last = done ? 'win' : (s.last ?? last) }
}

async function row(g: Game, b: SeriesBlock): Promise<boolean> {
  const { s, ui, p } = g
  let left: string[] = [], beaten: Mon[] = []
  for (let won = 0; won < b.battles; won++) {
    for (const m of s.party) healMon(p, m, g.gd.ppOf)
    if (won && b.borrow && beaten.length && (await ui.ask('Swap one of yours for one of theirs?'))) {
      const own = await ui.party({ title: 'Give back which one?' }), team = s.party
      if (own >= 0) {
        s.party = beaten
        let take = -1
        try { take = await ui.party({ title: 'And take which one?' }) } finally { s.party = team }
        if (take >= 0) { team[own] = beaten[take]; healMon(p, team[own], g.gd.ppOf) }
      }
    }
    if (won && !(await ui.ask(`You've won ${won} of ${b.battles}. Ready for the next battle?`))) return false
    // Nobody twice until everyone has had a turn.
    if (!left.length) left = pool(g, b)
    const t = bossNow(g, b) ?? p.trainers[left.splice(Math.floor(g.random() * left.length), 1)[0]], mons = teamFor(g, t, b)
    if (!(await face(g, b, t, mons))) return false
    beaten = mons
    count(g, b)
  }
  return true
}

/* --------------------------------------------------------- tournament */

interface Entrant { name: string; trainer: Trainer | null; mons: Mon[]; might: number }
async function tournament(g: Game, b: SeriesBlock, team: Mon[]): Promise<boolean> {
  const { s, ui, p } = g, rounds = Math.min(4, b.battles), who = pool(g, b), size = 2 ** rounds, boss = bossNow(g, b)
  const might = (mons: Mon[]) => mons.reduce((n, m) => n + Object.values(p.species[m.species].stats).reduce((a, x) => a + x, 0), 0)
  const enter = (t: Trainer): Entrant => { const mons = teamFor(g, t, b, Math.max(b.team, b.bring ?? b.team)); return { name: t.name, trainer: t, mons, might: might(mons) } }
  const me: Entrant = { name: s.name.trim() || 'You', trainer: null, mons: team, might: 0 }
  let list: Entrant[] = [me]
  // Everyone once, and again only when there aren't enough.
  while (list.length < size) list.push(...pickSome(g, who, size - list.length).map((id) => enter(p.trainers[id])))
  // Someone special is only ever met at the very end, on the other side.
  if (boss) list[size - 1] = { ...enter(boss), might: Infinity }
  const others = boss ? list.slice(1, -1) : list.slice(1)
  list = [me, ...pickSome(g, others, others.length), ...(boss ? [list[size - 1]] : [])]
  for (let r = 0; r < rounds; r++) {
    const foe = list[1], name = r === rounds - 1 ? 'The final' : r === rounds - 2 ? 'The semi-finals' : `Round ${r + 1}`
    for (;;) {
      await ui.say(`${name}! Your opponent is ${foe.name}.`, { hold: true })
      const k = await ui.choose(['Battle!', `Look at ${foe.name}`, 'See the matches', 'Drop out'], { y: 2 })
      ui.drop()
      if (k === 1) { await look(g, foe); continue }
      if (k === 2) { await matches(g, name, list); continue }
      if (k !== 0) { if (await ui.ask('Really drop out of the tournament?')) return false; continue }
      const mine = await choose(g, team, Math.min(b.team, team.length), 'Send out')
      if (!mine) continue
      for (const m of [...team, ...foe.mons]) healMon(p, m, g.gd.ppOf)
      s.party = mine.map((i) => team[i])
      const won = await face(g, b, foe.trainer!, pickSome(g, foe.mons, b.team))
      s.party = team
      if (!won) return false
      break
    }
    count(g, b)
    // The other matches are settled by strength, with a good helping of luck.
    list = list.flatMap((x, i) => { if (i % 2) return []; if (!i) return [me]; const y = list[i + 1]; return [x.might === Infinity || (y.might !== Infinity && g.random() < x.might ** 3 / (x.might ** 3 + y.might ** 3)) ? x : y] })
  }
  return true
}
async function pause(g: Game) { do await g.frame(); while (!g.input.hit('a') && !g.input.hit('b')); g.input.swallow(); g.sound.play('move') }
async function look(g: Game, e: Entrant) {
  const { c, W, H, p } = g
  await g.images.all(e.mons.map((m) => p.species[m.species].sprites.icon ?? p.species[m.species].sprites.front))
  const close = g.overlay(() => {
    panel(c, 4, 4, W - 8, H - 8)
    drawText(c, `${e.trainer?.title ? `${e.trainer.title} ` : ''}${e.name}`, 16, 14)
    e.mons.forEach((m, i) => {
      const s = p.species[m.species], y = 34 + i * 24
      if (y > H - 22) return
      g.ui.icon(m, 14, y - 14)
      drawText(c, monName(p, m), 46, y); drawText(c, s.types.filter(Boolean).map((t) => g.kind(t)[0]).join(' / '), W - 16, y, { align: 'right' })
    })
  })
  try { await pause(g) } finally { close() }
}
async function matches(g: Game, name: string, list: Entrant[]) {
  const { c, W, H } = g, close = g.overlay(() => {
    panel(c, 4, 4, W - 8, H - 8)
    drawText(c, name, W / 2, 12, { align: 'center' })
    for (let i = 0; i < list.length; i += 2) { const y = 30 + (i / 2) * LINE; drawText(c, list[i].name, W / 2 - 14, y, { align: 'right', ...(i ? {} : { color: '#b83888' }) }); drawText(c, 'v', W / 2, y, { align: 'center' }); drawText(c, list[i + 1].name, W / 2 + 14, y) }
  })
  try { await pause(g) } finally { close() }
}

/* -------------------------------------------------------------- doors */

type Behind = 'trainer' | 'strong' | 'wild' | 'rest' | 'trap' | 'nothing'
const CHANCES: [Behind, number][] = [['trainer', 26], ['strong', 9], ['wild', 20], ['rest', 13], ['trap', 14], ['nothing', 18]]
const HINTS: Record<Behind, string> = {
  trainer: 'You can hear someone walking up and down', strong: 'Something about it makes your hair stand on end', wild: 'Something is rustling about', rest: 'You can smell fresh tea', trap: 'There is a strange, sweet smell', nothing: "It's perfectly quiet",
}
const DOORS = ['Left', 'Middle', 'Right']
/** Rooms with three doors each. Nobody is healed between them, except behind the right door. */
async function doors(g: Game, b: SeriesBlock): Promise<boolean> {
  const { s, ui, p } = g, heal = (half: boolean) => {
    for (const m of s.party) { if (!half) { healMon(p, m, g.gd.ppOf); continue } if (m.hp > 0) { const max = createdHp(g, m); m.hp = Math.min(max, m.hp + Math.ceil(max / 2)) } }
    g.sound.play('heal')
  }
  const wild = pool(g, b).flatMap((t) => p.trainers[t].party.map((m) => m.species)).filter((x) => p.species[x])
  let calm = 0
  for (let room = 0; room < b.battles; room++) {
    const boss = bossNow(g, b)
    const behind = DOORS.map((): Behind => {
      if (boss) return 'strong'
      let n = g.random() * 100
      const kind = CHANCES.find(([, k]) => (n -= k) < 0)?.[0] ?? 'nothing'
      // Never so many quiet rooms that the walk is nothing but a walk.
      return calm >= 3 && (kind === 'nothing' || kind === 'rest') ? 'trainer' : kind
    })
    const told = Math.floor(g.random() * 3)
    for (;;) {
      await ui.say(boss ? `Room ${room + 1}. There's only one way on.` : `Room ${room + 1} of ${b.battles}. ${HINTS[behind[told]]} behind the ${DOORS[told].toLowerCase()} door.`, { hold: true })
      const k = await ui.choose([...(boss ? ['Go on'] : DOORS), 'Pokémon', 'Give up'], { y: 2 })
      ui.drop()
      const doorsHere = boss ? 1 : 3
      if (k === doorsHere) { await ui.party(); continue }
      if (k < 0 || k > doorsHere) { if (await ui.ask('Give up and go back?')) return false; continue }
      g.sound.play('door')
      await g.fadeTo(1); void g.fadeTo(0).catch(() => {})
      const what = behind[k]
      calm = what === 'nothing' || what === 'rest' ? calm + 1 : 0
      if (what === 'trainer' || what === 'strong') {
        const list = pool(g, b), t = boss ?? p.trainers[list[Math.floor((what === 'strong' ? 0.75 + g.random() * 0.25 : g.random()) * list.length)]]
        if (!(await face(g, b, t, teamFor(g, t, b)))) return false
        if (what === 'strong' && !boss) { await ui.say('That was a tough one! Your Pokémon are given a rest.'); heal(false) }
      } else if (what === 'wild') {
        const mon = atLevel(g, g.make(wild[Math.floor(g.random() * wild.length)], b.level || Math.max(...s.party.map((m) => m.level))), 0)
        if ((await g.fight([mon], null, musicFor(p, 'wild'), true, { noExp: true, noItems: true, sealed: true })) === 'lose') return false
      } else if (what === 'rest') { heal(g.random() < 0.5); await ui.say('Someone offers you a seat and some tea. Your Pokémon feel better!') }
      else if (what === 'trap') {
        const well = s.party.filter((m) => m.hp > 0 && !m.status), hit = pickSome(g, well, 1 + Math.floor(g.random() * 2)), kind = (['tox', 'par', 'brn', 'slp', 'frz'] as const)[Math.floor(g.random() * 5)]
        const immune = (m: Mon) => { const t = p.species[m.species].types; return (kind === 'tox' && (t.includes('Poison') || t.includes('Steel'))) || (kind === 'brn' && t.includes('Fire')) || (kind === 'frz' && t.includes('Ice')) || (kind === 'par' && t.includes('Electric')) }
        for (const m of hit) if (!immune(m)) m.status = kind
        g.sound.play('down')
        const got = hit.filter((m) => m.status)
        await ui.say(got.length ? `A wild Pokémon springs out of the dark! ${got.map((m) => monName(p, m)).join(' and ')} ${kind === 'slp' ? 'fell asleep' : `${got.length > 1 ? 'were' : 'was'} ${{ tox: 'badly poisoned', par: 'paralyzed', brn: 'burned', frz: 'frozen' }[kind]}`}!` : 'A wild Pokémon springs out of the dark, but nobody is hurt!')
      } else await ui.say('There is nobody here.')
      break
    }
    count(g, b)
  }
  return true
}
const createdHp = (g: Game, m: Mon) => { const x = structuredClone(m); healMon(g.p, x, g.gd.ppOf); return x.hp }

/* --------------------------------------------------------------- maze */

/** Lays pieces out in a square, then finds a start, a way up, and room for everyone. */
export function buildMaze(p: Project, pieces: GameMap[], random: () => number, o: { trainers: string[]; items: string[] }): { map: GameMap; start: { x: number; y: number }; exit: { x: number; y: number } } | null {
  const [a] = pieces
  if (!a) return null
  const same = pieces.filter((m) => m.w === a.w && m.h === a.h && m.tilesets.join() === a.tilesets.join()), nx = Math.max(1, Math.min(4, Math.floor(36 / a.w))), ny = Math.max(1, Math.min(4, Math.floor(36 / a.h))), w = a.w * nx, h = a.h * ny
  const int = (n: number) => Math.floor(random() * n)
  const map: GameMap = { ...structuredClone({ ...a, objects: [], forms: undefined }), id: MAZE, name: '', w, h, connections: {}, solid: Array(w * h).fill(0), edges: {}, layers: { ground: Array(w * h).fill(0), detail: Array(w * h).fill(0), over: Array(w * h).fill(0) }, indoor: true, dark: true, backdrop: 'cave', dive: undefined, surface: undefined, hole: undefined, landing: null }
  const best = { cells: [] as number[] }
  for (let go = 0; go < 12 && best.cells.length < (w * h) / 4; go++) {
    const layout = Array.from({ length: nx * ny }, () => same[int(same.length)]), m = { ...map, solid: [...map.solid], edges: {} as Record<number, number>, layers: { ground: [...map.layers.ground], detail: [...map.layers.detail], over: [...map.layers.over] } }
    layout.forEach((q, k) => { for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const i = y * a.w + x, j = (Math.floor(k / nx) * a.h + y) * w + (k % nx) * a.w + x; for (const l of LAYERS) m.layers[l][j] = q.layers[l][i]; m.solid[j] = q.solid[i]; if (q.edges?.[i]) m.edges[j] = q.edges[i] } })
    const seen = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) { if (seen[i]) continue; const area = walk(p, m, i); for (const c of area.keys()) seen[c] = 1; if (area.size > best.cells.length) { best.cells = [...area.keys()]; Object.assign(map, m) } }
  }
  if (best.cells.length < 4) return null
  const at = (i: number) => ({ x: i % w, y: Math.floor(i / w) }), start = best.cells[int(best.cells.length)], far = walk(p, map, start), order = [...far.entries()].sort((x, y) => y[1] - x[1]), exit = order[int(Math.max(1, Math.floor(order.length / 6)))][0]
  const taken = new Set([start, exit]), sprite = p.characters[p.start.sprite] ? p.start.sprite : Object.keys(p.characters)[0]
  const spots = () => { for (let n = 0; n < 60; n++) { const i = best.cells[int(best.cells.length)]; if (!taken.has(i) && (far.get(i) ?? 0) > 4) return i } return -1 }
  o.trainers.forEach((id, n) => {
    const i = spots()
    if (i < 0) return
    // Never in the only way through.
    if (!walk(p, map, start, new Set([...taken].filter((c) => c !== start && c !== exit).concat(i))).has(exit)) return
    taken.add(i)
    const t = p.trainers[id]
    map.objects.push({ kind: 'character', id: `foe${n}`, name: t.name, ...at(i), sprite: p.characters[t.walk ?? ''] ? t.walk! : sprite, dir: (['up', 'down', 'left', 'right'] as const)[int(4)], movement: 'look', script: [], trainer: { id, sight: 3 }, showIf: null } satisfies CharacterObject)
  })
  o.items.forEach((item, n) => { const i = spots(); if (i >= 0) { taken.add(i); map.objects.push({ kind: 'item', id: `find${n}`, name: '', ...at(i), item, qty: 1, showIf: null } satisfies ItemObject) } })
  return { map, start: at(start), exit: at(exit) }
}
/** Every tile that can be walked to from here, with how far it is. */
function walk(p: Project, m: GameMap, from: number, blocked?: Set<number>): Map<number, number> {
  const ok = (x: number, y: number) => { const k = kindAt(p, m, x, y); return k === 'floor' || k === 'cave' || k === 'grass' }
  const out = new Map<number, number>()
  if (!ok(from % m.w, Math.floor(from / m.w))) return out
  out.set(from, 0)
  const queue = [from]
  for (const i of queue) {
    const x = i % m.w, y = Math.floor(i / m.w)
    for (const [dx, dy] of Object.values(DELTA)) {
      const a = x + dx, b = y + dy, j = b * m.w + a
      if (a < 0 || b < 0 || a >= m.w || b >= m.h || out.has(j) || blocked?.has(j) || !ok(a, b)) continue
      const e = m.edges ?? {}
      if (dx > 0 ? (e[i] ?? 0) & 1 : dx < 0 ? (e[j] ?? 0) & 1 : dy > 0 ? (e[i] ?? 0) & 2 : (e[j] ?? 0) & 2) continue
      out.set(j, out.get(i)! + 1)
      queue.push(j)
    }
  }
  return out
}

export async function enterMaze(g: Game, b: SeriesBlock): Promise<boolean> {
  const { s, p, ui } = g, size = Math.min(6, b.team), me = g.world.player
  if (!usable(p, b).length || !(b.pieces ?? []).some((x) => p.maps[x])) return false
  if (s.party.filter((m) => m.egg === undefined).length < size) { await ui.say(`You need ${size} Pokémon to take part.`); return false }
  const picks = s.party.length === size ? s.party.map((_, i) => i) : await choose(g, s.party, size)
  if (!picks) return false
  s.maze = { b, floor: 0, exit: { x: 0, y: 0 }, party: s.party, bag: s.bag, met: [], from: { map: s.map, x: me.x, y: me.y, dir: me.dir } }
  s.party = picks.map((i) => atLevel(g, structuredClone(s.party[i]), b.level))
  s.bag = {}
  await nextFloor(g)
  return true
}
/** Up the stairs: the next floor, or out at the top. */
export async function nextFloor(g: Game) {
  const { s, p, ui } = g, z = s.maze!, { b } = z
  if (z.floor) {
    count(g, b)
    const boss = z.floor === b.battles ? bossAtTop(g, b) : null
    if (boss && !(await face(g, b, boss, teamFor(g, boss, b)))) return leaveMaze(g, false)
    if (z.floor >= b.battles) return leaveMaze(g, true)
  }
  z.floor++
  for (const id of z.met) delete s.beaten[id]
  z.met = []
  for (const table of [s.gone, s.done] as Record<string, unknown>[]) for (const k of Object.keys(table)) if (k.startsWith(MAZE)) delete table[k]
  const foes = pickSome(g, pool(g, b).filter((t) => !s.beaten[t]), 3 + Math.min(3, Math.floor(z.floor / 2))), useful = Object.values(p.items).filter((i) => ['heal', 'cure', 'revive', 'pp'].includes(i.effect.kind) && i.price !== undefined).map((i) => i.id)
  const m = buildMaze(p, b.pieces!.map((x) => p.maps[x]).filter(Boolean), g.random, { trainers: foes, items: Array.from({ length: 3 }, () => useful[Math.floor(g.random() * useful.length)]).filter(Boolean) })
  if (!m) return leaveMaze(g, false)
  const wild = pickSome(g, pool(g, b).flatMap((t) => p.trainers[t].party.map((x) => x.species)).filter((x: string) => p.species[x]), 6), level = b.level || Math.max(1, ...s.party.map((x) => x.level))
  m.map.encounters = { rate: 6, list: wild.map((species) => ({ species, min: Math.max(1, level - 5), max: level, weight: 1 })) }
  p.maps[MAZE] = m.map
  z.exit = m.exit
  await g.warp({ map: MAZE, ...m.start, dir: 'down' })
  await ui.say(`Floor ${z.floor} of ${b.battles}. Find the glowing way up!`)
}
const bossAtTop = (g: Game, b: SeriesBlock) => { const n = b.wins ? (g.s.vars[b.wins] ?? 0) : 0; return g.p.trainers[b.bosses?.find((x) => x.at === n)?.trainer ?? ''] ?? null }
export async function leaveMaze(g: Game, won: boolean) {
  const { s } = g, z = s.maze
  if (!z) return
  for (const id of z.met) delete s.beaten[id]
  s.maze = undefined
  s.party = z.party; s.bag = z.bag
  s.repel = 0
  await g.warp(z.from)
  delete g.p.maps[MAZE]
  s.last = won ? 'win' : 'lose'
  await g.run(won ? z.b.then : z.b.else, null)
}
