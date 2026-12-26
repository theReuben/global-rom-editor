import { expect, it } from 'vitest'
import { animFor, cast, castFiles, Effects, framesOf, lengthOf, playAnim, type Stage } from '../src/engine/battle/anims'
import { hue, packTape, readTape, squeeze, toHsl, USER, type Part, type Tape, type Track } from '../src/engine/battle/clips'
import type { Clip, MoveAnim, Project } from '../src/engine/project'
import { drift } from '../src/import/anims'
import { Machine } from '../src/import/c-machine'
import { Cpp } from '../src/import/cpp'
import { assemble } from '../src/import/gas'
import { addFromPack, emptyPack, everything } from '../src/import/library'
import { tinyProject } from './studio-fixture'

/* ---------------------------------------- running a source's own code */

const c = (text: string) => { const m = new Machine(); m.file = () => null; m.add(new Cpp().run(text)); m.reset(); return m }

it('runs C the way the console does', () => {
  const m = c(`
    typedef unsigned char u8; typedef signed short s16; typedef unsigned short u16; typedef unsigned int u32; typedef int s32;
    struct Thing { u8 a:4; u8 b:4; s16 at[3]; void (*next)(struct Thing *); };
    struct Thing gThings[2] = { [1] = { .a = 3, .at = { 1, -2, 3 } } };
    static void Step(struct Thing *t) { t->at[0] += 5; t->b++; }
    s32 Sum(s32 n) { s32 i, all = 0; for (i = 0; i < n; i++) { if (i == 2) continue; all += i; } return all; }
    s32 Go(void) { struct Thing *t = &gThings[1]; t->next = Step; t->next(t); t->next(t); return t->at[0] * 100 + t->b * 10 + t->a; }
    s32 Wrap(void) { u8 x = 250; s16 y = 32767; x += 10; y++; return x + (y < 0 ? 1000 : 0); }
    s32 Pick(s32 n) { switch (n) { case 1: return 10; case 2: n = 7; default: return n; } }
    s32 Half(s32 n) { do { n >>= 1; } while (n > 10); return n > 5 ? n : -n; }
  `)
  expect(m.call('Sum', 5)).toBe(8)
  expect(m.call('Go')).toBe(1123)
  expect(m.call('Wrap')).toBe(1004)
  expect([1, 2, 3].map((n) => m.call('Pick', n))).toEqual([10, 7, 3])
  expect(m.call('Half', 100) | 0).toBe(6)
  // Starting again puts everything back.
  m.reset()
  expect(m.call('Go')).toBe(1123)
})
it('stops code that never ends, and lets one function be stood in for', () => {
  const m = c('int Other(int); int Loop(void) { while (1) {} return 0; } int Ask(void) { return Other(4) + 1; }')
  m.natives.Other = (_: Machine, [n]: number[]) => n * 2
  expect(m.call('Ask')).toBe(9)
  m.budget = 10000
  expect(() => m.call('Loop')).toThrow()
})
it('assembles scripts made of macros', () => {
  const m = c('int gHere;'), cpp = new Cpp()
  const at = assemble(m, cpp, '\t.macro say n:req, more=2\n\t.byte 1\n\t.byte \\n\n\t.2byte \\more\n\t.endm\n', 'First::\n\tsay 5\n\tsay 6, 300\nSecond::\n\tsay n=7\n')
  const a = at.get('First')!, b = at.get('Second')!
  expect(b - a).toBe(8)
  expect([...m.U8.subarray(a, a + 12)]).toEqual([1, 5, 2, 0, 1, 6, 44, 1, 1, 7, 2, 0])
})
it('tells a palette fading towards a colour from one that stays', () => {
  const was = [0x001f, 0x03e0, 0x7c00, 0x1234], half = was.map((v) => [0, 5, 10].reduce((o, s) => o | (Math.round((((v >> s) & 31) + 31) / 2) << s), 0))
  expect(drift(was, was)).toEqual([0, 0])
  const [much, to] = drift(was, half)
  expect([much, to & 31, (to >> 5) & 31, (to >> 10) & 31].map((v, i) => Math.abs(v - (i ? 31 : 8)) <= 1)).toEqual([true, true, true, true])
})

/* ------------------------------------------------------- playing them */

