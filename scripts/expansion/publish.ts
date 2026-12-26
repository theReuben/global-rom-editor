/**
 * Second half of the weekly check: commits an approved version, or opens an
 * issue. Runs without npm packages, and the only file it can commit is the
 * approved-version one.
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { readApproved } from '../../src/import/approved.ts'

const FILE = 'community/emerald-expansion.json'
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
const link = process.env.RUN_URL ? `\n\n[Details of this check](${process.env.RUN_URL})` : ''

const r = process.env.RESULT ? JSON.parse(process.env.RESULT) : { outcome: 'fail', version: '', title: "The weekly emerald-expansion check couldn't run", report: 'It stopped before it could look at a release. People keep getting the last approved version.' }

if (r.outcome === 'none') console.log('Nothing new.')
else if (r.outcome === 'approve') {
  if (!readApproved(JSON.parse(r.file))) throw new Error('Refusing to publish a damaged approved-version file.')
  writeFileSync(FILE, r.file)
  run('git', 'config', 'user.name', 'github-actions[bot]')
  run('git', 'config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com')
  run('git', 'add', '--', FILE)
  run('git', 'commit', '-m', `${r.title}\n\n${r.report}`, '--', FILE)
  // Someone may have pushed while the check ran.
  for (let i = 0; ; i++) try { run('git', 'push'); break } catch (e) { if (i === 2) throw e; run('git', 'pull', '--rebase') }
  for (const i of issues()) if (i.state === 'OPEN' && i.title.startsWith(`emerald-expansion ${r.version} `)) run('gh', 'issue', 'close', String(i.number), '--comment', `Version ${r.version} is now approved.${link}`)
} else {
  // One issue per problem, not one per week. A closed one means it was dealt with or declined.
  if (issues().some((i) => i.title === r.title && (i.state === 'OPEN' || r.version))) console.log(`Already reported: ${r.title}`)
  else run('gh', 'issue', 'create', '--title', r.title, '--body', r.report + link)
}
function issues(): { number: number; title: string; state: string }[] {
  return JSON.parse(run('gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', 'emerald-expansion in:title', '--json', 'number,title,state'))
}
