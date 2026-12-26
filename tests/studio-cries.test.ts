import { describe, expect, it } from 'vitest'
import { cryColumn, cryOrder, findCries, readRecording, sourceCries } from '../src/import/cries'
import { toWav } from '../src/engine/song'

/** A made-up ROM: 400 cries, listed forwards and backwards, and one squeezed recording. */
function fake() {
  const b = new Uint8Array(0x10000), v = new DataView(b.buffer), N = 400, SAMPLE = 0x100, ORDER = 0x8000
  v.setUint32(SAMPLE + 4, 10512 * 1024, true); v.setUint32(SAMPLE + 12, 100, true)
  b[SAMPLE + 16] = 10; b[SAMPLE + 17] = 0x02; b[SAMPLE + 18] = 0x1f // 10, then +4, +1, -1
  for (const [at, type] of [[0x1000, 0x20], [0x3000, 0x30]]) for (let i = 0; i < N; i++) { const o = at + i * 12; b.set([type, 60, 0, 0], o); v.setUint32(o + 4, 0x08000000 + SAMPLE, true); b.set([255, 0, 255, 0], o + 8) }
  for (let i = 0; i < 135; i++) v.setUint16(ORDER + i * 2, 251 + ((i * 7) % 135), true)
  v.setUint32(0x9000, 0x08000000 + ORDER, true)
  return { b, N }
}
describe('cries in a ROM', () => {
  const { b, N } = fake()
  it('are listed twice, and both lists must agree', () => {
    expect(findCries(b)).toHaveLength(N)
    const one = b.slice(); one[0x3000 + 5] = 9
    expect(findCries(one)).toBeNull()
  })
  it('are unsqueezed', () => {
    const r = readRecording(b, 0x100, true)!
    expect(r.rate).toBe(10512)
    expect([...r.d.subarray(0, 4)]).toEqual([10, 14, 15, 14])
  })
  it('know which Pokémon they belong to', () => {
    const at = cryOrder(b, 412, N)!
    expect([at(1), at(251), at(277), at(278)]).toEqual([0, 250, 251, 258])
    const lone = b.slice(); lone[0x9003] = 0
    expect(cryOrder(lone, 412, N)).toBeNull()
  })
  it('are found in each Pokémon’s own details, even at odd addresses', () => {
    const d = new Uint8Array(40 * 200), v = new DataView(d.buffer)
    for (let i = 1; i < 200; i++) v.setUint16(i * 40 + 7, Math.min(150, i), true)
    expect(cryColumn(d, 0, 40, 200, 150)!(12)).toBe(11)
    expect(cryColumn(d, 0, 40, 200, 151)).toBeNull()
  })
})
it('cries in source are shared by forms that sound alike', async () => {
  const files = new Map<string, Uint8Array>(), wav = toWav(Int8Array.from([1, 2, 3]), 8000)
  const cry = await sourceCries({ files, note: () => {}, read: async () => '\t.align 2\nCry_MrTest::\n.if TESTING == FALSE\n\t.incbin "s/mr_test.bin"\n.endif\n', bytes: async (p) => (p === 's/mr_test.wav' ? wav : null) })
  expect(await cry('CRY_MR_TEST')).toBe('expansion/cries/mrtest.wav')
  expect(await cry('CRY_MR_TEST')).toBe('expansion/cries/mrtest.wav')
  expect(await cry('CRY_NONE')).toBe('')
  expect(files.size).toBe(1)
})
