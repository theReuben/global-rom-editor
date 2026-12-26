import { expect, it } from 'vitest'
import { animFor, Effects, framesOf, groupsOf, playAnim, readyMade, type Stage } from '../src/engine/battle/anims'
import { builtinMoves } from '../src/engine/battle/dex'
import { TYPE_COLORS } from '../src/engine/ui'
import type { MoveAnim, MoveCategory } from '../src/engine/project'
import { tinyProject } from './studio-fixture'

const stage = (heard: string[] = []): Stage => ({ W: 240, H: 112, user: [65, 112], target: [176, 64], bodies: { user: { dx: 0, dy: 0 }, target: { dx: 0, dy: 0 } }, play: (s) => heard.push(s), picture: () => null })
/** Plays it to the end, drawing every frame. */
async function watch(a: MoveAnim, st = stage(), speed = 1) {
  let drawn = 0, frames = 0
  const c = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => { if (k === 'fillRect') drawn++ }), set: (t, k, v) => { t[k as string] = v; return true } }) as unknown as CanvasRenderingContext2D
  const fx = new Effects()
  await playAnim(a, st, fx, async (n, f) => { const m = Math.max(1, Math.round(n / speed)); for (let i = 1; i <= m; i++) { f(i / m); fx.draw(c, st); frames++ } })
  return { drawn, frames, fx }
}
const CATS: MoveCategory[] = ['Physical', 'Special', 'Status']

it('has something to show for every type and kind, and leaves everyone where they stood', async () => {
  for (const type of [...Object.keys(TYPE_COLORS), 'Sound']) for (const cat of CATS) for (const speed of [1, 2]) {
    const heard: string[] = [], st = stage(heard), r = await watch(readyMade(type, cat), st, speed)
    expect([type, cat, r.drawn > 20, heard.length > 0, r.frames < 110]).toEqual([type, cat, true, true, true])
    expect([st.bodies.user, st.bodies.target, r.fx.shake]).toEqual([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }, 0])
  }
})
it('works for every built-in move, and knows famous ones', () => {
  const p = tinyProject(), all = builtinMoves(p.rules.mechanics)
  for (const m of all) expect(animFor(p, m as { id: string; type: string; category: MoveCategory }).steps.length, m.id).toBeGreaterThan(0)
  const does = (id: string) => animFor(p, all.find((m) => m.id === id) as never).steps.map((s) => s.do)
  expect(does('earthquake')).toContain('shake')
  expect(does('hyperbeam')).toContain('beam')
  expect(does('gigadrain')).toContain('throw')
  expect(does('slash')).toContain('slash')
})
it("prefers a move's own animation, then its type's", () => {
  const p = tinyProject(), mine: MoveAnim = { steps: [{ do: 'wait' }] }, kind: MoveAnim = { steps: [{ do: 'swirl' }] }, m = { id: 'ember', type: 'Fire', category: 'Special' as const }
  p.anims = { 'Fire/Special': kind }
  expect(animFor(p, m)).toBe(kind)
  p.anims.ember = mine
  expect(animFor(p, m)).toBe(mine)
  expect(animFor(p, { ...m, id: 'flamewheel', category: 'Physical' }).steps.length).toBeGreaterThan(1)
})
it('starts steps together only where asked', () => {
  const a: MoveAnim = { steps: [{ do: 'shake', together: true }, { do: 'burst' }, { do: 'wait', frames: 5 }] }
  expect(groupsOf(a).map((g) => g.map((s) => s.do))).toEqual([['shake', 'burst'], ['wait']])
  expect(framesOf(a.steps[2])).toBe(5)
})
