/** Things to do between battles: games played for coins, contests, and mixing berries for them. */
import { monName, type Mon } from './battle/mon'
import { drawText, LINE } from './font'
import type { Game } from './game'
import { CONTESTS, type ContestKind } from './project'
import { addItem } from './state'
import { frameOf, INK, panel, SOFT } from './ui'

type Paint = CanvasRenderingContext2D
const purse = (g: Game) => { const t = `${g.s.coins ?? 0} coins`; panel(g.c, 4, 4, 84, 24); drawText(g.c, t, 80, 13, { align: 'right' }) }
const pay = (g: Game, n: number) => { g.s.coins = Math.max(0, Math.min(99999, (g.s.coins ?? 0) + n)) }

/* ------------------------------------------------------- slot machine */

const SIGNS = ['7', '★', '♥', '♪', '▲', '▼'], TINT = ['#e04848', '#e0a820', '#e06898', '#4888e0', '#48a858', '#9058c0']
/** What three in a row are worth. */
export const PRIZES = [300, 100, 15, 10, 6, 3]
export const REELS = [
  [0, 3, 5, 4, 2, 5, 1, 4, 3, 5, 2, 4, 5, 3, 1, 5, 4, 2],
  [0, 5, 4, 3, 5, 2, 4, 1, 5, 3, 4, 5, 2, 1, 4, 3, 5, 2],
  [0, 4, 5, 2, 3, 5, 4, 5, 1, 2, 4, 3, 5, 4, 2, 5, 1, 3],
]
const at = (r: number, i: number) => { const l = REELS[r]; return l[((i % l.length) + l.length) % l.length] }
/** Rows a bet covers: the middle one, then top and bottom, then both diagonals. */
export const LINES = [[[0, 0, 0]], [[-1, -1, -1], [1, 1, 1]], [[-1, 0, 1], [1, 0, -1]]]
export function payout(stops: number[], bet: number): { coins: number; lines: number[][] } {
  const lines = LINES.slice(0, bet).flat().filter((l) => l.every((d, r) => at(r, stops[r] + d) === at(0, stops[0] + l[0])))
  return { lines, coins: lines.reduce((n, l) => n + PRIZES[at(0, stops[0] + l[0])], 0) }
}

