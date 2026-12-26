import { describe, expect, it } from 'vitest'
import { lightAt } from '../src/engine/sky'
import { emptyMap } from '../src/engine/project'
import { romMoves, sourceMoves, Thumb } from '../src/import/tile-anims'
import { TileSheets, type Half } from '../src/import/tiles'
import { BattleSession } from '../src/engine/battle/session'
import { starterProject } from '../src/starter'
import { GameDex } from '../src/engine/battle/dex'
import { createMon } from '../src/engine/battle/mon'

describe('daylight', () => {
  it('is plain at noon, dark at night, and never jumps', () => {
    expect(lightAt(12)).toEqual([255, 255, 255])
    expect(lightAt(0)).toEqual(lightAt(24))
    expect(lightAt(2)[0]).toBeLessThan(150)
    for (let h = 0; h < 24; h += 0.1) for (const c of [0, 1, 2]) expect(Math.abs(lightAt(h)[c] - lightAt(h + 0.1)[c])).toBeLessThan(12)
  })
})

describe('moving tiles', () => {
  const code = `
const u16 gA_Frame0[] = INCGFX_U16("a/0.png", ".4bpp");
const u16 gA_Frame1[] = INCGFX_U16("a/1.png", ".4bpp");
const u16 *const gA[] = {
    gA_Frame0,
    gA_Frame1
};
u16 *const gA_VDests[] = {
    (u16 *)(BG_VRAM + TILE_OFFSET_4BPP(NUM_TILES_IN_PRIMARY + 4)),
    (u16 *)(BG_VRAM + TILE_OFFSET_4BPP(NUM_TILES_IN_PRIMARY + 5)),
};
void InitTilesetAnim_A(void)
{
    sSecondaryTilesetAnimCallback = TilesetAnim_A;
}
static void TilesetAnim_A(u16 timer)
{
    if (timer % 8 == 0)
        QueueAnimTiles_A(timer / 8, 0);
    if (timer % 8 == 1)
        QueueAnimTiles_A(timer / 8, 1);
}
static void QueueAnimTiles_A(u16 timer_div, u8 timer_mod)
{
    timer_div -= timer_mod;
    AppendTilesetAnimToBuffer(gA[timer_div], gA_VDests[timer_mod], 1 * TILE_SIZE_4BPP);
}
`
  it('are read from source, each place a step behind the last', async () => {
    const find = await sourceMoves(code, async (p) => new Uint8Array(64).fill(p === 'a/0.png' ? 1 : 2))
    const moves = await find('InitTilesetAnim_A', 512)
    expect(moves.map((m) => [m.at, m.ticks, m.frames.map((f) => f[0])])).toEqual([[4, 8, [1, 2]], [5, 8, [2, 1]]])
  })

  /** Hand-assembled: remember the callback; every 8 ticks, note a copy of one of two pictures. */
  const rom = new Uint8Array(0x400)
  const put = (at: number, ...ops: number[]) => ops.forEach((v, i) => { rom[at + i * 2] = v; rom[at + i * 2 + 1] = v >> 8 })
  const word = (at: number, v: number) => put(at, v & 0xffff, v >>> 16)
  put(0, 0x4801, 0x4902, 0x6008, 0x4770) // ldr r0,[pc,4]; ldr r1,[pc,8]; str r0,[r1]; bx lr
  word(8, 0x08000021); word(12, 0x03000000)
  put(0x20, 0x0743, 0xd10b, 0x08c0, 0x2101, 0x4008, 0x0140, 0x4a04, 0x1880, 0x4a04, 0x6010, 0x4b04, 0x6053, 0x2020, 0x8110, 0x4770)
  // lsl r3,r0,29; bne end; lsr r0,3; mov r1,1; and r0,r1; lsl r0,5; ldr r2; add r0,r2; ldr r2; str r0,[r2]; ldr r3; str r3,[r2,4]; mov r0,32; strh r0,[r2,8]; bx lr
  word(0x40, 0x08000200); word(0x44, 0x03000100); word(0x48, 0x06000000 + 516 * 32)
  put(0x200, 0x1111); put(0x220, 0x2222)

  it('are read from a ROM by running its own routine', () => {
    const moves = romMoves(rom, 0x08000001, 512, (at) => rom.slice(at, at + 1))
    expect(moves.map((m) => [m.at, m.ticks, m.frames.map((f) => f[0])])).toEqual([[4, 8, [0x11, 0x22]]])
  })
  it('gives up quietly on anything else', () => {
    expect(romMoves(rom, 0x08000301, 512, () => new Uint8Array())).toEqual([])
    expect(() => new Thumb(rom).call(0x09000000)).toThrow()
  })

  it('become extra pictures the editor doesn’t list', () => {
    const half = (moves?: Half['moves']): Half => ({ tiles: new Uint8Array(64 * 4).fill(1), meta: Uint16Array.from([1, 1, 1, 1, 0, 0, 0, 0]), attr: Uint32Array.from([0]), pals: Array.from({ length: 13 }, () => Array.from({ length: 16 }, () => [9, 9, 9])), moves })
    const sheets = new TileSheets(new Map()), px = (v: number) => new Uint8Array(64).fill(v)
    sheets.pair(half([{ at: 1, ticks: 16, frames: [px(1), px(2), px(3)] }]), half(), ['a', 'b'], ['A', 'B'], false)
    const t = sheets.finish(new Map(), (id) => id).a
    const [i, m] = Object.entries(t.moving!)[0]
    expect(m.ms).toBe(267)
    expect(m.frames[0]).toBe(Number(i))
    expect(m.frames.slice(1).every((f) => f >= t.count)).toBe(true)
    expect(new Set(m.frames).size).toBe(3)
  })
})

describe('weather in battle', () => {
  it('lasts, unless clear', async () => {
    const p = starterProject('T')
    const gd = new GameDex(p)
    const [a, b] = Object.keys(p.species)
    const mk = (id: string) => createMon(p, id, 20, gd.ppOf, { random: () => 0.5 })
    for (const [weather, shown] of [['raindance', 'rain'], [undefined, null]] as const) {
      const s = new BattleSession(p, gd, { party: [mk(a)], foes: [mk(b)], weather, random: () => 0.5 } as never)
      s.start()
      expect(s.weather).toBe(shown)
    }
    expect(emptyMap('a', 'A', 4, 4, 't').weather).toBeUndefined()
  })
})
