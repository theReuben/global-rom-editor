/** Full-screen pages: Pokédex, storage, the player's card and the region map. */
import { monName, monStats, type Mon } from './battle/mon'
import { drawText, LINE, wrapText } from './font'
import type { Game } from './game'
import { spriteFrame } from './images'
import { cellSlot, cellTile, type Species } from './project'
import { landingOf, regionOf, type Placed } from './region'
import { addItem } from './state'
import { badge, BLUE, frameOf, hpBar, INK, panel, SOFT, statusBadge } from './ui'

/** The Pokédex lists each kind once; other forms share its number. */
export function dexList(g: Game): Species[] {
  const byNum = new Map<number, Species>()
  for (const s of Object.values(g.p.species).sort((a, b) => a.num - b.num)) if (!byNum.has(s.num) || (byNum.get(s.num)!.form && !s.form)) byNum.set(s.num, s)
  return [...byNum.values()]
}
const formsOf = (g: Game, s: Species) => Object.values(g.p.species).filter((x) => x.num === s.num)
export const dexCount = (g: Game, what: 'seen' | 'owned') => dexList(g).filter((s) => formsOf(g, s).some((x) => g.s[what][x.id])).length
export const clock = (seconds: number) => `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`

const header = (g: Game, t: string, right = '') => {
  g.c.fillStyle = '#383450'; g.c.fillRect(0, 0, g.W, 17)
  drawText(g.c, t, 8, 5, { color: '#fff', shadow: '#6c6890' })
  if (right) drawText(g.c, right, g.W - 8, 5, { color: '#fff', shadow: '#6c6890', align: 'right' })
}
/** What arrow was pressed this tick, as a step. */
const step = (g: Game): [number, number] => [g.input.hit('right') ? 1 : g.input.hit('left') ? -1 : 0, g.input.hit('down') ? 1 : g.input.hit('up') ? -1 : 0]
const leave = (g: Game) => { if (!g.input.hit('b') && !g.input.hit('start')) return false; g.input.swallow(); g.sound.play('cancel'); return true }

export async function pokedex(g: Game) {
  const known = new Map<string, { species: Species; seen: boolean; owned: boolean }>()
  // Numbered up to the last one met, so what's missing shows as gaps.
  const all = dexList(g).map((species) => { const f = formsOf(g, species); const e = { species, seen: f.some((x) => g.s.seen[x.id]), owned: f.some((x) => g.s.owned[x.id]) }; known.set(species.id, e); return e })
  const last = all.reduce((n, e, i) => (e.seen ? i : n), -1), list = all.slice(0, last + 1)
  const seen = list.filter((e) => e.seen).length, owned = list.filter((e) => e.owned).length
  let i = Math.max(0, list.findIndex((e) => e.seen)), top = 0
  const rows = Math.floor((g.H - 30) / LINE), wide = g.W - 100
  const close = g.overlay(() => {
    g.ui.screen('#c05848')
    header(g, 'Pokédex', `Seen ${seen}  Caught ${owned}`)
    panel(g.c, 4, 21, 88, g.H - 25)
    const cur = list[i]
    if (!cur) { drawText(g.c, 'Nobody yet.', 48, 70, { align: 'center', color: SOFT }); return }
    if (cur.seen) portrait(g, cur.species, 48, g.H - 40)
    else drawText(g.c, '?', 48, 70, { align: 'center', scale: 3, color: '#c8c4d8' })
    drawText(g.c, `No. ${String(cur.species.num).padStart(3, '0')}`, 48, g.H - 22, { align: 'center', color: SOFT })
    panel(g.c, 96, 21, wide, g.H - 25)
    for (let r = 0; r < rows && list[top + r]; r++) {
      const e = list[top + r], y = 28 + r * LINE
      if (top + r === i) { g.c.fillStyle = '#f8d8c8'; g.c.fillRect(100, y - 3, wide - 8, LINE) }
      drawText(g.c, String(e.species.num).padStart(3, '0'), 104, y, { color: SOFT })
      drawText(g.c, e.seen ? e.species.name : '— — —', 130, y, { color: e.seen ? INK : '#b0acc0' })
      if (e.owned) { g.c.fillStyle = '#e05848'; g.c.fillRect(g.W - 18, y, 7, 3); g.c.fillStyle = '#383450'; g.c.fillRect(g.W - 18, y + 3, 7, 1); g.c.fillStyle = '#d8d8e0'; g.c.fillRect(g.W - 18, y + 4, 7, 3) }
    }
  })
  try {
    for (;;) {
      await g.frame()
      const [dx, dy] = step(g), n = Math.max(0, Math.min(list.length - 1, i + dy + dx * rows))
      if (n !== i) { i = n; g.sound.play('move') }
      top = Math.max(Math.min(top, i), i - rows + 1)
      if (leave(g)) return
      if (g.input.hit('a') && list[i]?.seen) {
        g.input.swallow(); g.sound.play('select')
        const met = list.filter((e) => e.seen)
        i = list.indexOf(met[await dexPage(g, met, met.indexOf(list[i]))])
      }
    }
  } finally { close() }
}