export async function slots(g: Game, luck: 1 | 2 | 3) {
  const { ui, input, sound } = g
  if (!(g.s.coins ?? 0)) return ui.say("You don't have any coins.")
  const pos = [0, 6, 12].map((n) => n + 0.0), stopped = [true, true, true]
  let bet = 1, shown: number[][] = [], note = 'Up and down: bet   Z: play   X: leave'
  const cx = Math.round(g.W / 2)
  const close = g.overlay(() => {
    const c: Paint = g.c
    ui.screen('#a04868')
    purse(g)
    panel(c, cx - 62, 30, 124, 84, '#e8b838')
    for (let r = 0; r < 3; r++) {
      const x = cx - 54 + r * 38
      c.fillStyle = '#fff'; c.fillRect(x, 37, 32, 70)
      c.save(); c.beginPath(); c.rect(x, 37, 32, 70); c.clip()
      const base = Math.floor(pos[r]), part = pos[r] - base
      for (let d = -2; d <= 2; d++) { const s = at(r, base + d); drawText(c, SIGNS[s], x + 16, Math.round(66 + (d - part) * 23), { align: 'center', color: TINT[s], scale: SIGNS[s] === '7' ? 2 : 2 }) }
      c.restore()
    }
    const on = (n: number) => bet > n
    c.fillStyle = on(0) ? '#e04848' : '#d8d0e0'; c.fillRect(cx - 60, 71, 4, 3)
    c.fillStyle = on(1) ? '#e04848' : '#d8d0e0'; c.fillRect(cx - 60, 48, 4, 3); c.fillRect(cx - 60, 94, 4, 3)
    for (const l of shown) if (Math.floor(g.ticks / 8) % 2) l.forEach((d, r) => { c.strokeStyle = '#e04848'; c.strokeRect(cx - 53.5 + r * 38, 61.5 + d * 23, 31, 21) })
    panel(c, 4, g.H - 34, g.W - 8, 30)
    drawText(c, note, g.W / 2, g.H - 23, { align: 'center' })
    drawText(c, `Bet ${bet}`, g.W - 12, 13, { align: 'right', color: '#fff', shadow: '#602840' })
  })
  try {
    for (;;) {
      await g.frame()
      const d = input.hit('up') ? 1 : input.hit('down') ? -1 : 0
      if (d) { bet = Math.max(1, Math.min(3, g.s.coins ?? 0, bet + d)); sound.play('move') }
      if (input.hit('b')) { input.swallow(); sound.play('cancel'); return }
      if (!input.hit('a')) continue
      input.swallow()
      if ((g.s.coins ?? 0) < bet) { note = 'Not enough coins.'; continue }
      pay(g, -bet); shown = []; note = 'Press Z to stop each reel.'
      stopped.fill(false)
      sound.play('select')
      // Now and then the machine helps: reels slip on to something that lines up.
      const kind = g.random() * 24 < luck
      for (let r = 0; r < 3; ) {
        await g.frame()
        for (let k = r; k < 3; k++) pos[k] -= 0.28
        if (!input.hit('a')) continue
        input.swallow()
        let stop = Math.floor(pos[r])
        const fits = (s: number) => r === 0 || LINES.slice(0, bet).flat().some((l) => l.slice(0, r + 1).every((d, k) => at(k, (k === r ? s : pos[k]) + d) === at(0, pos[0] + l[0])))
        if (kind) for (let slip = 0; slip < 5; slip++) if (fits(stop - slip)) { stop -= slip; break }
        while (pos[r] > stop) { pos[r] = Math.max(stop, pos[r] - 0.28); await g.frame() }
        stopped[r] = true
        sound.play('click')
        r++
      }
      const won = payout(pos, bet)
      shown = won.lines
      if (won.coins) { note = `You won ${won.coins} coins!`; sound.play(won.coins >= 100 ? 'caught' : 'item'); pay(g, won.coins) } else note = 'No luck. Z: play again   X: leave'
      if (!(g.s.coins ?? 0)) { await g.wait(40); return void (await ui.say("You've run out of coins.")) }
    }
  } finally { close() }
}

/* ------------------------------------------------------------ roulette */

