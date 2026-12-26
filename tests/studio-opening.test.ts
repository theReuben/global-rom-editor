import { expect, it } from 'vitest'
import { exampleOpening, MOTIONS, openingLength, pose, poseAt, shotAt } from '../src/engine/opening'
import { checkProject, type OpeningLayer } from '../src/engine/project'
import { OP, tempoOf, type Song } from '../src/engine/song'
import { tinyProject } from './studio-fixture'

const layer = (x: Partial<OpeningLayer> = {}): OpeningLayer => ({ id: 'a', image: 'x.png', from: pose(0, 50), to: pose(100, 50, 200, 0), ...x })
it('moves pictures from start to end, after waiting', () => {
  expect(poseAt(layer(), 1, 4)).toEqual({ x: 25, y: 50, size: 125, show: 75 })
  expect([0, 1, 1.5, 2, 4].map((t) => poseAt(layer({ wait: 1, takes: 1 }), t, 4).x)).toEqual([0, 0, 50, 100, 100])
  expect(poseAt(layer({ smooth: true }), 1, 4).x).toBeLessThan(25)
})
it('finds the shot for any moment, and ends', () => {
  const o = exampleOpening(tinyProject()), all = openingLength(o)
  expect(shotAt(o, 0)).toMatchObject({ index: 0, at: 0 })
  expect(shotAt(o, o.shots[0].seconds)).toMatchObject({ index: 1, at: 0 })
  expect(shotAt(o, all)).toBeNull()
})
it('ready-made movements keep a picture where it was put', () => {
  for (const m of MOTIONS.filter((x) => x.id !== 'scroll')) { const l = layer({ to: pose(30, 40, 120) }); expect([m.id, m.set(l).to.x, m.set(l).to.y, m.set(l).to.size]).toEqual([m.id, 30, 40, 120]) }
})
it('the example has nothing missing, and a lost picture is pointed out', () => {
  const p = tinyProject(); p.opening = exampleOpening(p)
  const said = () => checkProject(p).filter((x) => /opening/.test(x.text)).map((x) => x.text)
  expect(said()).toEqual([])
  p.opening.shots[0].layers.push(layer({ image: 'gone' }))
  expect(said()).toEqual(['Shot 1 of the opening is missing a picture.'])
})
it("reads a song's tempo from its first change", () => {
  const song = (...e: number[][]): Song => ({ format: 1, reverb: 0, priority: 0, samples: [], voices: {}, tracks: e.map((x) => ({ e: x, end: 96 })) })
  expect(tempoOf(song([0, OP.vol, 90, 0, OP.tempo, 120, 48, OP.tempo, 60]))).toBeCloseTo(119.5, 5)
  expect(tempoOf(song([0, OP.vol, 90]))).toBeCloseTo(149.3, 5)
})