function portrait(g: Game, s: Species, x: number, foot: number) {
  const img = g.images.get(s.sprites.front)
  if (!img) return
  const f = frameOf(img)
  g.c.drawImage(img, 0, 0, f.w, f.h, Math.round(x - f.w / 2), foot - g.images.baseline(s.sprites.front), f.w, f.h)
}

/** One Pokémon's entry; up and down go through the others met. Returns where it ended. */
export async function dexPage(g: Game, list: { species: Species; owned: boolean }[], at: number): Promise<number> {
  let i = at, page = 0, places: string[] = []
  const show = () => { g.cry(list[i].species.id); places = foundAt(g, list[i].species) }
  show()
  const close = g.overlay(() => {
    const { species: s, owned } = list[i]
    g.ui.screen('#c05848')
    header(g, page ? 'Where to find it' : 'Pokédex', page ? 'Entry: left' : 'Area: right')
    panel(g.c, 4, 21, g.W - 8, 74)
    portrait(g, s, 48, 91)
    drawText(g.c, `No. ${String(s.num).padStart(3, '0')}  ${s.name}`, 96, 31, { color: BLUE })
    drawText(g.c, owned && s.category ? `${s.category} Pokémon` : '????? Pokémon', 96, 45)
    s.types.forEach((t, k) => badge(g.c, ...g.kind(t), 96 + k * 42, 58, 40))
    drawText(g.c, owned ? `${s.height} m   ${s.weight} kg` : '??? m   ??? kg', 96, 76, { color: SOFT })
    panel(g.c, 4, 97, g.W - 8, g.H - 101)
    const text = page ? (places.length ? places.join(', ') : 'Nowhere known.') : owned ? s.dex || 'Nothing is written here yet.' : 'Catch it to learn more.'
    wrapText(text, g.W - 34).slice(0, 4).forEach((l, k) => drawText(g.c, l, 16, 104 + k * 13))
  })
  try {
    for (;;) {
      await g.frame()
      const [dx, dy] = step(g)
      if (dx) { page = dx > 0 ? 1 : 0; g.sound.play('move') }
      if (dy && list[i + dy]) { i += dy; show() }
      if (g.input.hit('a')) { g.input.swallow(); return i }
      if (leave(g)) return i
    }
  } finally { close() }
}
/** Places it lives that the player has been to. */
function foundAt(g: Game, s: Species): string[] {
  const out = new Set<string>()
  for (const m of Object.values(g.p.maps))
    if (g.s.visited[m.id] && [...m.encounters.list, ...(m.night?.list ?? []), ...(m.water?.list ?? []), ...(m.fishing ?? [])].some((e) => e.species === s.id)) out.add(m.name)
  for (const r of g.s.roaming ?? []) if (r.mon.species === s.id && g.s.seen[s.id] && g.p.maps[r.map]) out.add(g.p.maps[r.map].name)
  return [...out]
}

