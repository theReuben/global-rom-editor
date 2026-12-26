/** Packs the starter game and plays it in the real app window. Needs `desktop/build.ts` first. */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { packProject, usedAssets } from '../src/engine/pack'
import { starterProject } from '../src/starter'

const art = 'src/starter/assets', files = new Map<string, Uint8Array>()
for (const f of readdirSync(art, { recursive: true, encoding: 'utf8' })) if (/\.\w+$/.test(f)) files.set(f.replace(/\\/g, '/'), new Uint8Array(readFileSync(join(art, f))))
const project = starterProject('Starter'), dir = mkdtempSync(join(tmpdir(), 'starter-')), pack = join(dir, 'game.pack')
writeFileSync(pack, packProject(project, usedAssets(project, files)))
const { status } = spawnSync('node_modules/electron/dist/electron', ['--no-sandbox', 'dist-desktop/smoke.cjs', pack], { stdio: 'inherit', timeout: 240_000 })
rmSync(dir, { recursive: true, force: true })
process.exit(status ?? 1)
