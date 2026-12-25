/** Playing with someone on another computer: finding them, trading and battling. */
import { monName, healMon, type Mon } from './battle/mon'
import { BattleScene } from './battle/scene'
import { evolutionFor } from './evolution'
import type { Game } from './game'
import { plain, readMon, stampOf, type Door, type Waiting, type Wire } from './link'
import { musicFor, type Trainer } from './project'

type Said = Record<string, any>
const GONE = 'Your friend is no longer there.'
/** Items that stand in for trading also work when a real trade happens. */
const CORD = 'linkingcord'

export async function playTogether(g: Game, door: Door | undefined) {
  const { ui } = g
  if (!door) return ui.say('Playing with a friend works in the finished game.')
  if (!g.s.party.length) return ui.say('You need a Pokémon before you can play with a friend.')
  const at = await ui.choose(['Wait for a friend', 'Look for a friend', ...(door.byHand ? ['Type an address'] : []), 'Cancel'], { y: 2 })
  let wire: Wire | null = null
  if (at === 0) wire = await waitFor(g, door)
  else if (at === 1) wire = await lookFor(g, door)
  else if (at === 2 && door.byHand) wire = await typeIn(g, door)
  if (!wire) return
  try { await together(g, wire, at === 0 ? 0 : 1) } finally { wire.close() }
}

/** Shows what's going on until `done`; false when the player backs out. */
async function until(g: Game, text: () => string, done: () => boolean): Promise<boolean> {
  let shown = text()
  await g.ui.say(shown, { hold: true, auto: 1 })
  try {
    while (!done()) {
      await g.frame()
      if (g.input.hit('b')) { g.input.swallow(); g.sound.play('cancel'); return false }
      if (text() !== shown) { shown = text(); g.ui.drop(); await g.ui.say(shown, { hold: true, auto: 1 }) }
    }
    return true
  } finally { g.ui.drop() }
}
async function waitFor(g: Game, door: Door): Promise<Wire | null> {
  const w: Waiting = door.host(g.p.id, g.s.name)
  const ok = await until(g, () => `Waiting for a friend…${w.where ? ` You are at ${w.where}.` : ''}`, () => !!w.wire || !!w.problem)
  w.stop()
  if (w.problem) await g.ui.say(w.problem)
  return ok ? w.wire : (w.wire?.close(), null)
}
const reach = async (g: Game, door: Door, at: string): Promise<Wire | null> => {
  let wire: Wire | null = null, failed = false, gone = false
  door.join(g.p.id, at).then((x) => { if (gone) x.close(); else wire = x }, () => { failed = true })
  const ok = await until(g, () => 'Calling…', () => !!wire || failed)
  gone = !ok
  if (failed) await g.ui.say("Couldn't reach them. Check that they chose “Wait for a friend” and that you're on the same network.")
  return ok ? wire : null
}
async function lookFor(g: Game, door: Door): Promise<Wire | null> {
  let found: { name: string; at: string }[] | null = null
  door.find(g.p.id).then((l) => { found = l }, () => { found = [] })
  if (!(await until(g, () => 'Looking for friends…', () => !!found))) return null
  const list = (found ?? []) as { name: string; at: string }[]
  if (!list.length) { await g.ui.say('Nobody was found. Your friend needs this same game, on the same network, and to choose “Wait for a friend”.'); return null }
  await g.ui.say('Who would you like to play with?', { hold: true })
  const i = await g.ui.choose(list.map((f) => plain(f.name) || 'Someone'), { above: g.H - 48 })
  g.ui.drop()
  return i < 0 ? null : reach(g, door, list[i].at)
}
async function typeIn(g: Game, door: Door): Promise<Wire | null> {
  const at = (await g.ui.typeName("Your friend's address?", '', 21)).trim()
  return at ? reach(g, door, at) : null
}

/** One side of the conversation. Each question is answered in the order it was asked. */
export class Talk {
  name = 'Your friend'
  constructor(private g: Game, readonly wire: Wire) {}
  say(m: Said) { this.wire.send(m) }
  /** The next thing of this kind; null when they've gone or the player gave up waiting. */
  async hear(kind: string, text = `Waiting for ${this.name}…`): Promise<Said | null> {
    let got: Said | null = null
    const ready = () => { if (!got) { const m = this.wire.take() as Said | null; if (m && typeof m === 'object') got = m } return !!got || !this.wire.open }
    if (!ready() && !(await until(this.g, () => text, ready))) { this.wire.close(); return null }
    return got && (got as Said).k === kind ? got : null
  }
}