it('squeezes columns of numbers without losing any', () => {
  expect(squeeze([4, 4, 4])).toBe(4)
  expect(squeeze([1, 2, 3, 3])).toEqual([1, 1, 2, 0, 1])
  const track: Track = { f: 3, p: [], u: [], t: [], b: [], l: [], s: [[1, 'x']] }
  expect(readTape(packTape({ you: track, foe: track }))).toEqual({ you: track, foe: track })
})
/** A made-up recording: a picture crossing over ten frames, and the user hopping. */
const crossing = (from: number[], to: number[]): Track => {
  const line = (a: number, b: number) => squeeze(Array.from({ length: 10 }, (_, i) => Math.round(a + ((b - a) * i) / 9)))
  const body = (x: number, y: number, hop = 0) => [x, hop ? squeeze(Array.from({ length: 10 }, (_, i) => y - (i === 5 ? hop : 0))) : y, 256, 0, 0, 256, 16, 0, 0]
  const part = [0, 0, 0, 10, line(from[0], to[0]), line(from[1], to[1]), 256, 0, 0, 256, 16, 0, 0, 0] as Part
  return { f: 10, p: [part, [USER, 2, 3, 3, from[0], from[1], 256, 0, 0, 256, 16, 0, 0]], u: body(from[0], from[1], 6), t: body(to[0], to[1]), b: [], l: [], s: [[0, 'ex-se_a'], [8, 'ex-se_b']] }
}
const tape: Tape = { you: crossing([72, 80], [176, 40]), foe: crossing([176, 40], [72, 80]) }
const clip: Clip = { id: 'ember', name: 'Ember', file: 'ember.clip', frames: 10, pics: [{ file: 'spark.png', name: 'Spark', w: 8, h: 8 }], backs: [], sounds: ['ex-se_a', 'ex-se_b'] }
const files = new Map([['ember.clip', packTape(tape)], ['spark.png', new Uint8Array([1])]])
const withClip = (): Project => ({ ...tinyProject(), clips: { ember: clip } })

async function show(p: Project, a: MoveAnim, back = false) {
  const heard: string[] = [], at: [number, number][] = [], hops: number[] = [], ends = { you: [65, 110], foe: [175, 64] } as const
  let here = [0, 0], twins = 0
  const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : k === 'translate' ? (x: number, y: number) => { here = [x, y] } : k === 'drawImage' ? () => at.push(here as [number, number]) : () => {}), set: (t, k, v) => { t[k as string] = v; return true } }) as unknown as CanvasRenderingContext2D
  const st: Stage = { W: 240, H: 112, user: [...ends[back ? 'foe' : 'you']], target: [...ends[back ? 'you' : 'foe']], bodies: { user: { dx: 0, dy: 0 }, target: { dx: 0, dy: 0 } }, play: (s) => heard.push(s), picture: () => null, tape: (f) => files.get(f) ?? null, sheet: () => ({ width: 8, height: 8 }) as ImageBitmap, twin: () => { twins++ } }
  const fx = new Effects(), cs = cast(p, a, 'mine')
  let frames = 0
  await playAnim(cs, st, fx, async (n, f) => { for (let i = 1; i <= n; i++) { f(i / n); hops.push(st.bodies.user.dy); fx.under(ctx, 2); fx.under(ctx, 1); fx.draw(ctx, st); frames++ } })
  return { heard, at, hops, frames, twins, st, cs }
}
const lent = (more = {}): MoveAnim => ({ steps: [{ do: 'move', move: 'ember', ...more }] })