export async function playerCard(g: Game) {
  const { p, s, W, H } = g, badges = p.badges ?? []
  await g.images.all(badges.map((b) => b.icon))
  const total = dexList(g).length
  const close = g.overlay(() => {
    g.ui.screen('#5878b0')
    panel(g.c, 6, 6, W - 12, H - 12, '#c8a048')
    drawText(g.c, s.name, 18, 18, { color: BLUE, scale: 2 })
    const row = (k: number, a: string, b: string) => { drawText(g.c, a, 18, 42 + k * 15, { color: SOFT }); drawText(g.c, b, W - 84, 42 + k * 15, { align: 'right' }) }
    row(0, 'Money', `$${s.money}`); row(1, 'Pokédex', `${dexCount(g, 'owned')}/${total}`); row(2, 'Time played', clock(s.seconds)); if (s.fame?.length) { drawText(g.c, 'A: Hall of Fame', W - 47, 85, { align: 'center', color: BLUE }) }
    const look = p.characters[s.sprite], img = look && g.images.get(look.image)
    panel(g.c, W - 76, 16, 58, 66, '#88a8d0')
    if (img) {
      const f = spriteFrame(look, 'down', ([0, 1, 0, 2] as const)[Math.floor(g.ticks / 14) % 4]), k = look.frameH <= 32 ? 1.5 : 1
      g.c.drawImage(img, f.sx, f.sy, look.frameW, look.frameH, Math.round(W - 47 - (look.frameW * k) / 2), Math.round(74 - look.frameH * k), look.frameW * k, look.frameH * k)
    }
    g.c.fillStyle = '#d8d4e4'; g.c.fillRect(16, 91, W - 32, 1)
    if (!badges.length) return
    const across = Math.min(8, badges.length), gap = Math.floor((W - 32) / across)
    badges.slice(0, 16).forEach((b, i) => {
      const x = 16 + (i % 8) * gap + gap / 2, y = badges.length > 8 ? 106 + Math.floor(i / 8) * 27 : 118, icon = g.images.get(b.icon)
      g.c.save()
      if (!s.badges[b.id]) g.c.globalAlpha = 0.18
      if (icon) g.c.drawImage(icon, Math.round(x - 11), y - 11, 22, 22)
      else { g.c.fillStyle = s.badges[b.id] ? '#e0a830' : '#606080'; for (let j = -8; j <= 8; j++) { const half = Math.round(Math.sqrt(72 - j * j)); g.c.fillRect(Math.round(x) - half, y + j, half * 2, 1) } }
      g.c.restore()
    })
  })
  try { for (;;) { await g.frame(); if (g.input.hit('a') && s.fame?.length) { g.input.swallow(); await hallOfFame(g, s.fame.length - 1); continue } if (leave(g) || g.input.hit('a')) { g.input.swallow(); return } } } finally { close() }
}

/** A party that made it to the end, one by one the first time. */
export async function hallOfFame(g: Game, at: number, first = false) {
  const { p, s, W, H } = g, list = s.fame ?? [], art = (m: { species: string; shiny: boolean }) => { const x = p.species[m.species].sprites; return (m.shiny && x.shinyFront) || x.front }
  await g.images.all(list.flatMap((f) => f.party.map(art)))
  let shown = first ? 0 : 6, t = 0
  const close = g.overlay(() => {
    const { party, seconds } = list[at]
    g.ui.screen('#302850')
    for (let i = 0; i < 26; i++) { g.c.fillStyle = i % 3 ? '#f8e8a0' : '#a8b8f8'; g.c.fillRect((i * 61 + (g.ticks >> 2)) % W, (i * 37 + (g.ticks >> (1 + (i % 2)))) % H, 1, 1) }
    drawText(g.c, first ? 'Welcome to the Hall of Fame!' : `Hall of Fame  ${at + 1}/${list.length}`, W / 2, 10, { align: 'center', color: '#f8e8a0', shadow: null })
    party.slice(0, shown).forEach((m, i) => {
      const x = Math.round(W * (0.2 + 0.3 * (i % 3))), y = 22 + Math.floor(i / 3) * 62, img = g.images.get(art(m))
      if (img) { const f = frameOf(img); g.c.drawImage(img, 0, 0, f.w, f.h, x - 25, y, 50, 50) }
      drawText(g.c, `${m.name} Lv${m.level}`, x, y + 51, { align: 'center', color: '#fff', shadow: null })
    })
    drawText(g.c, `${s.name}   ${clock(seconds)}`, W / 2, H - 12, { align: 'center', color: '#a8b8d8', shadow: null })
  })
  try {
    for (;;) {
      await g.frame()
      if (shown < list[at].party.length && ++t % 40 === 1) { g.cry(list[at].party[shown].species); shown++ }
      const d = first ? 0 : g.input.hit('right') || g.input.hit('down') ? 1 : g.input.hit('left') || g.input.hit('up') ? -1 : 0
      if (d && list.length > 1) { at = (at + d + list.length) % list.length; g.sound.play('move') }
      if (shown >= list[at].party.length && (leave(g) || g.input.hit('a'))) { g.input.swallow(); return }
    }
  } finally { close() }
}

/* -------------------------------------------------------------- storage */

const COLS = 6, ROWS = 4, SIZE = COLS * ROWS
interface Slot { side: 'party' | 'box'; i: number }

