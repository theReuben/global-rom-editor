/**
 * The weekly emerald-expansion check. Reads only; the workflow does the
 * publishing. Everything it downloads stays in a temporary folder, and
 * what it reports is names, counts and checksums, never pictures.
 *
 *   npm run check:expansion -- [--approve 1.19.0] [--local 1.19.0=file.zip] [--out result.json]
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildGame, playerFiles } from '../../desktop/exporter'
import { packProject, usedAssets } from '../../src/engine/pack'
import { EXPANSION_REPO, newer, readApproved, zipUrl, type Approved, type ApprovedFile } from '../../src/import/approved'
import { importExpansion } from '../../src/import/expansion'
import { zipSource } from '../../src/import/zip-source'
import { battleAll, concerns, counts, faults, LIMITS, problems, sampleGame, type Loaded } from './compare'

const FILE = 'community/emerald-expansion.json'
export interface Outcome { outcome: 'none' | 'approve' | 'hold' | 'fail'; version: string; title: string; report: string; file?: string }

const arg = (n: string) => { const i = process.argv.indexOf(n); return i < 0 ? '' : (process.argv[i + 1] ?? '') }
const dir = mkdtempSync(join(tmpdir(), 'expansion-check-'))
const log = (s: string) => console.log(`[${(process.uptime()).toFixed(1)}s] ${s}`)
/** Text from outside goes into issues, so it can't carry mentions, links or markup. */
const plain = (s: string) => s.replace(/[^\p{L}\p{N} .,;:'’()→%×…?!\-♀♂é]/gu, ' ').slice(0, 1500)

function releases(): Map<string, string> {
  const out = new Map<string, string>()
  const text = execFileSync('git', ['ls-remote', '--tags', `https://github.com/${EXPANSION_REPO}`], { encoding: 'utf8', maxBuffer: 1e8 })
  // Annotated tags list the tag first and the commit it points to (^{}) after.
  for (const m of text.matchAll(/^([0-9a-f]{40})\trefs\/tags\/expansion\/(\d+\.\d+\.\d+)(\^\{\})?$/gm)) if (m[3] || !out.has(m[2])) out.set(m[2], m[1])
  return out
}
async function fetchZip(commit: string): Promise<Uint8Array> {
  const res = await fetch(zipUrl({ commit }), { signal: AbortSignal.timeout(300_000) })
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for the ZIP.`)
  return new Uint8Array(await res.arrayBuffer())
}
const local = (v: string) => { const [want, path] = arg('--local').split('='); return want === v && path ? new Uint8Array(readFileSync(path)) : null }
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

/** Exports the sample as a Linux app, starts it, and plays it through in the real window. */
async function playSample(x: Loaded): Promise<string[]> {
  const { project, files } = sampleGame(x), out: string[] = []
  const wrong = problems(project, files)
  if (wrong.length) out.push(`The sample game has ${wrong.length} problems: ${wrong.slice(0, 10).join('; ')}`)
  const broken = battleAll(project)
  if (broken.length) out.push(`${broken.length} battles failed: ${broken.slice(0, 10).join('; ')}`)
  log(`battled ${Object.keys(project.species).length} Pokémon and ${Object.keys(project.trainers).length} trainers`)
  // Starter art lives outside the pack; the game needs its tiles and characters.
  const art = 'src/starter/assets'
  for (const f of readdirSync(art, { recursive: true, encoding: 'utf8' })) if (/\.\w+$/.test(f)) files.set(f.replace(/\\/g, '/'), new Uint8Array(readFileSync(join(art, f))))
  const pack = packProject(project, usedAssets(project, files))
  if (arg('--keep')) writeFileSync(arg('--keep'), pack)
  const runtime = readdirSync('desktop/runtimes').find((f) => f.endsWith('linux-x64.zip'))
  if (!runtime) throw new Error('The Linux runtime is missing; run "tsx desktop/build.ts --runtime" first.')
  const web = new Map(playerFiles(JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'))).map((f) => [f, new Uint8Array(readFileSync(join('dist', f)))]))
  const read = (f: string) => readFileSync(`dist-desktop/${f}`)
  writeFileSync(join(dir, 'game.zip'), Buffer.concat(buildGame('linux-x64', readFileSync(`desktop/runtimes/${runtime}`), { title: 'Sample', id: 'sample', pack, web, main: read('game-main.cjs'), preload: read('game-preload.cjs'), licences: read('LICENCES.txt').toString() })))
  execFileSync('unzip', ['-q', join(dir, 'game.zip'), '-d', dir])
  const inside = readdirSync(join(dir, 'Sample'), { recursive: true, encoding: 'utf8' }).find((f) => f.endsWith('game.pack'))
  if (!inside) throw new Error('The exported app has no game in it.')
  const [app, smoke] = await Promise.all([startsUp(join(dir, 'Sample', 'game', 'electron')), run(join('node_modules/electron/dist/electron'), ['--no-sandbox', 'dist-desktop/smoke.cjs', join(dir, 'Sample', inside)], 90_000)])
  if (!app) out.push("The exported app didn't start.")
  if (smoke.code !== 0) out.push(`Playing the sample game failed: ${smoke.text.split('\n').filter((l) => l.startsWith('SMOKE')).join('; ') || `exit code ${smoke.code}`}`)
  return out
}
function run(cmd: string, args: string[], ms: number): Promise<{ code: number | null; text: string }> {
  return new Promise((ok) => {
    const p = spawn(cmd, args), t = setTimeout(() => p.kill('SIGKILL'), ms)
    let text = ''
    p.stdout.on('data', (d) => { text += d }); p.stderr.on('data', (d) => { text += d })
    p.on('error', (e) => { clearTimeout(t); ok({ code: 1, text: String(e) }) })
    p.on('close', (code) => { clearTimeout(t); ok({ code, text }) })
  })
}
/** Opens the exported app itself and waits for its page to show the game. */
async function startsUp(exe: string): Promise<boolean> {
  const port = 9300 + Math.floor(Math.random() * 500)
  const p = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${port}`], { stdio: 'ignore', env: { ...process.env, GAME_SAVE_DIR: join(dir, 'save') } })
  p.on('error', () => {})
  try {
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 250))
      const pages = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json() as Promise<{ title: string }[]>).catch(() => [])
      if (pages.some((x) => x.title === 'Sample')) return true
      if (p.exitCode !== null) return false
    }
    return false
  } finally { p.kill('SIGKILL') }
}

