import { afterEach, describe, expect, it } from 'vitest'
import { frameOf } from '../src/engine/images'
import { VIEWS } from '../src/engine/project'
import * as ui from '../src/engine/ui'

describe('pictures with several frames', () => {
  it('are told from single ones by their shape', () => {
    expect(frameOf({ width: 64, height: 64 })).toMatchObject({ w: 64, h: 64, n: 1 })
    expect(frameOf({ width: 64, height: 128 })).toMatchObject({ w: 64, h: 64, n: 2, across: false })
    expect(frameOf({ width: 80, height: 960 })).toMatchObject({ w: 80, h: 80, n: 12, across: false })
    expect(frameOf({ width: 960, height: 96 })).toMatchObject({ w: 96, h: 96, n: 10, across: true })
    // Wide or tall art that isn't made of squares, and two side by side, stay whole.
    for (const [width, height] of [[128, 64], [70, 100], [100, 32]]) expect(frameOf({ width, height })).toMatchObject({ w: width, h: height, n: 1 })
  })
})

describe('styles', () => {
  afterEach(() => ui.dress())
  const drawn = () => { const l: string[] = []; const c = { globalAlpha: 1, set fillStyle(v: string) { l.push(v) }, fillRect: (...a: number[]) => { l.push(a.join()) }, save() {}, restore() {} }; ui.panel(c as never, 0, 0, 60, 40); return l }
  it('give boxes their own shape and colours', () => {
    const all = ([undefined, 'gen4', 'gen5'] as const).map((style) => { ui.dress({ style }); return [drawn().join(' '), ui.INK, ui.BLUE] })
    expect(new Set(all.map((x) => x[0])).size).toBe(3)
    expect(all.map((x) => x[1])).toEqual([ui.DRESS.gen3.ink, ui.DRESS.gen4.ink, ui.DRESS.gen5.ink])
    // Headings stay readable on dark boxes.
    expect(all[2][2]).not.toBe(all[0][2])
  })
  it('keep the colours someone chose', () => { ui.dress({ style: 'gen5', paper: '#ffeedd', ink: '#112233' }); expect(ui.INK).toBe('#112233'); expect(drawn()).toContain('#ffeedd') })
  it('come with the DS screen', () => { expect(VIEWS.ds).toEqual({ w: 256, h: 192 }) })
})