/** Boxes on the right, the party on the left; pick one up and put it down anywhere. */
export async function storage(g: Game) {
  const { s, W, H } = g
  const cw = Math.floor((W - 72) / COLS), ch = 29
  let at: Slot = { side: 'box', i: 0 }, page = 0, held: Slot | null = null
  const listOf = (k: Slot['side']) => (k === 'party' ? s.party : s.box)
  const mon = (x: Slot): Mon | undefined => listOf(x.side)[x.i]
  // One empty box is always waiting at the end.
  const pages = () => Math.floor(s.box.length / SIZE) + 1
  const spot = (x: Slot): [number, number] => (x.side === 'party' ? [4 + (x.i % 2) * 30, 22 + Math.floor(x.i / 2) * 34] : [68 + ((x.i % SIZE) % COLS) * cw, 22 + Math.floor((x.i % SIZE) / COLS) * ch])
  const same = (a: Slot | null, b: Slot) => !!a && a.side === b.side && a.i === b.i
  const close = g.overlay(() => {
    g.ui.screen('#5888a0')
    header(g, held ? 'Put it where?' : 'Party', `Box ${page + 1} of ${pages()}`)
    g.c.fillStyle = 'rgba(255,255,255,.28)'; g.c.fillRect(2, 20, 62, 106); g.c.fillRect(66, 20, W - 68, ch * ROWS + 4)
    const put = (x: Slot) => {
      const m = mon(x), [px, py] = spot(x)
      if (same(at, x)) { g.c.fillStyle = held ? '#f8c858' : '#f8f0d0'; g.c.fillRect(px, py, x.side === 'party' ? 28 : cw - 1, ch - 1) }
      if (!m) return
      g.c.save()
      if (same(held, x)) g.c.globalAlpha = 0.4
      g.ui.icon(m, px + (x.side === 'party' ? -2 : Math.floor(cw / 2) - 16), py - 2 - (same(at, x) && Math.floor(g.ticks / 12) % 2 ? 1 : 0))
      g.c.restore()
    }
    for (let i = 0; i < 6; i++) put({ side: 'party', i })
    for (let i = page * SIZE; i < (page + 1) * SIZE; i++) put({ side: 'box', i })
    panel(g.c, 2, H - 24, W - 4, 22)
    const m = mon(held ?? at)
    if (!m) return drawText(g.c, 'Empty', 12, H - 16, { color: SOFT })
    if (m.egg !== undefined) return drawText(g.c, 'Egg', 12, H - 16)
    const name = monName(g.p, m), kind = g.p.species[m.species].name
    drawText(g.c, `${name}${name !== kind ? ` (${kind})` : ''}  Lv${m.level}${m.gender === 'M' ? ' ♂' : m.gender === 'F' ? ' ♀' : ''}${m.shiny ? ' ★' : ''}`, 12, H - 16)
    if (m.status) statusBadge(g.c, m.status, W - 92, H - 19)
    hpBar(g.c, W - 62, H - 13, 50, m.hp / monStats(g.p, m).hp)
  })
  /** Leaves at least one Pokémon that can battle in the party. */
  const fits = (party: Mon[]) => !party.length || party.some((m) => m.hp > 0)
  const move = (from: Slot, to: Slot): boolean => {
    const party = [...s.party], box = [...s.box], lists = { party, box }
    const a = lists[from.side][from.i], b = lists[to.side][to.i]
    if (b) { lists[to.side][to.i] = a; lists[from.side][from.i] = b }
    else {
      lists[from.side].splice(from.i, 1)
      lists[to.side].push(a)
    }
    if (party.length > 6 || !fits(party) || (!party.length && s.party.length)) return false
    s.party = party; s.box = box
    return true
  }
  try {
    for (;;) {
      await g.frame()
      const [dx, dy] = step(g)
      if (dx || dy) {
        g.sound.play('move')
        if (at.side === 'party') {
          const c = at.i % 2, r = Math.floor(at.i / 2)
          if (dx > 0 && c === 1) at = { side: 'box', i: page * SIZE + Math.min(ROWS - 1, r) * COLS }
          else if (c + dx >= 0) at = { side: 'party', i: Math.max(0, Math.min(2, r + dy)) * 2 + c + dx }
        } else {
          const k = at.i - page * SIZE, c = k % COLS, r = Math.floor(k / COLS)
          if (dx < 0 && c === 0) at = { side: 'party', i: Math.min(2, r) * 2 + 1 }
          // Past the edges is the next box.
          else if (c + dx >= COLS || r + dy < 0 || r + dy >= ROWS) { const turn = c + dx >= COLS || r + dy >= ROWS ? 1 : -1, n = pages(); page = (page + turn + n) % n; at = { side: 'box', i: page * SIZE + (dy ? (dy > 0 ? c : (ROWS - 1) * COLS + c) : r * COLS) } }
          else at = { side: 'box', i: page * SIZE + (r + dy) * COLS + c + dx }
        }
      }
      if (g.input.hit('b') || g.input.hit('start')) { g.input.swallow(); g.sound.play('cancel'); if (!held) return; held = null; continue }
      if (!g.input.hit('a')) continue
      g.input.swallow()
      const m = mon(at)
      if (held) {
        g.sound.play('select')
        if (!same(held, at) && !move(held, at)) await g.ui.say(s.party.length >= 6 && at.side === 'party' && !m ? 'Your party is full.' : 'Keep a Pokémon with you that can battle.')
        held = null
        page = Math.min(page, pages() - 1)
        if (at.side === 'box' && Math.floor(at.i / SIZE) !== page) at = { side: 'box', i: page * SIZE }
        continue
      }
      if (!m) continue
      g.sound.play('select')
      const act = ['Move', at.side === 'box' ? 'Take out' : 'Put away', ...(m.egg === undefined ? ['Summary'] : []), ...(m.item ? ['Take item'] : []), 'Let go', 'Cancel']
      const pick = act[await g.ui.choose(act, { above: H - 26 })]
      if (pick === 'Move') held = { ...at }
      if (pick === 'Take out' && !move(at, { side: 'party', i: 99 })) await g.ui.say('Your party is full.')
      if (pick === 'Put away' && !move(at, { side: 'box', i: s.box.length })) await g.ui.say("That's your last Pokémon that can battle!")
      if (pick === 'Summary') await g.ui.summary(listOf(at.side), at.i)
      if (pick === 'Take item') { addItem(s, m.item, 1); await g.ui.say(`Took the ${g.p.items[m.item]?.name ?? 'item'} from ${monName(g.p, m)}.`); m.item = '' }
      if (pick === 'Let go') {
        const rest = listOf(at.side).filter((x) => x !== m)
        if (at.side === 'party' && (!rest.length || !fits(rest))) await g.ui.say("That's your last Pokémon that can battle!")
        else if ((await g.ui.ask(`Let ${monName(g.p, m)} go for good?`)) && (await g.ui.ask("It won't come back. Are you sure?"))) { listOf(at.side).splice(at.i, 1); await g.ui.say(`Bye-bye, ${monName(g.p, m)}!`) }
      }
    }
  } finally { close() }
}

