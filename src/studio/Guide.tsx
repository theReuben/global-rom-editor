/** The panel that walks someone through their first game. It never blocks the editor. */
import { useEffect, useSyncExternalStore } from 'react'
import { GUIDE, nextStep, type GuideFlags } from './guide-steps'
import { useTest } from './play'
import { useProject } from './store'
import { Button, Icon, IconButton } from './ui'

const KEY = 'guide'
let all: Record<string, GuideFlags> = {}
try { all = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {} } catch { /* starts afresh */ }
const subs = new Set<() => void>()
function put(id: string, f: GuideFlags) {
  all = { ...all, [id]: f }
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* only forgotten next time */ }
  subs.forEach((s) => s())
}
export const startGuide = (project: string) => put(project, { skipped: [] })
export const markGuide = (project: string, f: Partial<GuideFlags>) => { if (all[project]) put(project, { ...all[project], ...f }) }
export const useGuide = (project: string): GuideFlags | undefined => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => all[project])

export function Guide() {
  const p = useProject(), f = useGuide(p.id), testing = useTest() !== null
  useEffect(() => { if (testing) markGuide(p.id, { played: true }) }, [testing, p.id])
  const now = f && nextStep(p, f), on = !!f && !f.shut && !testing
  // What it points at can be further down a panel, or only appear once something else is pressed.
  useEffect(() => {
    if (!on || !now) return
    let last: Element | null = null
    const look = () => {
      const el = now.at.map((q) => document.querySelector(q)).find((e) => e && e.getClientRects().length) ?? null
      if (el && el !== last && !document.querySelector('dialog[open]')) el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      last = el
    }
    look()
    const t = setInterval(look, 400)
    return () => clearInterval(t)
  }, [on, now])
  if (!f || !on) return null
  const at = now ? GUIDE.indexOf(now) + 1 : GUIDE.length
  return <aside className="guide" aria-label="Your first game">
    {now && <style>{`${now.at.join(', ')} { outline: 3px solid var(--brand); outline-offset: 2px; border-radius: 6px }`}</style>}
    <header><strong>Your first game</strong><small>{now ? `Step ${at} of ${GUIDE.length}` : 'Done'}</small><span className="spring" /><IconButton icon="x" label="Close the guide" onClick={() => markGuide(p.id, { shut: true })} /></header>
    {now && <h3>{now.title}</h3>}
    <div role="status">{now ? <p>{now.text}</p> : <p>That's a whole game. From here, add more maps with +, turn people into trainers, or bring in your own art under Assets.</p>}</div>
    <details><summary>All steps</summary><ol>{GUIDE.map((s) => { const ok = s.done(p, f); return <li key={s.id} className={s === now ? 'now' : ok ? 'ok' : ''} aria-current={s === now ? 'step' : undefined}><Icon name={ok ? 'check' : 'right'} size={14} /><span>{s.title}{ok && <span className="sr"> (done)</span>}</span></li> })}</ol></details>
    {now ? <Button small look="quiet" onClick={() => markGuide(p.id, { skipped: [...f.skipped, now.id] })}>Skip this step</Button> : <Button small look="primary" onClick={() => markGuide(p.id, { shut: true })}>Finish</Button>}
  </aside>
}
