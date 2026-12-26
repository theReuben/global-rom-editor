/**
 * Exports the starter game for this computer's system, unpacks it the way a
 * player would, and plays, saves and reopens it. With `--studio`, opens the
 * built studio instead. Needs `desktop/build.ts --runtime` first.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildGame, playerFiles, type Target } from '../desktop/exporter'
import { packProject, usedAssets } from '../src/engine/pack'
import { starterProject } from '../src/starter'

const win = process.platform === 'win32', mac = process.platform === 'darwin', dir = mkdtempSync(join(tmpdir(), 'export-')), port = 9444
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let on: ChildProcess | null = null

/** Opens an app and gives a way to run things in its window. */
async function open(file: string, env: Record<string, string>, bare = process.getuid?.() === 0) {
  const app = spawn(file, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*', ...(bare ? ['--no-sandbox'] : [])], { env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'], detached: !win })
  on = app
  let gone: number | string | null = null
  app.on('exit', (code, sign) => { gone = code ?? sign }); app.on('error', (e) => { gone = e.message })
  let at = ''
  for (const end = Date.now() + 90_000; !at;) {
    if (gone !== null) throw new Error(`It closed by itself: ${gone}`)
    if (Date.now() > end) throw new Error('Its window never opened')
    await sleep(500)
    try { at = ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[]).find((p) => p.type === 'page' && p.url.startsWith('app://local/'))?.webSocketDebuggerUrl ?? '' } catch { /* not up yet */ }
  }
  const line = new WebSocket(at), waiting = new Map<number, (v: any) => void>()
  let n = 0
  await new Promise((ok, no) => { line.onopen = ok; line.onerror = () => no(new Error('Could not reach the window')) })
  line.onmessage = (e) => { const m = JSON.parse(String(e.data)); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  const send = (method: string, params: object = {}) => new Promise<any>((ok) => { waiting.set(++n, ok); line.send(JSON.stringify({ id: n, method, params })) })
  const run = async <T>(expression: string): Promise<T> => {
    const { result: r } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'It failed')
    return r?.result?.value as T
  }
  const key = async (code: string, k = code) => { const p = { code, key: k, windowsVirtualKeyCode: k === 'Enter' ? 13 : 0 }; await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p }); await sleep(40); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await sleep(60) }
  const until = async (what: string, test: string, press = '') => { for (const end = Date.now() + 90_000; !(await run<boolean>(`!!(${test})`));) { if (Date.now() > end) throw new Error(`Timed out: ${what}`); if (press) await key(press); else await sleep(200) } }
  const close = async () => { line.close(); for (let i = 0; i < 40 && gone === null; i++) { if (i === 0 || i === 30) stop(app); await sleep(250) } on = null }
  return { run, key, until, close }
}
function stop(app: ChildProcess) {
  try { if (win) execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-app.pid!, 'SIGKILL') } catch { /* already gone */ }
}

async function game() {
  const art = 'src/starter/assets', files = new Map<string, Uint8Array>(), target = `${process.platform}-${process.arch}` as Target
  for (const f of readdirSync(art, { recursive: true, encoding: 'utf8' })) if (/\.\w+$/.test(f)) files.set(f.replace(/\\/g, '/'), new Uint8Array(readFileSync(join(art, f))))
  const project = starterProject('Starter'), blank = readdirSync('desktop/runtimes').find((f) => f.endsWith(`-${target}.zip`))
  if (!blank) throw new Error(`No blank app for ${target}`)
  const web = new Map(playerFiles(JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'))).map((f) => [f, new Uint8Array(readFileSync(join('dist', f)))]))
  const zip = join(dir, 'Starter.zip'), out = join(dir, 'out')
  writeFileSync(zip, Buffer.concat(buildGame(target, readFileSync(join('desktop/runtimes', blank)), { title: 'Starter', id: 'starter-check', pack: packProject(project, usedAssets(project, files)), web, main: readFileSync('dist-desktop/game-main.cjs'), preload: readFileSync('dist-desktop/game-preload.cjs'), licences: readFileSync('dist-desktop/LICENCES.txt', 'utf8') })))
  // What each system does when the ZIP is double-clicked.
  if (win) execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${zip}', '${out}')`], { stdio: 'inherit' })
  else if (mac) execFileSync('ditto', ['-xk', zip, out])
  else execFileSync('unzip', ['-q', zip, '-d', out])
  const app = win ? join(out, 'Starter', 'Starter.exe') : mac ? join(out, 'Starter.app', 'Contents', 'MacOS', 'Electron') : join(out, 'Starter', 'Play Starter.sh')
  const env = { GAME_SAVE_DIR: join(dir, 'saves') }

  let g = await open(app, env)
  await g.until('the title', 'window.__game')
  console.log('Title:', await g.run('document.title'), '·', await g.run('navigator.platform'))
  await g.until('the world', '__game.inWorld', 'Enter')
  await g.run('__game.store()')
  const map = await g.run<string>('__game.s.map')
  await g.close()
  if (!existsSync(join(dir, 'saves', 'save.json'))) throw new Error('Nothing was saved')
  g = await open(app, env)
  await g.until('the title again', 'window.__game')
  await g.until('the saved game', '__game.inWorld', 'Enter')
  const back = await g.run<string>('__game.s.map')
  await g.close()
  if (back !== map) throw new Error(`Saved in ${map} but came back in ${back}`)
  console.log(`Played, saved and came back in ${map}.`)
}

async function studio() {
  const at = win ? 'release/win-unpacked/Game Studio.exe' : mac ? `release/mac${process.arch === 'arm64' ? '-arm64' : ''}/Game Studio.app/Contents/MacOS/Game Studio` : 'release/linux-unpacked/game-studio'
  const s = await open(at, { HOME: process.env.HOME ?? dir }, process.platform === 'linux')
  await s.until('the studio', "window.studioDesktop && document.querySelector('button')")
  const targets = await s.run<{ id: string; ready: boolean }[]>('studioDesktop.targets()'), own = targets.find((t) => t.id === `${process.platform}-${process.arch}`)
  if (!own?.ready) throw new Error("It can't export for its own system while offline")
  console.log('The studio opened on', await s.run('studioDesktop.platform'), 'and can export offline.')
  await s.close()
}

let code = 0
try { await (process.argv.includes('--studio') ? studio() : game()) } catch (e) { console.error(e); code = 1 }
if (on) stop(on)
await sleep(500)
try { rmSync(dir, { recursive: true, force: true }) } catch { /* Windows may still hold a file */ }
process.exit(code)