const WHEEL = ['#e04848', '#48a858', '#4888e0', '#e0a820'], NAMES = ['Red', 'Green', 'Blue', 'Gold']
/** Twelve pockets: four colours, three marks. */
export function winsOn(bet: { color: number; mark: number }, pocket: number): number {
  const color = pocket % 4, mark = Math.floor(pocket / 4)
  if (bet.color >= 0 && bet.mark >= 0) return bet.color === color && bet.mark === mark ? 12 : 0
  return bet.color >= 0 ? (bet.color === color ? 4 : 0) : bet.mark === mark ? 3 : 0
}
export async function roulette(g: Game, luck: 1 | 2 | 3) {
  const { ui, input, sound } = g, stake = [1, 3, 5][3 - luck]
  // Column 0 bets on a mark alone; row 0 on a colour alone.
  let col = 1, row = 1, spin = 0, ball = -1, note = `Each game costs ${stake}. Z: play   X: leave`
  const close = g.overlay(() => {
    const c: Paint = g.c, cx = 62, cy = 78
    ui.screen('#3c7858')
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + spin, b = a + Math.PI / 6
      c.fillStyle = WHEEL[i % 4]; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, 44, a, b); c.fill()
      const m = (a + b) / 2
      drawText(c, SIGNS[1 + Math.floor(i / 4)], cx + Math.cos(m) * 32, cy + Math.sin(m) * 32 - 4, { align: 'center', color: '#fff' })
    }
    c.fillStyle = '#f0e8d0'; c.beginPath(); c.arc(cx, cy, 14, 0, 7); c.fill()
    if (ball >= 0) { c.fillStyle = '#fff'; c.beginPath(); c.arc(cx + Math.cos(ball) * 40, cy + Math.sin(ball) * 40, 3, 0, 7); c.fill() }
    purse(g)
    for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) {
      if (!x && !y) continue
      const X = 118 + x * 22, Y = 32 + y * 22
      c.fillStyle = x ? WHEEL[x - 1] : '#f0e8d0'; c.fillRect(X, Y, 20, 20)
      if (y) drawText(c, SIGNS[y], X + 10, Y + 7, { align: 'center', color: x ? '#fff' : INK })
      if (x === col && y === row) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(X - 1, Y - 1, 22, 22); c.lineWidth = 1 }
    }
    panel(c, 4, g.H - 34, g.W - 8, 30)
    drawText(c, note, g.W / 2, g.H - 23, { align: 'center' })
  })
  try {
    for (;;) {
      await g.frame()
      const dx = input.hit('right') ? 1 : input.hit('left') ? -1 : 0, dy = input.hit('down') ? 1 : input.hit('up') ? -1 : 0
      if (dx || dy) { const x = Math.max(0, Math.min(4, col + dx)), y = Math.max(0, Math.min(3, row + dy)); if (x || y) { col = x; row = y; sound.play('move') } }
      if (input.hit('b')) { input.swallow(); sound.play('cancel'); return }
      if (!input.hit('a')) continue
      input.swallow()
      if ((g.s.coins ?? 0) < stake) { note = 'Not enough coins.'; continue }
      pay(g, -stake)
      note = 'Round and round it goes…'
      const pocket = Math.floor(g.random() * 12), turns = 150
      for (let i = 0; i <= turns; i++) {
        const k = 1 - (1 - i / turns) ** 2
        spin += 0.04 * (1 - i / turns)
        ball = ((pocket + 0.5) / 12) * Math.PI * 2 + spin - (1 - k) * 20
        if (i % 12 === 0) sound.play('click')
        await g.frame()
      }
      const won = winsOn({ color: col - 1, mark: row - 1 }, pocket) * stake
      if (won) { pay(g, won); sound.play('item') } else sound.play('cancel')
      note = `${NAMES[pocket % 4]} ${SIGNS[1 + Math.floor(pocket / 4)]}! ${won ? `You won ${won} coins!` : 'Not this time.'}`
    }
  } finally { close() }
}

/* ------------------------------------------------------------ contests */

const KIND: Record<string, ContestKind> = { Cool: 'cool', Beautiful: 'beauty', Cute: 'cute', Clever: 'smart', Tough: 'tough' }
/** By what a move is when the original never said. */
const BY_TYPE: Record<string, ContestKind> = { Fire: 'beauty', Water: 'beauty', Ice: 'beauty', Flying: 'cool', Electric: 'cool', Dragon: 'cool', Steel: 'cool', Fairy: 'cute', Normal: 'cute', Psychic: 'smart', Ghost: 'smart', Dark: 'smart', Poison: 'smart', Bug: 'smart', Grass: 'smart' }
export const contestKind = (m: { type: string; contest?: string }): ContestKind => KIND[m.contest ?? ''] ?? BY_TYPE[m.type] ?? 'tough'
const RANKS = ['Normal', 'Super', 'Hyper', 'Master']
const NEXT = (a: ContestKind, b: ContestKind) => { const l = CONTESTS.map((x) => x.id), d = Math.abs(l.indexOf(a) - l.indexOf(b)); return d === 1 || d === 4 }
/** How many hearts a move earns. A little nervousness always shows. */
export function appeal(move: { power: number; category: string; kind: ContestKind }, show: ContestKind, again: number, cheers: number): { hearts: number; crowd: number } {
  const base = move.category === 'Status' ? 3 : move.power >= 100 ? 5 : 4
  const crowd = move.kind === show ? 1 : NEXT(move.kind, show) ? 0 : -1
  return { hearts: Math.max(0, base + crowd - again * 2 + (cheers >= 4 && crowd > 0 ? 6 : 0)), crowd }
}
export const ribbonOf = (kind: ContestKind, rank: number) => `${CONTESTS.find((x) => x.id === kind)!.name} ${RANKS[rank - 1]}`