/* ----------------------------------------------------------- region map */

const colours = new WeakMap<object, string[]>()
/** The average colour of each tile, for drawing maps very small. */
function tileColours(g: Game, set: string): string[] {
  const t = g.p.tilesets[set], img = t && g.images.get(t.image)
  if (!img) return []
  let out = colours.get(img)
  if (out) return out
  const rows = Math.ceil(t.count / t.columns), c = new OffscreenCanvas(t.columns, rows).getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'
  c.drawImage(img, 0, 0, t.columns * 16, rows * 16, 0, 0, t.columns, rows)
  const d = c.getImageData(0, 0, t.columns, rows).data
  out = Array.from({ length: t.columns * rows }, (_, i) => (d[i * 4 + 3] < 40 ? '' : `rgb(${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]})`))
  colours.set(img, out)
  return out
}
function thumbnail(g: Game, m: Placed['map'], k: number): OffscreenCanvas {
  const cv = new OffscreenCanvas(Math.ceil(m.w * k), Math.ceil(m.h * k)), c = cv.getContext('2d')!
  const sets = m.tilesets.map((t) => tileColours(g, t))
  for (let i = 0; i < m.w * m.h; i++)
    for (const l of ['ground', 'detail', 'over'] as const) {
      const v = m.layers[l][i], color = v && sets[cellSlot(v)]?.[cellTile(v)]
      if (color) { c.fillStyle = color; c.fillRect(Math.floor((i % m.w) * k), Math.floor(Math.floor(i / m.w) * k), Math.max(1, Math.ceil(k)), Math.max(1, Math.ceil(k))) }
    }
  return cv
}

