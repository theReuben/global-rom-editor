/**
 * Plays a packed game the way a person would, in the real app window:
 * new game, wild battle, catch, trainer battle, save, restart, continue.
 *   electron dist-desktop/smoke.cjs game.pack
 */
import { app, BrowserWindow } from 'electron'
import { copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Game } from '../src/engine/game'
import { offline, quiet, registerScheme, serve } from './serve'

const pack = process.argv.find((a) => a.endsWith('.pack'))
const dir = mkdtempSync(join(tmpdir(), 'smoke-'))
app.setPath('userData', join(dir, 'user'))
registerScheme()
offline()

/** Runs inside the page. Returns what happened, or throws. */
async function play(this: void, step: 'first' | 'again') {
  const g = (window as unknown as { __game: Game }).__game
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const key = async (code: string) => { window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'KeyZ' ? 'z' : code })); await sleep(18); window.dispatchEvent(new KeyboardEvent('keyup', { code })); await sleep(6) }
  // Enter also finishes a nickname, which Z would only add letters to.
  const until = async (what: string, ok: () => boolean, press = 'Enter', ms = 25_000) => { const end = Date.now() + ms; while (!ok()) { if (document.querySelector('[role=alert]')) throw new Error(document.querySelector('[role=alert]')!.textContent!); if (Date.now() > end) throw new Error(`Timed out: ${what}`); await key(press) } }
  g.speed = 4; g.battleSpeed = 8
  await until('reach the world', () => g.inWorld, 'Enter')
  if (step === 'again') return JSON.stringify({ map: g.s.map, party: g.s.party.map((m: any) => m.species), beaten: Object.keys(g.s.beaten) })
  const species = Object.keys(g.p.species), log: Record<string, unknown> = {}
  const run = async (what: string, f: () => Promise<unknown>) => { let done = false, bad: unknown; g.busy = true; f().then(() => { done = true }, (e: unknown) => { bad = e; done = true }); await until(what, () => done); if (bad) throw bad; g.busy = false }
  g.s.party = []
  await run('receive a Pokémon', () => g.run([{ t: 'givePokemon', species: species[0], level: 40 }], null))
  // This player only ever presses the first move, so make it an attack.
  g.s.party[0].moves = [{ id: 'surf', pp: 15 }]
  await run('win a wild battle', () => g.wild(species[species.length - 1], 3))
  log.exp = g.s.party[0].exp
  log.fought = g.s.party[0].hp > 0
  // The easiest one, so that this tests the battle and not the team.
  const sum = (t: any) => t.party.reduce((n: number, m: any) => n + m.level, 0), t = Object.values(g.p.trainers as Record<string, any>).filter((t) => t.party.length).sort((a, b) => sum(a) - sum(b))[0]
  if (t) { await run('beat a trainer', () => g.trainerBattle(t.id)); log.trainer = g.s.beaten[t.id] === true }
  const ball = Object.values(g.p.items as Record<string, any>).find((i) => i.effect.kind === 'ball')
  if (ball) {
    Object.assign(g.p.items[ball.id].effect, { bonus: 255 })
    g.s.bag = { [ball.id]: 5 }
    // Right moves to Bag and Enter confirms. If it lands on Fight first, a
    // harmless move leaves the wild Pokémon standing for the next turn.
    g.s.party[0].moves = [{ id: 'splash', pp: 40 }]
    for (let tries = 0; tries < 8 && g.s.party.length < 2; tries++) {
      let turn = 0, over = false
      const fight = g.wild(species[0], 2).then(() => { over = true })
      const end = Date.now() + 15_000
      while (!over) { if (Date.now() > end) throw new Error('Timed out: catch a wild Pokémon'); await key(turn++ % 2 ? 'Enter' : 'ArrowRight') }
      await fight
    }
    log.caught = g.s.party.length === 2
  }
  await g.store()
  return JSON.stringify(log)
}

void app.whenReady().then(async () => {
  let code = 1
  try {
    if (!pack) throw new Error('Give the path of a .pack file')
    const web = join(dir, 'web')
    cpSync(join(__dirname, '..', 'dist'), web, { recursive: true })
    copyFileSync(pack, join(web, 'game.pack'))
    serve(web)
    quiet()
    const win = new BrowserWindow({ width: 480, height: 320, useContentSize: true, webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false } })
    const errors: string[] = []
    win.webContents.on('console-message', (e: any) => { if (e.level === 'error') errors.push(e.message) })
    const run = async (step: string) => {
      await win.loadURL('app://local/play.html')
      const js = (s: string) => win.webContents.executeJavaScript(s)
      for (let i = 0; !(await js('!!window.__game')); i++) { if (i > 100) throw new Error(`The game didn't load. ${await js('document.body.innerText')}`); await new Promise((r) => setTimeout(r, 100)) }
      return JSON.parse(await js(`(${play.toString()})(${JSON.stringify(step)})`))
    }
    const first = await run('first'), again = await run('again')
    console.log(JSON.stringify({ first, again, errors }))
    if (first.trainer === false || first.caught === false || !first.fought || again.party.length < 1 || errors.length) throw new Error('The game did not play through as expected.')
    code = 0
  } catch (e) { console.error(`SMOKE FAILED: ${(e as Error).message}`) }
  rmSync(dir, { recursive: true, force: true })
  app.exit(code)
})