export async function contest(g: Game, asked: ContestKind | '', rank: 1 | 2 | 3 | 4): Promise<boolean> {
  const { ui, p, s, sound } = g
  let kind = asked
  if (!kind) {
    const i = await ui.choose(CONTESTS.map((c) => c.name), { above: g.H - 50 })
    if (i < 0) return false
    kind = CONTESTS[i].id
  }
  const { name, color } = CONTESTS.find((c) => c.id === kind)!, show = kind
  if (!s.party.some((m) => m.egg === undefined)) { await ui.say('You need a Pokémon to take part.'); return false }
  const need = (m: Mon) => rank === 1 || !!m.ribbons?.includes(ribbonOf(show, rank - 1))
  if (!s.party.some((m) => m.egg === undefined && need(m))) { await ui.say(`Only Pokémon that have won the ${ribbonOf(show, rank - 1)} ribbon can enter.`); return false }
  const pick = await ui.party({ title: `${name} contest, ${RANKS[rank - 1]} rank`, ok: (m) => m.egg === undefined && need(m) && m.moves.length > 0 })
  if (pick < 0) return false
  const mine = s.party[pick], pool = Object.values(p.species).filter((x) => x.learnset.length && x.sprites.front && !x.form)
  if (!pool.length) return false
  type Act = { name: string; species: string; hearts: number; last: string; again: number; mon: Mon | null; flair: number }
  const acts: Act[] = [{ name: monName(p, mine), species: mine.species, hearts: 0, last: '', again: 0, mon: mine, flair: mine.flair?.[show] ?? 0 }]
  while (acts.length < 4) {
    const sp = pool[Math.floor(g.random() * pool.length)], mon = g.make(sp.id, Math.min(100, 15 + rank * 15))
    acts.push({ name: sp.name, species: sp.id, hearts: 0, last: '', again: 0, mon, flair: Math.floor((rank - 1) * 55 + g.random() * 60) })
  }
  await Promise.all(acts.map((a) => g.images.load(p.species[a.species].sprites.front)))
  let cheers = 0, on = -1, line = ''
  const close = g.overlay(() => {
    const c = g.c
    ui.screen(color)
    ui.title(`${name} contest`, RANKS[rank - 1])
    const w = Math.floor((g.W - 10) / 4)
    acts.forEach((a, i) => {
      const x = 4 + i * w, img = g.images.get(p.species[a.species].sprites.front)
      panel(c, x, 22, w - 2, 72, i === on ? '#f8e058' : undefined)
      if (img) { const f = Math.min(img.width, 64, img.height), k = 40; c.drawImage(img, 0, 0, f, f, x + Math.round((w - 2 - k) / 2), 26 - (i === on && Math.floor(g.ticks / 8) % 2 ? 2 : 0), k, k) }
      drawText(c, a.name.length > 8 ? `${a.name.slice(0, 7)}…` : a.name, x + w / 2 - 1, 69, { align: 'center', color: i ? INK : '#c04858' })
      drawText(c, `♥ ${a.hearts}`, x + w / 2 - 1, 81, { align: 'center', color: '#e05080' })
    })
    drawText(c, 'Crowd', 8, 101, { color: '#fff', shadow: 'rgba(0,0,0,.35)' })
    for (let i = 0; i < 5; i++) { c.fillStyle = i < cheers ? '#f8e058' : 'rgba(0,0,0,.25)'; c.fillRect(44 + i * 14, 102, 12, 5) }
    if (line) { panel(c, 4, g.H - 44, g.W - 8, 40); drawText(c, line, 14, g.H - 30) }
  })
  try {
    await ui.say(`Welcome to the ${name} contest! First, let's have a look at everyone.`)
    for (const [i, a] of acts.entries()) {
      on = i
      const n = 2 + Math.floor((a.flair / 255) * 10) + Math.floor(g.random() * 3)
      if (!i) g.cry(a.species)
      for (let k = 0; k < n; k++) { a.hearts++; await g.wait(4) }
    }
    on = -1
    await ui.say('Now show us what you can do!')
    for (let round = 1; round <= 5; round++) {
      // Whoever is behind goes first and warms up the crowd.
      for (const a of [...acts].sort((x, y) => x.hearts - y.hearts)) {
        on = acts.indexOf(a)
        const known = a.mon!.moves.map((m) => { const q = g.gd.move(m.id); return { ...q, kind: contestKind(q) } })
        const worth = (m: (typeof known)[number]) => appeal(m, show, m.id === a.last ? a.again + 1 : 0, cheers)
        let move = known[0]
        if (a === acts[0]) {
          line = `Turn ${round} of 5: which move?`
          const w = Math.max(...known.map((m) => m.name.length)) * 7 + 90
          let i = -1
          while (i < 0) i = await ui.choose(known.map((m) => m.name), { y: 24, x: 4, w: Math.min(g.W - 8, w), cancel: false, right: known.map((m) => CONTESTS.find((x) => x.id === m.kind)!.name) })
          move = known[i]
        } else if (known.length > 1) {
          const best = [...known].sort((x, y) => worth(y).hearts - worth(x).hearts)
          move = g.random() < 0.4 + rank * 0.13 ? best[0] : best[Math.floor(g.random() * best.length)]
        }
        a.again = move.id === a.last ? a.again + 1 : 0
        a.last = move.id
        const { hearts, crowd } = appeal(move, show, a.again, cheers)
        line = `${a.name} used ${move.name}!`
        sound.play(crowd > 0 ? 'chime' : 'rustle')
        await g.wait(34)
        for (let k = 0; k < hearts; k++) { a.hearts++; await g.wait(4) }
        if (crowd > 0 && cheers >= 4) { cheers = 0; line = 'The crowd goes wild!'; sound.play('levelup'); await g.wait(44) }
        else {
          cheers = Math.max(0, cheers + crowd)
          line = a.again ? 'The crowd has seen that already.' : crowd > 0 ? 'The crowd loves it!' : crowd < 0 ? "It didn't go down too well." : 'It went well enough.'
          await g.wait(34)
        }
      }
    }
    on = -1; line = ''
    const top = Math.max(...acts.map((a) => a.hearts)), won = acts[0].hearts === top, best = won ? acts[0] : acts.find((a) => a.hearts === top)!
    on = acts.indexOf(best)
    if (won) sound.play('caught')
    await ui.say(`The winner is… ${best.name}!`)
    if (won) {
      s.paintings = [{ kind: show, rank, species: mine.species, name: best.name, shiny: mine.shiny }, ...(s.paintings ?? [])].filter((x, i, l) => i < 6 || (x.rank === 4 && l.findIndex((y) => y.kind === x.kind && y.rank === 4) === i))
      const r = ribbonOf(show, rank)
      if (!mine.ribbons?.includes(r)) { (mine.ribbons ??= []).push(r); await ui.say(`${best.name} received the ${r} ribbon!`) }
    }
    return won
  } finally { close() }
}

