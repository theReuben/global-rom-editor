/** Main process of a finished game. */
import { app, BrowserWindow, clipboard, ipcMain, Menu } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Line } from './link'
import { offline, quiet, registerScheme, serve } from './serve'

const info = JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf8')) as { productName: string; gameId: string }
app.setName(info.productName)
// Named by id, so renaming the game keeps everyone's saves.
const home = process.env.GAME_SAVE_DIR || join(app.getPath('appData'), 'Game Studio Games', info.gameId)
app.setPath('userData', home)
registerScheme()
offline()
// Lets a friend's code say where this computer is, which is what it's for.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')
Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'windowMenu' }]) : null)

const save = join(home, 'save.json')
let queue: Promise<unknown> = Promise.resolve()
ipcMain.handle('read', async () => {
  for (const f of [save, `${save}.old`]) { try { const t = await readFile(f, 'utf8'); JSON.parse(t); return t } catch { /* try the older copy */ } }
  return null
})
ipcMain.handle('write', (_e, json: string) => {
  // Written beside, then swapped in: a power cut can't leave half a save.
  const job = queue.catch(() => {}).then(async () => { await mkdir(home, { recursive: true }); await writeFile(`${save}.new`, String(json)); if (existsSync(save)) await rename(save, `${save}.old`); await rename(`${save}.new`, save) })
  queue = job
  return job
})
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(() => {
  serve(join(__dirname, 'web'))
  quiet()
  const win = new BrowserWindow({ width: 960, height: 640, minWidth: 240, minHeight: 160, useContentSize: true, title: info.productName, backgroundColor: '#101018', webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  ipcMain.on('fullscreen', () => win.setFullScreen(!win.isFullScreen()))
  ipcMain.on('quit', () => app.quit())
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus() })
  const line = new Line((what, text) => { if (!win.isDestroyed()) win.webContents.send('link', what, text) })
  ipcMain.handle('link-host', (_e, game: string, name: string) => line.host(String(game), String(name)))
  ipcMain.handle('link-find', (_e, game: string) => line.find(String(game)))
  ipcMain.handle('link-join', (_e, game: string, at: string) => line.join(String(game), String(at)))
  ipcMain.on('link-send', (_e, text: string) => line.send(String(text)))
  ipcMain.handle('copy', (_e, text: string) => { clipboard.writeText(String(text).slice(0, 20000)); return true })
  ipcMain.handle('paste', async () => String(await clipboard.readText()).slice(0, 20000))
  ipcMain.on('link-close', () => line.close())
  win.on('closed', () => line.close())
  void win.loadURL('app://local/play.html')
})
app.on('window-all-closed', () => void queue.catch(() => {}).then(() => app.quit()))