async function check(): Promise<Outcome> {
  const file = readApproved(JSON.parse(readFileSync(FILE, 'utf8')))
  if (!file) return { outcome: 'fail', version: '', title: 'The approved emerald-expansion file is damaged', report: `${FILE} could not be read, so apps are using the copy they came with.` }
  const approve = arg('--approve'), tags = releases()
  const newest = [...tags.keys()].reduce((a, b) => (newer(b, a) ? b : a), '0.0.0')
  const version = approve || newest
  // What people are getting now must still download correctly.
  const base = file.use === 'previous' ? file.previous! : file.current
  const oldZip = local(base.version) ?? (await fetchZip(base.commit))
  const old = await importExpansion(zipSource(oldZip))
  let healed: ApprovedFile | null = null
  if (sha(oldZip) !== base.sha256) {
    if (old.pack.hash !== base.content) return { outcome: 'fail', version: base.version, title: `emerald-expansion ${base.version} no longer matches its checksum`, report: 'The approved download has changed. The app refuses to use it, so new downloads are failing until this is looked at.' }
    // Same files, packed differently by GitHub: only the checksum of the ZIP moves.
    healed = structuredClone(file)
    Object.assign(file.use === 'previous' ? healed.previous! : healed.current, { sha256: sha(oldZip), size: oldZip.length })
  }
  log(`approved: ${base.version}, newest: ${newest}`)
  if (!/^\d+\.\d+\.\d+$/.test(version) || !tags.has(version)) return { outcome: 'fail', version, title: `There is no emerald-expansion release ${plain(version)}`, report: 'Check the version number and run it again.' }
  if (!newer(version, file.current.version)) {
    const again = healed ? { outcome: 'approve' as const, file: text(healed), title: `emerald-expansion ${base.version}: refresh checksum`, report: 'GitHub repacked the same files.' } : { outcome: 'none' as const, title: '', report: '' }
    return { version: base.version, ...again }
  }

  const name = `emerald-expansion ${version}`, zip = local(version) ?? (await fetchZip(tags.get(version)!))
  const failed = (l: string[]): Outcome => ({ outcome: 'fail', version, title: `${name} didn't pass its checks`, report: [`People keep getting ${base.version}. What went wrong:`, '', ...l.map((x) => `- ${plain(x)}`)].join('\n') })
  let now: Loaded
  try { now = await importExpansion(zipSource(zip)) } catch (e) { return failed([`The importer stopped: ${(e as Error).message}`]) }
  if (now.pack.version !== version) return failed([`The files say they are version ${now.pack.version}.`])
  log(`imported ${JSON.stringify(counts(now.pack))}`)
  const wrong = faults(now)
  try { wrong.push(...(await playSample(now))) } catch (e) { wrong.push(`The sample game could not be made: ${(e as Error).message}`) }
  if (wrong.length) return failed(wrong)
  const { hold, summary } = concerns(old, now)
  log('compared')
  const entry: Approved = { version, commit: tags.get(version)!, sha256: sha(zip), content: now.pack.hash, size: zip.length, approved: new Date().toISOString().slice(0, 10), counts: counts(now.pack) }
  const next: ApprovedFile = { use: 'current', current: entry, previous: healed ? (healed.use === 'previous' ? healed.previous! : healed.current) : base }
  const notes = summary.length ? ['', 'Also in this version:', ...summary.map((x) => `- ${plain(x)}`)] : []
  if (hold.length && approve !== version) return { outcome: 'hold', version, title: `${name} needs your approval`, report: [`It passed every check, but it changes more than usual, so people keep getting ${base.version} for now.`, '', ...hold.map((x) => `- ${plain(x)}`), ...notes, '', `**To approve it:** open Actions, choose "Check emerald-expansion", press "Run workflow", and type \`${version}\` in the box. To decline, close this issue.`, '', `It is held when anything is removed, when more than ${LIMITS.changedShare * 100}% of Pokémon (at least ${LIMITS.changedMin}) change stats, types or abilities, when one stat moves by more than ${LIMITS.statJump}, or when more than ${LIMITS.artShare * 100}% are redrawn.`].join('\n') }
  return { outcome: 'approve', version, title: `Approve ${name}`, report: [...(hold.length ? ['Approved by hand:', ...hold.map((x) => `- ${plain(x)}`)] : ['Passed every check.']), ...notes].join('\n'), file: text(next) }
}
const text = (f: ApprovedFile) => `${JSON.stringify(f, null, 2)}\n`

async function main() {
  let r: Outcome
  try { r = await check() } catch (e) { r = { outcome: 'fail', version: '', title: "The weekly emerald-expansion check couldn't finish", report: `People keep getting the last approved version. ${plain((e as Error).message)}` } } finally { rmSync(dir, { recursive: true, force: true }) }
  console.log(`${r.outcome}: ${r.title}\n${r.report}`)
  const out = arg('--out')
  if (out) { if (!existsSync('.expansion-check')) mkdirSync('.expansion-check'); writeFileSync(out, JSON.stringify(r)) }
}
await main()
process.exit(0)
