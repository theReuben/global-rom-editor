/** Bundles the desktop code; `--runtime` also fetches this computer's blank app for offline exports. */
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const out = 'dist-desktop'
await build({ entryPoints: ['main', 'preload', 'game-main', 'game-preload', 'smoke'].map((f) => `desktop/${f}.ts`), outdir: out, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], minify: false })
copyFileSync('node_modules/electron/checksums.json', `${out}/checksums.json`)
const text = (d: string) => { const f = readdirSync(d).find((n) => /^licen[cs]e/i.test(n)); if (f) return readFileSync(join(d, f), 'utf8'); const j = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')); return `${j.license} licence. ${j.author?.name ?? j.author ?? ''} ${j.homepage ?? ''}`.trim() + '\n' }
writeFileSync(`${out}/LICENCES.txt`, [['Game Studio', '.'], ...['@pkmn/sim', '@pkmn/sets', '@pkmn/streams', 'ts-chacha20', 'fflate', 'immer', 'react', 'react-dom', 'scheduler', 'electron'].map((n) => [n, `node_modules/${n}`])].map(([n, dir]) => `${n}\n${'='.repeat(n.length)}\n${text(dir)}`).join('\n\n'))

if (process.argv.includes('--runtime')) {
  const version = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version
  const name = `electron-v${version}-${process.platform}-${process.arch}.zip`, to = `desktop/runtimes/${name}`
  if (!existsSync(to)) {
    const res = await fetch(`https://github.com/electron/electron/releases/download/v${version}/${name}`)
    if (!res.ok) throw new Error(`Could not download ${name}: ${res.status}`)
    const b = Buffer.from(await res.arrayBuffer())
    const want = JSON.parse(readFileSync('node_modules/electron/checksums.json', 'utf8'))[name]
    if (createHash('sha256').update(b).digest('hex') !== want) throw new Error(`${name} failed its checksum`)
    mkdirSync('desktop/runtimes', { recursive: true })
    writeFileSync(to, b)
  }
}
