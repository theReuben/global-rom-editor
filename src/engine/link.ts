/**
 * A line between two copies of a game. How the words travel is up to a Door:
 * the desktop shell uses the home network, and browser tabs talk directly.
 * Nothing that arrives is trusted; `readMon` rebuilds each Pokémon from only
 * what this game knows about.
 */
import { MAX_LEVEL, NATURES, expForLevel } from './battle/formulas'
import type { GameDex } from './battle/dex'
import { maxPp, monStats, zeroStats, type Mon } from './battle/mon'
import { typesOf, STATS, type Project } from './project'

export interface Friend { name: string; at: string }
export interface Wire {
  /** The next thing that arrived, or null when there's nothing yet. */
  take(): unknown
  send(m: object): void
  readonly open: boolean
  close(): void
}
export interface Waiting { /** Set once someone has joined. */ wire: Wire | null; /** Where to find us, to type in by hand. */ where: string; problem?: string; stop(): void }
export interface Door {
  /** `game` keeps different games from finding each other. */
  host(game: string, name: string): Waiting
  find(game: string): Promise<Friend[]>
  join(game: string, at: string): Promise<Wire>
  /** Can an address be typed in? */
  byHand: boolean
}

/** What both copies must agree on for a battle to come out the same. */
export function stampOf(p: Project): string {
  let a = 0x811c9dc5, b = 0x1234567
  const text = JSON.stringify([p.species, p.moves, p.abilities ?? null, p.items, p.rules, p.types ?? null])
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13) }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

const whole = (v: unknown, min: number, max: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : or)
/** Words from outside: short, on one line, and never a fill-in like {player}. */
export const plain = (v: unknown, max = 12) => (typeof v === 'string' ? [...v.replace(/[{}\p{C}]/gu, '').trim()].slice(0, max).join('') : '')

/** A Pokémon sent by someone else, or null when it isn't one of this game's. */
export function readMon(p: Project, gd: GameDex, raw: unknown): Mon | null {
  if (!raw || typeof raw !== 'object') return null
  const { ppOf } = gd, x = raw as Record<string, any>, has = (o: object, k: unknown): k is string => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k)
  if (!has(p.species, x.species)) return null
  const s = p.species[x.species], level = whole(x.level, 1, MAX_LEVEL, 1), stats = (o: any, max: number) => ({ ...zeroStats(), ...Object.fromEntries(STATS.map((k) => [k, whole(o?.[k], 0, max, 0)])) })
  const moves = (Array.isArray(x.moves) ? x.moves : []).slice(0, 4).flatMap((m: any) => {
    if (typeof m?.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(m.id) || !gd.dex.moves.get(m.id).exists) return []
    const ups = whole(m.ups, 0, 3, 0), mine = { id: m.id as string, ...(ups ? { ups } : {}) }
    return [{ ...mine, pp: whole(m.pp, 0, maxPp(ppOf, mine), 0) }]
  })
  if (!moves.length) return null
  const evs = stats(x.evs, 255), sum = STATS.reduce((n, k) => n + evs[k], 0)
  const mon: Mon = {
    uid: /^[a-z0-9]{4,40}$/.test(x.uid) ? x.uid : Math.random().toString(36).slice(2) + Date.now().toString(36),
    species: x.species, nickname: plain(x.nickname), level,
    exp: whole(x.exp, expForLevel(s.growth, level), level < MAX_LEVEL ? expForLevel(s.growth, level + 1) - 1 : expForLevel(s.growth, level), expForLevel(s.growth, level)),
    ivs: stats(x.ivs, 31), evs: sum > 510 ? zeroStats() : evs,
    nature: has(NATURES, x.nature) ? x.nature : Object.keys(NATURES)[0],
    ability: s.abilities.includes(x.ability) ? x.ability : (s.abilities[0] ?? ''),
    gender: s.female === null ? 'N' : x.gender === 'F' && s.female > 0 ? 'F' : s.female >= 100 ? 'F' : 'M',
    shiny: x.shiny === true, moves, hp: 0,
    status: ['brn', 'par', 'slp', 'frz', 'psn', 'tox'].includes(x.status) ? x.status : '',
    item: has(p.items, x.item) ? x.item : '', friendship: whole(x.friendship, 0, 255, 70),
  }
  if (x.egg !== undefined) mon.egg = whole(x.egg, 1, 65535, 2560)
  if (x.met && has(p.maps, x.met.map)) mon.met = { map: x.met.map, level: whole(x.met.level, 0, MAX_LEVEL, level) }
  if (Array.isArray(x.ribbons)) mon.ribbons = x.ribbons.slice(0, 40).map((r) => plain(r, 40)).filter(Boolean)
  if (x.flair && typeof x.flair === 'object') mon.flair = Object.fromEntries((['cool', 'beauty', 'cute', 'smart', 'tough'] as const).map((k) => [k, whole(x.flair[k], 0, 255, 0)]))
  if (typeof x.tera === 'string' && typesOf(p).some((t) => t.id === x.tera)) mon.tera = x.tera
  mon.hp = mon.egg !== undefined ? 0 : whole(x.hp, 0, monStats(p, mon).hp, monStats(p, mon).hp)
  return mon
}