/** Mixes one berry, stirred to the beat: the better the timing, the better the treat. */
/** A framed picture of a Pokémon that won. */
export async function painting(g: Game, of: ContestKind | number) {
  const { s, p, ui } = g, x = typeof of === 'number' ? s.paintings?.[Math.max(0, of - 1)] : s.paintings?.find((y) => y.kind === of && y.rank === 4) ?? s.paintings?.find((y) => y.kind === of)
  const kind = x && p.species[x.species]
  if (!x || !kind) return ui.say('The frame is empty. Perhaps a contest winner will be painted one day.')
  const pic = (x.shiny && kind.sprites.shinyFront) || kind.sprites.front
  await g.images.load(pic)
  const close = g.overlay(() => {
    const c = g.c, w = 88, X = (g.W - w) / 2, Y = Math.max(4, (g.H - 60 - w) / 2), img = g.images.get(pic)
    ui.screen('#d8c8a8')
    c.fillStyle = '#8a5a28'; c.fillRect(X - 6, Y - 4, w + 12, w + 8); c.fillStyle = '#e0b048'; c.fillRect(X - 4, Y - 2, w + 8, w + 4); c.fillStyle = '#fbf6e6'; c.fillRect(X, Y + 2, w, w - 4)
    if (img) { const f = frameOf(img), k = Math.min(1, (w - 8) / Math.max(f.w, f.h)); c.save(); c.filter = 'sepia(.35) saturate(.85)'; c.drawImage(img, 0, 0, f.w, f.h, Math.round(X + (w - f.w * k) / 2), Math.round(Y + (w - f.h * k) / 2), f.w * k, f.h * k); c.restore() }
  })
  try { await ui.say(`${x.name} the ${kind.name}, winner of the ${ribbonOf(x.kind, x.rank)} contest.`) } finally { close() }
}
/** Berries become powder; the rarer ones make more. */
export async function crush(g: Game, id: string) {
  const { ui, p, s } = g, isBerry = (x: string) => !!p.items[x]?.flavour || /berry$/i.test(p.items[x]?.name ?? '')
  if (!Object.keys(s.bag).some(isBerry)) return ui.say('You have no berries to crush.')
  const it = await ui.bag((i) => isBerry(i.id))
  if (!it) return
  const n = s.bag[it] ?? 0, each = Math.max(10, Math.round((p.items[it].price || 20) / 2)), i = n > 1 ? await ui.choose(['Crush one', `Crush all ${n}`, 'Cancel'], { above: g.H - 50 }) : 0
  if (i < 0 || i === 2) return
  const used = i === 1 ? n : 1
  addItem(s, it, -used)
  s.vars[id] = Math.min(99_999, (s.vars[id] ?? 0) + used * each)
  for (let k = 0; k < 3; k++) { g.sound.play('bump'); await g.wait(14) }
  g.sound.play('item')
  await ui.say(`That made ${used * each} powder. You now have ${s.vars[id]}.`)
}
export async function blend(g: Game) {
  const { ui, p, s, sound, input } = g
  if (!Object.keys(s.bag).some((id) => p.items[id]?.flavour)) return ui.say('You need berries to blend.')
  const id = await ui.bag((i) => !!i.flavour)
  if (!id) return
  const at = await ui.party({ title: 'Who is it for?', ok: (m) => m.egg === undefined })
  if (at < 0) return
  addItem(s, id, -1)
  let turn = 0, hits = 0, tries = 0, note = 'Press Z as the arrow passes the top!'
  const close = g.overlay(() => {
    const c = g.c, cx = g.W / 2, cy = 66
    ui.screen('#b87848')
    c.fillStyle = '#f0e8d0'; c.beginPath(); c.arc(cx, cy, 40, 0, 7); c.fill()
    c.fillStyle = '#f8a050'; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, 40, -Math.PI / 2 - 0.35, -Math.PI / 2 + 0.35); c.fill()
    c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(turn) * 36, cy - Math.cos(turn) * 36); c.stroke(); c.lineWidth = 1
    panel(c, 4, g.H - 44, g.W - 8, 40)
    drawText(c, note, cx, g.H - 34, { align: 'center' }); drawText(c, `${tries} of 8`, cx, g.H - 34 + LINE, { align: 'center', color: SOFT })
  })
  try {
    let last = 0
    while (tries < 8) {
      await g.frame()
      turn += 0.07 + hits * 0.008
      const lap = Math.floor((turn + Math.PI) / (Math.PI * 2)), off = Math.abs(((turn + Math.PI) % (Math.PI * 2)) - Math.PI)
      if (input.hit('a')) { input.swallow(); if (lap !== last || !tries) { last = lap; tries++; if (off < 0.35) { hits++; note = 'Good!'; sound.play('chime') } else { note = 'A bit off…'; sound.play('bump') } } } else if (lap > last + 1) { last = lap; tries++; note = 'Missed!' }
    }
    await g.wait(30)
  } finally { close() }
  const m = s.party[at], gains: string[] = []
  for (const c of CONTESTS) {
    const n = Math.round((p.items[id].flavour![c.id] ?? 0) * (0.6 + hits * 0.15))
    if (!n) continue
    m.flair = { ...m.flair, [c.id]: Math.max(0, Math.min(255, (m.flair?.[c.id] ?? 0) + n)) }
    if (n > 0) gains.push(c.name)
  }
  sound.play('item')
  await ui.say(`${monName(p, m)} loved it! ${gains.length ? `It will do better in ${gains.join(' and ')} contests.` : ''}`)
}