it('plays a recording from either side, between wherever the two stand', async () => {
  for (const back of [false, true]) {
    const r = await show(withClip(), lent(), back), first = r.at[0], last = r.at[r.at.length - 1]
    expect(r.frames).toBe(10)
    expect(back ? first[0] > 160 && last[0] < 90 : first[0] < 80 && last[0] > 140).toBe(true)
    expect(r.heard).toEqual(['ex-se_a', 'ex-se_b'])
    expect(r.twins).toBe(3)
    expect(Math.min(...r.hops)).toBe(-6)
    expect(r.st.bodies).toEqual({ user: { dx: 0, dy: 0 }, target: { dx: 0, dy: 0 } })
  }
})
it('trims, slows down, turns round, hides and quietens a borrowed animation', async () => {
  const p = withClip()
  expect((await show(p, lent({ from: 5 }))).heard).toEqual(['ex-se_b'])
  expect((await show(p, lent({ from: 2, to: 6 }))).frames).toBe(4)
  const slow = await show(p, lent({ frames: 30 }))
  expect([slow.frames, slow.heard.length]).toEqual([30, 2])
  expect((await show(p, lent({ back: true }))).at[0][0]).toBeGreaterThan(160)
  expect((await show(p, lent({ hide: ['Spark'] }))).at).toEqual([])
  expect((await show(p, lent({ quiet: true }))).heard).toEqual([])
  expect((await show(p, lent({ still: true }))).hops.every((h) => h === 0)).toBe(true)
})
it('uses the original for unchanged moves and for moves based on them, unless told not to', () => {
  const p = withClip(), ember = { id: 'ember', type: 'Fire', category: 'Special' as const }
  expect(animFor(p, ember)).toEqual({ steps: [{ do: 'move', move: 'ember' }] })
  p.moves.mine = { id: 'mine', name: 'Mine', type: 'Ice', category: 'Special', power: 1, accuracy: 1, pp: 1, desc: '', basedOn: 'ember' }
  expect(animFor(p, { ...ember, id: 'mine', type: 'Ice' }).steps[0].move).toBe('ember')
  expect(animFor({ ...p, plainAnims: true }, ember).steps[0].do).not.toBe('move')
  expect(animFor({ ...p, anims: { 'Fire/Special': { steps: [{ do: 'wait' }] } } }, ember).steps[0].do).toBe('wait')
})
it('borrows ready-made animations too, in new colours', () => {
  const p = tinyProject(), one = cast(p, { steps: [{ do: 'move', move: 'earthquake', color: '#4060f0', size: 2, quiet: true }] })
  const inner = one.steps[0].inner!.steps
  expect(inner.length).toBeGreaterThan(1)
  expect(inner.filter((s) => s.color).every((s) => s.color === '#4060f0')).toBe(true)
  expect(inner.some((s) => s.sound)).toBe(false)
  expect(framesOf(one.steps[0])).toBe(lengthOf(one.steps[0].inner!))
})
it('never goes round in circles', async () => {
  const p = withClip(), use = (move: string): MoveAnim => ({ steps: [{ do: 'move', move }, { do: 'wait', frames: 1 }] })
  p.anims = { ember: use('scratch'), scratch: use('ember'), pound: use('pound') }
  expect(castFiles(cast(p, p.anims.ember, 'ember'))).toEqual(['spark.png'])
  expect(cast(p, p.anims.pound, 'pound').steps[0].inner!.steps.length).toBeGreaterThan(0)
  expect((await show(p, use('ember'))).frames).toBeGreaterThan(10)
  // A move that has since been deleted still shows something.
  expect(cast(p, use('mygonemove')).steps[0].inner!.steps.length).toBeGreaterThan(0)
})
it('recolours by hue, keeping light, dark, outlines and glints', () => {
  const blue = toHsl(64, 96, 240), h = (c: [number, number, number]) => toHsl(...hue(c, blue))[0]
  expect([h([240, 80, 32]), h([120, 40, 16])].every((x) => Math.abs(x - blue[0]) < 4)).toBe(true)
  expect(hue([0, 0, 0], blue)).toEqual([0, 0, 0])
  expect(hue([255, 255, 255], blue)).toEqual([255, 255, 255])
  expect(toHsl(...hue([255, 200, 160], blue))[2]).toBeGreaterThan(toHsl(...hue([120, 40, 16], blue))[2])
})
it('brings pictures and sounds along from the library, and only when asked', () => {
  const pack = { ...emptyPack('test', 'Test'), clips: { ember: clip }, audio: { 'ex-se_a': { name: 'A', src: 'a.song', kind: 'sound' as const }, 'ex-se_b': { name: 'B', src: 'b.song', kind: 'sound' as const }, other: { name: 'C', src: 'c.song', kind: 'sound' as const } } }
  const all = new Map([...files, ['a.song', new Uint8Array(1)], ['b.song', new Uint8Array(1)], ['c.song', new Uint8Array(1)]])
  const r = addFromPack(tinyProject(), pack, all, { clips: ['ember'] })
  expect(Object.keys(r.project.audio).filter((k) => /^(ex-|other)/.test(k))).toEqual(['ex-se_a', 'ex-se_b'])
  expect(r.files.map(([k]) => k.split('/').pop()).sort()).toEqual(['a.song', 'b.song', 'ember.clip', 'spark.png'])
  expect(r.project.clips!.ember.file).toMatch(/^packs\//)
  expect(everything(pack).clips).toEqual(['ember'])
})