/** Two tabs of the same browser. */
export function tabs(): Door | null {
  if (typeof BroadcastChannel === 'undefined') return null
  const id = () => Math.random().toString(36).slice(2)
  const line = (name: string, me: string, them: string): Wire => {
    const ch = new BroadcastChannel(name), inbox: unknown[] = []
    let open = true
    const bye = () => { if (open) { ch.postMessage({ from: me, bye: true }); open = false; ch.close() } }
    ch.onmessage = (e) => { if (e.data?.from !== them) return; if (e.data.bye) { open = false; ch.close() } else inbox.push(e.data.m) }
    if (typeof addEventListener === 'function') addEventListener('pagehide', bye)
    return { take: () => inbox.shift() ?? null, send: (m) => { if (open) ch.postMessage({ from: me, m }) }, get open() { return open || inbox.length > 0 }, close: bye }
  }
  return {
    byHand: false,
    host(game, name) {
      const me = id(), hall = new BroadcastChannel(`friends:${game}`), w: Waiting = { wire: null, where: '', stop: () => hall.close() }
      hall.onmessage = ({ data }) => {
        if (data?.ask) hall.postMessage({ here: me, name })
        if (data?.join === me && !w.wire) { w.wire = line(`${me}:${data.from}`, me, data.from); hall.postMessage({ yes: data.from }) }
      }
      return w
    },
    find: (game) => new Promise((ok) => {
      const hall = new BroadcastChannel(`friends:${game}`), found: Friend[] = []
      hall.onmessage = ({ data }) => { if (typeof data?.here === 'string') found.push({ at: data.here, name: plain(data.name) }) }
      hall.postMessage({ ask: true })
      setTimeout(() => { hall.close(); ok(found) }, 400)
    }),
    join: (game, at) => new Promise((ok, no) => {
      const me = id(), hall = new BroadcastChannel(`friends:${game}`), wire = line(`${at}:${me}`, me, at)
      const late = setTimeout(() => { hall.close(); wire.close(); no(new Error('They are no longer there.')) }, 1500)
      hall.onmessage = ({ data }) => { if (data?.yes === me) { clearTimeout(late); hall.close(); ok(wire) } }
      hall.postMessage({ join: at, from: me })
    }),
  }
}

/** What the desktop shell offers a page; it can only pass text back and forth. */
export interface ShellLink {
  host(game: string, name: string): Promise<string>
  find(game: string): Promise<Friend[]>
  join(game: string, at: string): Promise<void>
  send(text: string): void
  close(): void
  on(f: (what: 'open' | 'text' | 'closed', text: string) => void): void
}
export function network(shell: ShellLink): Door {
  let inbox: unknown[] = [], open = false, arrived: (() => void) | null = null
  shell.on((what, text) => {
    if (what === 'open') { inbox = []; open = true; arrived?.() }
    if (what === 'closed') open = false
    if (what === 'text') try { inbox.push(JSON.parse(text)) } catch { /* not ours */ }
  })
  const wire = (): Wire => ({ take: () => inbox.shift() ?? null, send: (m) => { if (open) shell.send(JSON.stringify(m)) }, get open() { return open || inbox.length > 0 }, close: () => { open = false; shell.close() } })
  return {
    byHand: true,
    host(game, name) {
      const w: Waiting = { wire: null, where: '', stop: () => { arrived = null; if (!w.wire) shell.close() } }
      arrived = () => { arrived = null; w.wire = wire() }
      shell.host(game, name).then((at) => { w.where = at }, () => { w.problem = "This computer wouldn't let the game wait for a friend." })
      return w
    },
    find: (game) => shell.find(game),
    async join(game, at) { await shell.join(game, at); return wire() },
  }
}