/** The world so far. With `fly`, resolves to the map to go to, or null. */
export async function regionMap(g: Game, fly = false): Promise<string | null> {
  const { p, s, W, H } = g, all = regionOf(p)
  // Indoors, you are wherever the way in was.
  const known = all.maps.filter((m) => s.visited[m.map.id])
  if (!known.length) { await g.ui.say("There's nothing on the map yet."); return null }
  await g.images.all(known.flatMap((m) => m.map.tilesets.map((t) => p.tilesets[t]?.image)))
  const here = known.find((m) => m.map.id === s.map) ?? known.find((m) => m.map.id === s.outside)
  const x0 = Math.min(...known.map((m) => m.x)), y0 = Math.min(...known.map((m) => m.y))
  const w = Math.max(...known.map((m) => m.x + m.map.w)) - x0, h = Math.max(...known.map((m) => m.y + m.map.h)) - y0
  const k = Math.max(0.4, Math.min(2, (W - 16) / w, (H - 50) / h))
  const pics = new Map(known.map((m) => [m.map.id, thumbnail(g, m.map, k)]))
  const lands = (m: Placed) => !!landingOf(p, m.map)
  let cur = (fly && !(here && lands(here)) ? known.find(lands) : here) ?? known[0], cx = -1, cy = -1
  const mid = (m: Placed): [number, number] => [(m.x - x0 + m.map.w / 2) * k, (m.y - y0 + m.map.h / 2) * k]
  const close = g.overlay(() => {
    const { c } = g
    c.fillStyle = '#3c78b8'; c.fillRect(0, 0, W, H)
    c.fillStyle = 'rgba(255,255,255,.07)'; for (let y = 20; y < H; y += 8) c.fillRect(0, y, W, 1)
    const [mx, my] = mid(cur), clampTo = (v: number, size: number, view: number) => (size <= view ? (size - view) / 2 : Math.max(-10, Math.min(size - view + 10, v - view / 2)))
    const wantX = clampTo(mx, w * k, W), wantY = clampTo(my, h * k, H - 42)
    if (cx === -1) { cx = wantX; cy = wantY }
    cx += (wantX - cx) * 0.2; cy += (wantY - cy) * 0.2
    const ox = -Math.round(cx), oy = 18 - Math.round(cy)
    for (const m of known) {
      const x = Math.round((m.x - x0) * k) + ox, y = Math.round((m.y - y0) * k) + oy, pic = pics.get(m.map.id)!
      c.drawImage(pic, x, y)
      if (lands(m)) { const [a, b] = mid(m), q = Math.round(a) + ox, r = Math.round(b) + oy; c.fillStyle = '#383450'; c.fillRect(q - 3, r - 3, 7, 7); c.fillStyle = fly ? '#f86050' : '#f8b850'; c.fillRect(q - 2, r - 2, 5, 5) }
      if (m === cur) { c.strokeStyle = Math.floor(g.ticks / 16) % 2 ? '#fff' : '#f8d048'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, pic.width - 1, pic.height - 1) }
      if (m === here && Math.floor(g.ticks / 20) % 3) { const inside = s.map === m.map.id, q = Math.round((m.x - x0 + (inside ? s.x : m.map.w / 2)) * k) + ox, r = Math.round((m.y - y0 + (inside ? s.y : m.map.h / 2)) * k) + oy; c.fillStyle = '#fff'; c.fillRect(q - 3, r - 3, 6, 6); c.fillStyle = '#3060d8'; c.fillRect(q - 2, r - 2, 4, 4) }
    }
    header(g, fly ? 'Fly where?' : 'Map', 'X: Back')
    panel(c, 0, H - 24, W, 24)
    drawText(c, cur.map.name, 12, H - 15)
    const note = fly ? (lands(cur) ? 'Z: Fly here' : "Can't land here") : cur === here ? 'You are here' : ''
    drawText(c, note, W - 12, H - 15, { align: 'right', color: lands(cur) || !fly ? BLUE : SOFT })
  })
  try {
    for (;;) {
      await g.frame()
      const [dx, dy] = step(g)
      if (dx || dy) {
        const [ax, ay] = mid(cur)
        // The nearest one that way; straying sideways counts double.
        const next = known.filter((m) => m !== cur && (!fly || lands(m))).map((m) => { const [bx, by] = mid(m), along = (bx - ax) * dx + (by - ay) * dy, off = Math.abs((bx - ax) * dy) + Math.abs((by - ay) * dx); return { m, along, d: along + off * 2 } }).filter((x) => x.along > 1).sort((a, b) => a.d - b.d)[0]
        if (next) { cur = next.m; g.sound.play('move') }
      }
      if (leave(g)) return null
      if (g.input.hit('a')) { g.input.swallow(); if (fly && lands(cur)) { g.sound.play('select'); return cur.map.id } if (!fly) return null; g.sound.play('bump') }
    }
  } finally { close() }
}
