import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildGame, playerFiles, safeName } from '../desktop/exporter'
import { Projects } from '../desktop/projects'
import { fileEntry, readZip, writeZip } from '../desktop/zip'
import { packProject, unpackProject, usedAssets } from '../src/engine/pack'
import { tinyProject } from './studio-fixture'

const bytes = (s: string) => new TextEncoder().encode(s), text = (b: Uint8Array) => new TextDecoder().decode(b)
const plist = '<plist><dict><key>CFBundleDisplayName</key>\n<string>Electron</string><key>CFBundleName</key><string>Electron</string><key>CFBundleIdentifier</key><string>com.github.Electron</string></dict></plist>'
const link = { ...fileEntry('Electron.app/Contents/Frameworks/Current', bytes('A')), attrs: (0o120755 << 16) >>> 0 }
const game = { title: 'Tom & Co: "Quest"?', id: 'ab1', pack: bytes('PACK'), web: new Map([['play.html', bytes('<html>')]]), main: bytes('main'), preload: bytes('pre'), licences: 'MIT' }

describe('exported apps', () => {
  it('names files safely on every system', () => {
    expect(safeName('Tom & Co: "Quest"?')).toBe('Tom & Co Quest')
    expect(safeName('../..')).toBe('My game')
    expect(safeName('CON')).toBe('My game')
    expect(safeName('ポケモン é')).toBe('ポケモン é')
  })
  it('makes a Windows app', () => {
    const z = unzipSync(Buffer.concat(buildGame('win32-x64', Buffer.concat(writeZip([fileEntry('electron.exe', bytes('EXE')), fileEntry('resources/default_app.asar', bytes('x'))])), game)))
    expect(text(z['Tom & Co Quest/Tom & Co Quest.exe'])).toBe('EXE')
    expect(text(z['Tom & Co Quest/resources/app/web/game.pack'])).toBe('PACK')
    expect(Object.keys(z).some((k) => k.includes('default_app'))).toBe(false)
  })
  it('makes a Mac app, keeping links and permissions', () => {
    const runtime = Buffer.concat(writeZip([fileEntry('Electron.app/Contents/Info.plist', bytes(plist)), fileEntry('Electron.app/Contents/MacOS/Electron', bytes('BIN'), 0o755), fileEntry('Electron.app/Contents/_CodeSignature/CodeResources', bytes('sig')), link]))
    const out = readZip(Buffer.concat(buildGame('darwin-arm64', runtime, game)))
    const at = (n: string) => out.find((e) => e.name === `Tom & Co Quest.app/Contents/${n}`)!
    expect(at('Frameworks/Current').attrs >>> 16).toBe(0o120755)
    expect((at('MacOS/Electron').attrs >>> 16) & 0o777).toBe(0o755)
    expect(at('_CodeSignature/CodeResources')).toBeUndefined()
    const info = text(unzipSync(Buffer.concat(writeZip([at('Info.plist')])))['Tom & Co Quest.app/Contents/Info.plist'])
    expect(info).toContain('<string>Tom &#38; Co Quest</string>')
    expect(info).toContain('game.studio.gab1')
  })
  it('follows shared chunks from the player page only', () => {
    expect(playerFiles({ 'play.html': { file: 'a.js', imports: ['_x.js'] }, '_x.js': { file: 'x.js', dynamicImports: ['d'] }, d: { file: 'd.js', css: ['d.css'] }, 'index.html': { file: 'studio.js' } }).sort()).toEqual(['a.js', 'd.css', 'd.js', 'play.html', 'x.js'])
  })
})

describe('projects on disk', () => {
  it('saves, reopens, and refuses to write outside its folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'studio-'))
    try {
      const a = new Projects(root), p = tinyProject()
      await a.save('id1', 'My: Game', JSON.stringify(p), [['pokemon/x/front.png', bytes('PNG')], ['gone.png', bytes('x')]])
      await a.save('id2', 'My: Game', JSON.stringify(p), [])
      await a.save('id1', 'Renamed', JSON.stringify(p), [['gone.png', null]])
      const b = new Projects(root)
      expect((await b.list()).map((x) => [x.id, x.title]).sort()).toEqual([['id1', 'Renamed'], ['id2', 'My: Game']])
      const r = await b.load('id1')
      expect(r.assets.map(([k, v]) => [k, text(v)])).toEqual([['pokemon/x/front.png', 'PNG']])
      await expect(b.save('id1', 'x', '{}', [['../../evil', bytes('x')]])).rejects.toThrow('unsafe')
      expect((await readdir(root)).length).toBe(2)
      expect(JSON.parse(await readFile(join(await b.dir('id1'), 'project.json'), 'utf8')).title).toBe('Tiny')
    } finally { await rm(root, { recursive: true }) }
  })
})

describe('project files', () => {
  it('round-trips, drops unused files, and rejects junk and newer versions', () => {
    const p = tinyProject(), assets = new Map([['hero.png', bytes('H')], ['spare.png', bytes('S')]])
    const r = unpackProject(packProject(p, usedAssets(p, assets)))
    expect(r.project).toEqual(p)
    expect([...r.assets.keys()]).toEqual(['hero.png'])
    expect(() => unpackProject(bytes('nope'))).toThrow("isn't a game project")
    expect(() => unpackProject(packProject({ ...p, format: 99 }, new Map()))).toThrow('newer version')
  })
})
