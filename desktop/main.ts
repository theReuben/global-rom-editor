/** Main process of the studio. */
import { app, BrowserWindow, dialog, ipcMain, Menu, net, shell } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { buildGame, playerFiles, safeName, TARGETS, type Target } from './exporter'
import { APPROVED_URL, readApproved, zipUrl, type Approved } from '../src/import/approved'
import { Library } from './library'
import { Projects } from './projects'
import { offline, quiet, registerScheme, serve } from './serve'

const web = join(__dirname, '..', 'dist')
app.setName('Game Studio')
if (process.env.STUDIO_DATA_DIR) app.setPath('userData', join(process.env.STUDIO_DATA_DIR, 'app'))
registerScheme()
offline()
const projects = new Projects(process.env.STUDIO_DATA_DIR ? join(process.env.STUDIO_DATA_DIR, 'games') : join(app.getPath('documents'), 'Game Studio'))

const library = new Library(join(app.getPath('userData'), 'library'))

/* ------------------------------------------------- blank apps to fill */

const VERSION = process.versions.electron
const zipName = (t: string) => `electron-v${VERSION}-${t}.zip`
const cached = (t: string) => join(app.getPath('userData'), 'runtimes', zipName(t))
/** The one for this computer ships with the studio, so exporting works offline. */
const bundled = (t: string) => join(app.isPackaged ? process.resourcesPath : join(__dirname, '..', 'desktop'), 'runtimes', zipName(t))
const have = (t: string) => [bundled(t), cached(t)].find(existsSync)

async function download(url: string, say: (s: string) => void, size: number): Promise<Buffer> {
  let res: Response
  try { res = await net.fetch(url) } catch { throw new Error('This needs the internet the first time. Connect and try again.') }
  if (!res.ok || !res.body) throw new Error(`The download failed (${res.status}). Try again in a few minutes.`)
  const total = Number(res.headers.get('content-length')) || size
  const parts: Uint8Array[] = []
  let got = 0, shown = -1
  for (const r = res.body.getReader(); ;) {
    const { done, value } = await r.read()
    if (done) break
    parts.push(value); got += value.length
    const pc = total ? Math.min(99, Math.floor((got / total) * 100)) : 0
    if (pc !== shown) say(`Downloading… ${(shown = pc)}%`)
  }
  return Buffer.concat(parts)
}

async function runtime(t: string, say: (s: string) => void): Promise<Buffer> {
  const sums = JSON.parse(await readFile(join(__dirname, 'checksums.json'), 'utf8')) as Record<string, string>
  const want = sums[zipName(t)]
  const good = (b: Buffer) => createHash('sha256').update(b).digest('hex') === want
  const local = have(t)
  if (local) { const b = await readFile(local); if (good(b)) return b; if (local === cached(t)) await rm(local) }
  say('Downloading…')
  const b = await download(`https://github.com/electron/electron/releases/download/v${VERSION}/${zipName(t)}`, say, 0)
  if (!good(b)) throw new Error("The download was damaged, so it wasn't used. Try again.")
  await mkdir(join(app.getPath('userData'), 'runtimes'), { recursive: true })
  await write(cached(t), [b])
  return b
}
async function write(path: string, parts: Buffer[]) {
  const f = await open(`${path}.part`, 'w')
  try { for (const p of parts) await f.writeFile(p) } finally { await f.close() }
  await rename(`${path}.part`, path)
}

/* --------------------------------------------------------------- calls */

function calls(win: BrowserWindow) {
  const handle = (name: string, f: (...a: any[]) => unknown) => ipcMain.handle(name, (e, ...a) => { if (!e.senderFrame?.url.startsWith('app://local/')) throw new Error('Not allowed'); return f(...a) })
  handle('list', () => projects.list())
  handle('load', (id: string) => projects.load(id))
  handle('save', (id: string, title: string, json: string, changed: [string, Uint8Array | null][]) => projects.save(id, title, json, changed))
  // To the recycle bin rather than gone for good.
  handle('remove', async (id: string) => { await shell.trashItem(await projects.dir(id)) })
  handle('reveal', async (id: string) => { await shell.openPath(await projects.dir(id)) })
  handle('showFile', (p: string) => shell.showItemInFolder(p))
  handle('libraryList', () => library.list())
  handle('libraryLoad', (id: string) => library.load(id))
  handle('librarySave', (id: string, card: unknown, bytes: Uint8Array) => library.save(id, card, bytes))
  handle('libraryRemove', (id: string) => library.remove(id))
  handle('approved', async () => { const r = await net.fetch(APPROVED_URL, { cache: 'no-cache', signal: AbortSignal.timeout(8000) }); return r.ok ? r.json() : null })
  handle('downloadExpansion', async (a: Approved) => {
    // The address is built here from checked parts, never taken from the page.
    if (!readApproved({ use: 'current', current: a, previous: null })) throw new Error('Unknown version.')
    const b = await download(zipUrl(a), (t) => win.webContents.send('progress', t), a.size)
    if (createHash('sha256').update(b).digest('hex') !== a.sha256) throw new Error("The download didn't match its checksum, so it wasn't used. Try again, or choose a ZIP you downloaded yourself.")
    return new Uint8Array(b)
  })
  handle('targets', () => TARGETS.map((t) => ({ ...t, ready: !!have(t.id) })))
  handle('export', async (job: { target: Target; pack: Uint8Array; title: string; id: string }) => {
    if (!TARGETS.some((t) => t.id === job.target)) throw new Error('Unknown kind of computer.')
    const say = (t: string) => win.webContents.send('progress', t)
    const suffix = { 'win32-x64': 'Windows', 'darwin-arm64': 'Mac', 'darwin-x64': 'Mac Intel', 'linux-x64': 'Linux' }[job.target]
    const to = await dialog.showSaveDialog(win, { defaultPath: join(app.getPath('downloads'), `${safeName(job.title)} for ${suffix}.zip`), filters: [{ name: 'Zip file', extensions: ['zip'] }] })
    if (to.canceled || !to.filePath) return { cancelled: true }
    const blank = await runtime(job.target, say)
    say('Building your game…')
    const files = new Map<string, Uint8Array>()
    for (const f of playerFiles(JSON.parse(await readFile(join(web, '.vite', 'manifest.json'), 'utf8')))) files.set(f, await readFile(join(web, f)))
    const [main, preload, licences] = await Promise.all(['game-main.cjs', 'game-preload.cjs', 'LICENCES.txt'].map((f) => readFile(join(__dirname, f))))
    await write(to.filePath, buildGame(job.target, blank, { ...job, web: files, main, preload, licences: licences.toString('utf8') }))
    return { path: to.filePath }
  })
}

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(() => {
  serve(web)
  quiet()
  const mac = process.platform === 'darwin'
  // No Edit menu undo on Windows and Linux: Ctrl+Z belongs to the editor.
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }, { role: 'windowMenu' }]) : null)
  const win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, title: 'Game Studio', webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false } })
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://local/')) e.preventDefault() })
  calls(win)
  win.on('close', (e) => { if (win.webContents.isCrashed()) return; e.preventDefault(); win.webContents.send('closing') })
  ipcMain.on('close-now', () => win.destroy())
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus() })
  void win.loadURL('app://local/index.html')
})
app.on('window-all-closed', () => app.quit())
