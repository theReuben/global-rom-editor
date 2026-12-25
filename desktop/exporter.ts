/** Turns a packed project into a double-click app for Windows, macOS or Linux. */
import { inflateRawSync } from 'node:zlib'
import { fileEntry, readZip, writeZip, type Entry } from './zip'

export const TARGETS = [
  { id: 'win32-x64', label: 'Windows' },
  { id: 'darwin-arm64', label: 'Mac (Apple silicon)' },
  { id: 'darwin-x64', label: 'Mac (Intel)' },
  { id: 'linux-x64', label: 'Linux' },
] as const
export type Target = (typeof TARGETS)[number]['id']

/** A title that every operating system accepts as a file name. */
export function safeName(title: string): string {
  const s = title.normalize('NFC').replace(/[^\p{L}\p{N} _'&!-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim()
  return !s || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? 'My game' : s
}
const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`)

export interface GameFiles {
  title: string
  id: string
  pack: Uint8Array
  /** Built player page: path → bytes. */
  web: Map<string, Uint8Array>
  main: Uint8Array
  preload: Uint8Array
  licences: string
}

export function buildGame(target: Target, runtime: Buffer, g: GameFiles): Buffer[] {
  const name = safeName(g.title)
  const mac = target.startsWith('darwin'), linux = target.startsWith('linux')
  const root = mac ? '' : `${name}/${linux ? 'game/' : ''}`
  const resources = mac ? `${name}.app/Contents/Resources/` : `${root}resources/`
  const out: Entry[] = []
  for (const e of readZip(runtime)) {
    if (/default_app\.asar$/.test(e.name)) continue
    // The seal no longer matches once a game is inside.
    if (e.name.startsWith('Electron.app/Contents/_CodeSignature/')) continue
    if (e.name === 'Electron.app/Contents/Info.plist') {
      const text = (e.method ? inflateRawSync(e.data) : e.data).toString('utf8')
      const set = (t: string, k: string, v: string) => t.replace(new RegExp(`(<key>${k}</key>\\s*<string>)[^<]*`), (_, a) => a + v)
      out.push(fileEntry(`${name}.app/Contents/Info.plist`, Buffer.from(set(set(set(text, 'CFBundleDisplayName', xml(name)), 'CFBundleName', xml(name)), 'CFBundleIdentifier', `game.studio.g${g.id.replace(/[^a-zA-Z0-9]/g, '')}`))))
      continue
    }
    const to = mac ? e.name.replace(/^Electron\.app\//, `${name}.app/`) : root + (e.name === 'electron.exe' ? `${name}.exe` : e.name)
    out.push({ ...e, name: to })
  }
  const add = (path: string, b: Uint8Array | string) => out.push(fileEntry(`${resources}app/${path}`, typeof b === 'string' ? Buffer.from(b) : b))
  add('package.json', JSON.stringify({ name: `game-${g.id.toLowerCase().replace(/[^a-z0-9]/g, '')}`, productName: name, version: '1.0.0', main: 'main.cjs', gameId: g.id }))
  add('main.cjs', g.main)
  add('preload.cjs', g.preload)
  add('LICENCES.txt', g.licences)
  for (const [k, v] of g.web) add(`web/${k}`, v)
  add('web/game.pack', g.pack)
  if (linux)
    // Some distributions block the sandbox for apps that weren't installed;
    // a game only ever loads its own files, so it can run without.
    out.push(fileEntry(`${name}/Play ${name}.sh`, Buffer.from('#!/bin/sh\ncd "$(dirname "$(readlink -f "$0")")/game" || exit 1\nif unshare -Ur true 2>/dev/null; then exec ./electron "$@"; else exec ./electron --no-sandbox "$@"; fi\n'), 0o755))
  if (mac)
    out.push(fileEntry('How to open.txt', Buffer.from(`Move "${name}" to your Applications folder and open it.\n\nmacOS warns about apps that aren't from the App Store. If it does:\n1. Open System Settings, then Privacy & Security.\n2. Scroll down and choose "Open Anyway".\n\nIf macOS says the app is damaged, open Terminal, type\n    xattr -cr \nthen a space, drag the app onto the Terminal window, press Return, and open it again.\n`)))
  return writeZip(out)
}

interface ManifestEntry { file: string; imports?: string[]; dynamicImports?: string[]; css?: string[]; assets?: string[] }
/** Files the player page needs, following imports in the build manifest. */
export function playerFiles(manifest: Record<string, ManifestEntry>): string[] {
  const out = new Set<string>(['play.html']), seen = new Set<string>()
  const visit = (k: string) => {
    const m = manifest[k]
    if (!m || seen.has(k)) return
    seen.add(k)
    for (const f of [m.file, ...(m.css ?? []), ...(m.assets ?? [])]) out.add(f)
    for (const i of [...(m.imports ?? []), ...(m.dynamicImports ?? [])]) visit(i)
  }
  visit('play.html')
  return [...out]
}