async function together(g: Game, wire: Wire, seat: 0 | 1) {
  const { ui, p, s } = g, t = new Talk(g, wire), stamp = stampOf(p)
  t.say({ k: 'hello', v: 1, stamp, name: s.name })
  const hi = await t.hear('hello')
  if (!hi) return ui.say(GONE)
  t.name = plain(hi.name) || 'Your friend'
  if (hi.v !== 1 || hi.stamp !== stamp) return ui.say(`${t.name} has a different version of this game. You both need the same one.`)
  g.sound.play('item')
  await ui.say(`You're playing with ${t.name}!`)
  const all = ['battle', 'double', 'trade', 'leave'], names = ['Battle', 'Double battle', 'Trade', 'Leave']
  for (;;) {
    await ui.say('What would you like to do together?', { hold: true })
    const i = await ui.choose(names, { above: g.H - 48 })
    ui.drop()
    const want = all[i] ?? 'leave'
    t.say({ k: 'want', what: want })
    if (want === 'leave') return
    const theirs = await t.hear('want')
    if (!theirs || !all.includes(theirs.what)) return ui.say(GONE)
    if (theirs.what === 'leave') return ui.say(`${t.name} left.`)
    if (theirs.what !== want) { await ui.say(`${t.name} chose “${names[all.indexOf(theirs.what)]}”. You both need to choose the same.`); continue }
    if (!(await (want === 'trade' ? trade(g, t) : battle(g, t, seat, want === 'double')))) return wire.open ? undefined : ui.say(GONE)
  }
}

/** False when the line was lost. */
async function battle(g: Game, t: Talk, seat: 0 | 1, double: boolean): Promise<boolean> {
  const { p, s } = g, fit = (l: Mon[]) => l.filter((m) => m.egg === undefined).map((m) => { const c = structuredClone(m); healMon(p, c, g.gd.ppOf); return c })
  const mine = fit(s.party), dice = [0, 0, 0, 0].map(() => Math.floor(Math.random() * 65536))
  t.say({ k: 'team', mons: mine, dice })
  const m = await t.hear('team')
  if (!m) return false
  // Both rebuild both teams the same way, so nothing sent can differ from what is used.
  const read = (l: unknown) => (Array.isArray(l) ? l.slice(0, 6).map((x) => readMon(p, g.gd, x)) : []), own = fit(read(mine) as Mon[]), raw = read(m.mons)
  if (!raw.length || raw.some((x) => !x) || !Array.isArray(m.dice) || m.dice.length !== 4 || !m.dice.every((n: unknown) => Number.isInteger(n))) return false
  const theirs = fit(raw as Mon[])
  if (!own.length || !theirs.length) { await g.ui.say('You both need a Pokémon that can battle.'); return true }
  if (double && (own.length < 2 || theirs.length < 2)) { await g.ui.say('You both need two Pokémon for a double battle.'); return true }
  const seed = dice.map((n, i) => (n + m.dice[i]) & 65535) as [number, number, number, number]
  const rival: Trainer = { id: 'friend', name: t.name, title: '', sprite: '', party: [], money: 0, before: '', defeat: '', after: '', skill: 'easy', music: '' }
  const kept = s.party
  s.party = own
  g.sound.music(musicFor(p, 'trainer'))
  try {
    const scene = new BattleScene(g)
    await scene.run({ party: own, foes: theirs, trainer: rival, double, seed, noExp: true, friend: { seat } }, t)
  } finally { s.party = kept; g.sound.music(g.world.map.music) }
  return t.wire.open
}

async function trade(g: Game, t: Talk): Promise<boolean> {
  const { ui, p, s } = g
  const i = await ui.party({ title: 'Offer which Pokémon?', ok: () => true })
  t.say({ k: 'offer', mon: i < 0 ? null : s.party[i] })
  const o = await t.hear('offer')
  if (!o) return false
  if (i < 0) return true
  if (!o.mon) { await ui.say(`${t.name} decided not to trade.`); return true }
  const theirs = readMon(p, g.gd, o.mon), mine = s.party[i]
  let yes = false
  if (!theirs) await ui.say(`Your game doesn't have the Pokémon ${t.name} offered.`)
  else if (theirs.egg !== undefined && !s.party.some((m, k) => k !== i && m.egg === undefined)) await ui.say('That would leave you with nobody who can battle.')
  else {
    await g.images.all([p.species[theirs.species].sprites.front, p.species[theirs.species].sprites.icon])
    for (;;) {
      await ui.say(`Trade ${monName(p, mine)} for ${t.name}'s ${monName(p, theirs)}${theirs.egg === undefined ? `, Lv. ${theirs.level}` : ''}?`, { hold: true })
      const n = await ui.choose(['Trade', 'Look closer', 'No'], { above: g.H - 48 })
      ui.drop()
      if (n !== 1) { yes = n === 0; break }
      await ui.summary([theirs], 0)
    }
  }
  t.say({ k: 'deal', yes })
  const d = await t.hear('deal')
  if (!d) return false
  if (!yes || !theirs) return true
  if (d.yes !== true) { await ui.say(`${t.name} changed their mind.`); return true }
  // Kept under a new name if they had it from us, so nothing is in two places.
  if ([...s.party, ...s.box].some((m) => m !== mine && m.uid === theirs.uid)) theirs.uid += 'x'
  s.party[i] = theirs
  if (theirs.egg === undefined) s.seen[theirs.species] = s.owned[theirs.species] = true
  await ui.say(`{player} sent ${monName(p, mine)}…`, { auto: 40 })
  g.sound.play('caught')
  await ui.say(`…and received ${monName(p, theirs)}!`)
  if (theirs.egg === undefined) {
    const around = { party: s.party }, type = (id: string) => g.gd.move(id).type, evo = evolutionFor(p, theirs, around, type, CORD)
    if (evo) await g.evolve(theirs, evo, false)
  }
  // Saved at once: a trade can't be taken back by starting again.
  await g.keep()
  return true
}
