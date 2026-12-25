/** Calls to and from people the player knows, and what's on television. */
import { drawText } from './font'
import type { Game } from './game'
import { walkBlocks, type SharedEvent } from './project'
import { timeOfDay } from './evolution'
import { holds, hourOf } from './state'
import { panel } from './ui'

/** Everyone who can be called right now. */
export const contacts = (g: Game): SharedEvent[] => Object.values(g.p.events ?? {}).filter((e) => e.phone && e.phone.soon === undefined && holds(g.s, e.phone.when))

/** Rings, and says who it is. */
async function ringing(g: Game, name: string, out: boolean) {
  const { c, W } = g, at = g.ticks
  const close = g.overlay(() => {
    const on = Math.floor((g.ticks - at) / 10) % 2
    panel(c, W / 2 - 62, 26, 124, 30, '#7088c8')
    drawText(c, name || 'Phone', W / 2, 32, { align: 'center' })
    drawText(c, out ? 'Calling…' : on ? '♪  ♪  ♪' : ' ', W / 2, 44, { align: 'center', color: '#707080' })
  })
  try { for (let i = 0; i < 2; i++) { g.sound.play('ring'); await g.wait(34) } } finally { close() }
}
/** Someone calls, as part of a scene. */
export async function call(g: Game, name: string, text: string) {
  await ringing(g, name, false)
  await g.ui.say(text, name ? { name } : {})
}
async function talk(g: Game, e: SharedEvent, out: boolean) {
  await ringing(g, e.name, out)
  if (e.script.length) await g.run(e.script, null, `call/${e.id}`)
  else await g.ui.say('Nobody is answering.')
}
/** The list of people to call. Returns who was chosen. */
export async function phoneBook(g: Game): Promise<(() => Promise<void>) | null> {
  const list = contacts(g)
  let at = 0
  for (;;) {
    at = await g.ui.choose([...list.map((e) => e.name), 'Close'], { initial: at, y: 2, rows: 9 })
    const e = list[at]
    if (!e) return null
    const k = await g.ui.choose(['Call', ...(e.phone!.about ? ['About'] : []), 'Back'], { y: g.H - 74 })
    if (k === 0) return () => talk(g, e, true)
    if (k === 1 && e.phone!.about) await g.ui.say(e.phone!.about, { name: e.name })
  }
}
/** Now and then, someone who likes to talk calls first. */
export function incoming(g: Game): (() => Promise<void>) | null {
  const { s } = g
  if (s.maze || s.safari) return null
  if (!g.world.map.indoor) for (const e of Object.values(g.p.events ?? {})) {
    const n = e.phone?.soon, left = s.due?.[e.id] ?? n
    if (n === undefined || left! < 0 || !holds(s, e.phone!.when)) continue
    const due = ((s.due ??= {})[e.id] = left! - 1)
    if (due >= 0) continue
    s.quiet = 0
    // The scene itself says who is calling, if anyone.
    return () => ([...walkBlocks(e.script)].some((b) => b.t === 'call') ? g.run(e.script, null, `call/${e.id}`) : talk(g, e, false))
  }
  s.quiet = (s.quiet ?? 0) + 1
  if (s.quiet < 300 || g.random() * 100 >= 1) return null
  const list = contacts(g).filter((e) => e.phone!.rings && e.script.length && (e.id !== s.caller || contacts(g).filter((x) => x.phone!.rings).length === 1))
  if (!list.length) return null
  const e = list[Math.floor(g.random() * list.length)]
  s.quiet = 0; s.caller = e.id
  return () => talk(g, e, false)
}

/** Something is always on. These fill in when the maker has written nothing. */
function usual(g: Game): string[] {
  const { s, p } = g, caught = Object.keys(s.owned).length, badges = Object.keys(s.badges).length, lead = s.party.find((m) => m.egg === undefined), place = p.maps[s.map]?.name
  return [
    ...(caught > 1 ? [`Trainer Watch! Today: {player}, who has already caught ${caught} kinds of Pokémon. How many more will it be?`] : []),
    ...(badges ? [`Sports news! {player} now holds ${badges} ${badges === 1 ? 'Badge' : 'Badges'}. Gym Leaders everywhere are getting nervous.`] : []),
    ...(lead ? [`Partners! This week we look at {player} and {lead}. They make a lovely team, don't they?`] : []),
    `And now the weather. It's ${{ morning: 'a fresh morning', day: 'a fine day', evening: 'a mild evening', night: 'a quiet night' }[timeOfDay(hourOf(s))]}${place ? ` in ${place}` : ''}.`,
    "It's a cooking show. Someone is flipping a pancake far too high.",
  ]
}
export async function television(g: Game) {
  const shows = Object.values(g.p.events ?? {}).filter((e) => e.tv && e.script.length && holds(g.s, e.tv.when))
  const fresh = shows.length > 1 ? shows.filter((e) => e.id !== g.s.watched) : shows
  if (fresh.length) { const e = fresh[Math.floor(g.random() * fresh.length)]; g.s.watched = e.id; return e.script }
  const list = usual(g)
  await g.ui.say(list[Math.floor(g.random() * list.length)])
  return null
}
