/**
 * Records the community source's move animations. What each spark and flame
 * does is written as C there, so the importer runs that C (see c-machine) the
 * way the game would, one frame at a time, and writes down what's on screen.
 */
import { Cpp } from './cpp'
import { Machine } from './c-machine'
import { assemble } from './gas'
import { packTape, squeeze, TARGET, USER, type Column, type Part, type Track } from '../engine/battle/clips'
import type { Clip, Project } from '../engine/project'
import type { PackFiles } from './pack'
import { paletteOf, pixelsOf, readPal, writePng } from './png'

/** One thing on screen, from when it appears to when it goes. Columns are per frame. */
export interface Seen { pic: string; from: number; z: number; cols: number[][] }
export interface Take { frames: number; parts: Seen[]; user: number[][]; target: number[][]; back: number[][]; pics: string[]; sounds: [number, string][]; layers: Seen[] }

const SCRIPTS = 'data/battle_anim_scripts.s', MACROS = 'asm/macros/battle_anim_script.inc'
const CODE = ['trig', 'task', 'sprite', 'palette', 'util', 'graphics', 'data']
export const animFiles = (p: string) => p === SCRIPTS || p === MACROS || /^include\/.*\.h$/.test(p) || /^src\/data\/(battle_anim|moves_info)\.h$/.test(p) || /^src\/(battle_anim\w*|trig|task|sprite|palette|util|graphics|data)\.c$/.test(p) || /^graphics\/(battle_anims|battle_environment)\//.test(p)

/** Twenty-five seconds; anything still going by then is stuck. */
const LONGEST = 1500
const NOBODY = -1000
const DIMS = [[[8, 8], [16, 16], [32, 32], [64, 64]], [[16, 8], [32, 8], [32, 16], [64, 32]], [[8, 16], [8, 32], [16, 32], [32, 64]]]
/** Sixteen different colours, to see how a palette is being changed. */
const PROBE = Array.from({ length: 16 }, (_, i) => ((i * 7) % 32) | (((i * 11) % 32) << 5) | (((i * 19 + 4) % 32) << 10))

/** How far, and towards what colour, one palette has moved from another: [amount 0–16, colour]. */
export function drift(was: ArrayLike<number>, now: ArrayLike<number>): [number, number] {
  let same = true
  const n = was.length, a = [0, 0, 0], b = [0, 0, 0]
  for (let i = 0; i < n; i++) { if (was[i] !== now[i]) same = false; for (let c = 0; c < 3; c++) { a[c] += (was[i] >> (c * 5)) & 31; b[c] += (now[i] >> (c * 5)) & 31 } }
  if (same || !n) return [0, 0]
  let cov = 0, vary = 0
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const x = ((was[i] >> (c * 5)) & 31) - a[c] / n, y = ((now[i] >> (c * 5)) & 31) - b[c] / n; cov += x * y; vary += x * x }
  const k = Math.min(1, Math.max(0, 1 - (vary ? cov / vary : 0))), to = Math.round(k * 16)
  if (!to) return [0, 0]
  const col = [0, 1, 2].map((c) => Math.min(31, Math.max(0, Math.round((b[c] / n - (a[c] / n) * (1 - k)) / k))))
  return [to, col[0] | (col[1] << 5) | (col[2] << 10)]
}

export interface Studio { labels: Map<string, number>; record(move: string, script: string, self: boolean, turn?: number, foe?: boolean): Take; machine: Machine }

/** Reads the source once; after that each move takes milliseconds. */
export function openStudio(read: (p: string) => string | null, file: (p: string, ext: string) => Uint8Array | null, sources: string[]): Studio {
  const cpp = new Cpp(), m = new Machine(), seen = new Set<string>()
  cpp.define('TRUE', '1'); cpp.define('FALSE', '0'); cpp.define('__GNUC__', '13')
  cpp.include = (n) => { const h = `include/${n}`; if (seen.has(h)) return null; const a = read(h); if (a !== null) { seen.add(h); return a } return read(`src/${n}`) }
  m.file = file
  // Checks the real build makes for its authors; here they're only a way round.
  cpp.run('#include "assertf.h"\n#undef assertf\n#undef fatal_assertf\n#define assertf(c, ...) if (!(c))\n#define fatal_assertf(c, ...) if (!(c))\n')
  m.add(cpp.run('#include "global.h"\n#include "constants/songs.h"\n#include "constants/battle_anim.h"\n'))
  cpp.run('#undef CpuSet\n#undef CpuFastSet\n')
  // These stand for a file's contents, which only the real build has.
  for (const k of [...cpp.macros.keys()]) if (/^INC(GFX|BIN)/.test(k)) cpp.macros.delete(k)
  for (const s of [...CODE.map((c) => `src/${c}.c`), ...sources]) {
    const text = read(s)
    if (text === null) continue
    // What a .c file defines is its own business.
    const before = new Map(cpp.macros)
    const names = new Set<string>()
    cpp.defined = (n) => names.add(n)
    m.add(cpp.run(text))
    cpp.defined = undefined
    for (const n of names) if (before.has(n) && !/_H$|^GUARD/.test(n)) cpp.macros.set(n, before.get(n)!)
  }
  const labels = assemble(m, cpp, read(MACROS) ?? '', read(SCRIPTS) ?? '')

  const S = m.struct('Sprite'), size = S.n, sprites = m.symbol('gSprites'), f = (p: string) => m.field('Sprite', p)
  const F = { use: f('inUse'), hide: f('invisible'), x: f('x'), y: f('y'), x2: f('x2'), y2: f('y2'), cx: f('centerToCornerVecX'), cy: f('centerToCornerVecY'), tpl: f('template'), sub: f('subpriority'), shape: f('oam.shape'), sz: f('oam.size'), aff: f('oam.affineMode'), mode: f('oam.objMode'), tile: f('oam.tileNum'), pal: f('oam.paletteNum'), prio: f('oam.priority'), mat: f('oam.matrixNum'), start: f('sheetTileStart'), sheet: f('usingSheet'), off: f('coordOffsetEnabled') }
  const tTile = m.field('SpriteTemplate', 'tileTag')
  const mats = m.symbol('gOamMatrices') >>> 1, plain = m.symbol('gPlttBufferUnfaded') >>> 1, faded = m.symbol('gPlttBufferFaded') >>> 1
  const u8 = (n: string) => { const a = m.symbol(n); return { get: () => m.U8[a], set: (v: number) => { m.U8[a] = v } } }
  const word = (n: string) => m.symbol(n)
  const active = u8('gAnimScriptActive'), cb = word('gAnimScriptCallback'), ids = word('gBattlerSpriteIds')
  const heap = m.room(1 << 20, 16, true), regs = new Map<number, number>()
  const num = (n: string) => { const v = cpp.macros.has(n) ? m.value(cpp.expand([n])) : m.number(n); return v ?? 0 }
  const R = Object.fromEntries(['BLDCNT', 'BLDALPHA', 'BLDY'].map((r) => [r, num(`REG_OFFSET_${r}`)]))
  const songs = new Map<number, string>()
  for (const [k] of cpp.macros) if (/^(SE|MUS)_/.test(k)) { const v = num(k); if (!songs.has(v)) songs.set(v, k) }

  let bgGfx = ['', '', '', ''], bgMap = ['', '', '', ''], lastGfx = '', sheets = new Map<number, string>()
  const scenes = word('gBattleAnimBackgroundTable'), scroll = ['', '1', '2', '3'].map((b) => (b ? [word(`gBattle_BG${b}_X`) >>> 1, word(`gBattle_BG${b}_Y`) >>> 1] : [0, 0]))
  let used = heap, rand = 1, frame = 0, take: Take, onBg = [0, 0], script = 0, rolls = false
  const palFrom = new Map<number, Uint16Array>()
  const alloc = (n: number) => { const at = used; used += (n + 15) & ~15; if (used > heap + (1 << 20)) used = heap; m.U8.fill(0, at, at + n); return at }
  const copy = (src: number, dst: number, n: number) => { if (src > 0 && dst > 0 && src + n < m.U8.length && dst + n < m.U8.length) m.U8.copyWithin(dst, src, src + n) }
  const set = (src: number, dst: number, ctl: number, fast: boolean) => {
    const wide = fast || (ctl & (1 << 26)) !== 0, n = (ctl & 0x1fffff) * (wide ? 4 : 2)
    if (!(ctl & (1 << 24))) { copy(src, dst, n); return }
    if (dst + n >= m.U8.length) return
    if (wide) { const v = m.U32[src >>> 2]; m.U32.fill(v, dst >>> 2, (dst + n) >>> 2) } else m.U16.fill(m.U16[src >>> 1], dst >>> 1, (dst + n) >>> 1)
  }
  const sound = (n: number) => { const s = songs.get(n & 0xffff); if (s) take.sounds.push([frame, s]) }
  const cry = () => { take.sounds.push([frame, 'cry']) }
  Object.assign(m.natives, {
    Alloc_: (_, [n]) => alloc(n), AllocZeroed_: (_, [n]) => alloc(n), Alloc: (_, [n]) => alloc(n), AllocZeroed: (_, [n]) => alloc(n), Free: () => 0,
    CpuSet: (_, [a, b, c]) => set(a, b, c, false), CpuFastSet: (_, [a, b, c]) => set(a, b, c, true),
    memcpy: (_, [d, s, n]) => { copy(s, d, n); return d }, memmove: (_, [d, s, n]) => { copy(s, d, n); return d }, Random2_32: () => { rand = (Math.imul(rand, 1103515245) + 24691) >>> 0; return rand },
    memset: (_, [d, v, n]) => { if (d + n < m.U8.length) m.U8.fill(v, d, d + n); return d },
    Random: () => { rand = (Math.imul(rand, 1103515245) + 24691) >>> 0; return rand >>> 16 },
    Random32: () => { rand = (Math.imul(rand, 1103515245) + 24691) >>> 0; return rand },
    Sqrt: (_, [v]) => Math.floor(Math.sqrt(v >>> 0)), ArcTan2: (_, [x, y]) => Math.round((Math.atan2((y << 16) >> 16, (x << 16) >> 16) / (2 * Math.PI)) * 65536) & 0xffff,
    SetGpuReg: (_, [r, v]) => { regs.set(r, v & 0xffff) }, GetGpuReg: (_, [r]) => regs.get(r) ?? 0, SetGpuRegBits: (_, [r, v]) => { regs.set(r, (regs.get(r) ?? 0) | v) }, ClearGpuRegBits: (_, [r, v]) => { regs.set(r, (regs.get(r) ?? 0) & ~v) },
    GetMoveAnimationScript: () => script, GetBattlerMoveTargetType: () => 0, IsDoubleBattle: () => 0, IsContest: () => 0,
    GetBattlerPosition: (_, [b]) => b, GetBattlerAtPosition: (_, [b]) => b, GetPartnerBattler: (_, [b]) => b ^ 2, IsOnPlayerSide: (_, [b]) => ((b & 1) === 0 ? 1 : 0), GetBattlerSide: (_, [b]) => b & 1, IsBattlerAlly: (_, [a, b]) => ((a & 1) === (b & 1) ? 1 : 0),
    IsBattlerAlive: (_, [b]) => (b < 2 ? 1 : 0), IsBattlerSpritePresent: (_, [b]) => (b < 2 ? 1 : 0), IsBattlerSpriteVisible: (_, [b]) => (b < 2 ? 1 : 0),
    LoadCompressedSpriteSheetUsingHeap: (x, [a]) => { x.call('LoadSpriteSheet', a) }, LoadCompressedSpriteSheet: (x, [a]) => x.call('LoadSpriteSheet', a),
    abs: (_, [v]) => Math.abs(v | 0), SanitizeSpeciesId: (_, [n]) => n, GetBattlerCoordsIndex: () => 0, UpdateOamPriorityInAllHealthboxes: () => 0, m4aMPlayVolumeControl: () => 0, SE12PanpotControl: () => 0, GetIllusionMonPtr: () => 0, GetMonData2: () => 0, GetBattlerMon: () => 0, IsPersonalityFemale: () => 0, MathUtil_Mul16: (_, [x, y]) => (((x << 16) >> 16) * ((y << 16) >> 16)) >> 8, MathUtil_Inv16: (_, [y]) => { const d = (y << 16) >> 16; return d ? Math.trunc(65536 / d) : 0 },
    ObjAffineSet: (x, [src, dst, n, gap]) => {
      for (let i = 0; i < n; i++) {
        const a = (src + i * 8) >>> 1, sx = x.S16[a], sy = x.S16[a + 1], r = ((x.U16[a + 2] >> 8) / 128) * Math.PI, c = Math.cos(r), s = Math.sin(r)
        ;[sx * c, -sx * s, sy * s, sy * c].forEach((v, k) => { x.S16[(dst + i * gap * 4 + k * gap) >>> 1] = Math.round(v) })
      }
    },
    IsSEPlaying: () => 0, IsCryPlaying: () => 0, IsCryPlayingOrClearCrySongs: () => 0, FuncIsActiveTask: () => 0,
    PlaySE: (_, [n]) => sound(n), PlaySE12WithPanning: (_, [n]) => sound(n), PlaySE1WithPanning: (_, [n]) => sound(n), PlaySE2WithPanning: (_, [n]) => sound(n), m4aSongNumStart: (_, [n]) => sound(n),
    PlayCry_ByMode: cry, PlayCry_Normal: cry, PlayCry_NormalNoDucking: cry, PlayCry_DoublesNoRepeat: cry, PlayCry_Script: cry,
    // These put a copy of the Pokémon on a background; where it is doesn't change.
    MoveBattlerSpriteToBG: (_, [b]) => { onBg[b & 1] = 1 }, Task_InitUpdateMonBg: (x, [t]) => { x.call('DestroyAnimVisualTask', t) },
    ClearBattleAnimBg: (_, [b]) => { bgGfx[b] = bgMap[b] = '' },
    DecompressDataWithHeaderWram: (_, [src]) => { lastGfx = m.included.get(src) ?? '' },
    LoadBgTiles: (_, [b]) => { bgGfx[b & 3] = lastGfx },
    CopyToBgTilemapBuffer: (_, [b, src]) => { bgMap[b & 3] = m.included.get(src) ?? '' },
    FillBgTilemapBufferRect: () => 0, CopyBgTilemapBufferToVram: () => 0, m4aMPlayStop: () => 0,
    LoadMoveBg: (x, [id]) => { const at = scenes + id * 12, [img, pal, map] = [0, 1, 2].map((k) => x.U32[(at >>> 2) + k]); bgGfx[3] = x.included.get(img) ?? ''; bgMap[3] = x.included.get(map) ?? ''; x.call('LoadPalette', pal, 32, 32) },
    DrawMainBattleBackground: (x) => { bgGfx[3] = bgMap[3] = ''; for (let c = 0; c < 48; c++) x.U16[plain + 32 + c] = x.U16[faded + 32 + c] = PROBE[c & 15]; for (const k of [2, 3, 4]) palFrom.delete(k) },
    LoadSpriteSheet: (x, [a]) => { sheets.set(x.U16[(a + 6) >>> 1], x.included.get(x.U32[a >>> 2]) ?? ''); return x.real('LoadSpriteSheet', [a]) },
    ResetBattleAnimBg: (_, [two]) => { onBg[two ? 0 : 1] = 0 },
    // The quick way copies with a console instruction; both end up the same.
    LoadPaletteFast: (x, a) => { x.call('LoadPalette', ...a) },
    // One effect fades a layer in line by line, for a wave that rolls in.
    ScanlineEffect_SetParams: (x, [a]) => { rolls = x.U32[a >>> 2] === 0x4000052 },
    LoadPalette: (x, [src, o, n]) => { x.real('LoadPalette', [src, o, n]); for (let i = o >> 4; i < (o + (n >> 1) + 15) >> 4; i++) palFrom.set(i, x.U16.slice(plain + i * 16, plain + i * 16 + 16)) },
  } satisfies Machine['natives'])

  const lines = m.symbol('gScanlineEffectRegBuffers')
  const mon = m.room(m.struct('SpriteTemplate').n + 16, 4)
  const T = (p: string) => m.field('SpriteTemplate', p)
  const row = (): number[][] => Array.from({ length: 9 }, () => [])

  const begin = (attacker: number, target: number) => {
    m.reset(); m.budget = Infinity
    used = heap; rand = 12345; frame = 0; onBg = [0, 0]; rolls = false; regs.clear(); palFrom.clear(); sheets = new Map(); bgGfx = ['', '', '', '']; bgMap = ['', '', '', '']; lastGfx = ''
    m.call('ResetSpriteData'); m.call('FreeAllSpritePalettes'); m.call('ResetTasks'); m.call('ResetPaletteFade')
    u8('gReservedSpritePaletteCount').set(4)
    const main = word('gMain'); m.field('Main', 'inBattle').set(main, 1)
    const data = alloc(m.struct('BattleSpriteData').n)
    m.U32[m.symbol('gBattleSpritesDataPtr') >>> 2] = data
    for (let i = 0; i < 4; i++) m.U32[(data >>> 2) + i] = alloc(4096)
    for (const n of ['gMonSpritesGfxPtr', 'gBattleStruct', 'gBattleAnimBgTileBuffer', 'gBattleAnimBgTilemapBuffer', 'gBattleResources', 'gContestResources']) if (m.has(n) || m.knownType(n)) m.U32[m.symbol(n) >>> 2] = alloc(0x4000)
    for (const o of [0, 256]) for (let p = 0; p < 16; p++) for (let c = 0; c < 16; c++) { m.U16[plain + o + p * 16 + c] = PROBE[c]; m.U16[faded + o + p * 16 + c] = PROBE[c] }
    T('tileTag').set(mon, 0xffff); T('paletteTag').set(mon, 0xffff); T('oam').set(mon, m.symbol('gOamData_AffineNormal_ObjNormal_64x64'))
    const img = alloc(8); m.U16[(img + 4) >>> 1] = 0x800; T('images').set(mon, img)
    for (let b = 0; b < 2; b++) {
      const id = m.call('CreateSprite', mon, m.call('GetBattlerSpriteCoord', b, num('BATTLER_COORD_X_2')), m.call('GetBattlerSpriteDefault_Y', b), m.call('GetBattlerSpriteSubpriority', b))
      m.U8[ids + b] = id; F.pal.set(sprites + id * size, b)
    }
    m.call('ClearBattleAnimationVars')
    const put = (n: string, v: number) => { const a = m.symbol(n), t = m.sizeOfVar(n); if (t === 1) m.U8[a] = v; else if (t === 2) m.U16[a >>> 1] = v; else m.U32[a >>> 2] = v }
    put('gBattlersCount', 2)
    for (const n of ['gBattleAnimAttacker', 'gBattlerAttacker']) put(n, attacker)
    for (const n of ['gBattleAnimTarget', 'gBattlerTarget']) put(n, target)
    m.call('AnimateSprites')
  }

  const look = () => {
    const bld = regs.get(R.BLDCNT) ?? 0, al = regs.get(R.BLDALPHA) ?? 0, eva = Math.min(16, al & 31), evb = Math.min(16, (al >> 8) & 31), blend = ((bld >> 6) & 3) === 1
    const live = open
    let cut = -1
    for (let i = 0; i < 64; i++) {
      const at = sprites + i * size
      if (!F.use.get(at)) { live[i] = null; continue }
      const w = DIMS[F.shape.get(at)]?.[F.sz.get(at)]
      if (!w) continue
      const aff = F.aff.get(at), wide = aff === 3 ? 2 : 1, n = F.mat.get(at)
      const mt = aff ? [0, 1, 2, 3].map((k) => m.S16[mats + n * 4 + k]) : [n & 8 ? -256 : 256, 0, 0, n & 16 ? -256 : 256]
      const x = F.x.get(at) + F.x2.get(at) + F.cx.get(at) + (w[0] * wide) / 2, y = F.y.get(at) + F.y2.get(at) + F.cy.get(at) + (w[1] * wide) / 2
      const pal = F.pal.get(at), o = 256 + pal * 16
      const who = i === m.U8[ids] ? 0 : i === m.U8[ids + 1] ? 1 : -1
      const base = who >= 0 ? PROBE : (palFrom.get(16 + pal) ?? PROBE), [k, col] = drift(base.slice(1), m.U16.subarray(faded + o + 1, faded + o + 16))
      const mix = blend && (F.mode.get(at) === 1 || (who < 0 ? bld & 16 : onBg[who] && bld & 6))
      const vals = [x, y, ...mt, mix ? eva | (evb << 5) : 16, k, col]
      if (who >= 0) { const c = who ? foeCols : userCols, hid = F.hide.get(at) && !onBg[who]; if (hid) vals[6] = 0; vals.forEach((v, j) => c[j].push(v)); continue }
      if (F.mode.get(at) === 2) { cut = Math.abs(x - 72) < Math.abs(x - 176) ? 0 : 1; live[i] = null; continue }
      if (F.hide.get(at)) { live[i] = null; continue }
      const tpl = F.tpl.get(at), tag = tTile.get(tpl), path = sheets.get(tag)
      // A copy of one of the Pokémon, drawn with whatever picture it has.
      const twin = tag > 55000 ? [0, 1].find((b) => F.tile.get(sprites + m.U8[ids + b] * size) === F.tile.get(at)) ?? (tag === 0xffff ? -1 : 1) : -1
      if (twin < 0 && !path) { live[i] = null; continue }
      const cell = twin < 0 ? F.tile.get(at) - F.start.get(at) : 0, pic = twin >= 0 ? `@${twin}` : `${path}|${w[0]}x${w[1]}|${[...base].join(',')}`
      let s = live[i]
      if (!s || s.pic !== pic) {
        const mine = [0, 1].map((b) => F.sub.get(sprites + m.U8[ids + b] * size)), sub = F.sub.get(at), pr = F.prio.get(at)
        s = live[i] = { pic, from: frame, z: pr > 2 ? 3 : (pr < 2 || sub < mine[0] || onBg[0] ? 0 : 1) | (pr < 2 || sub < mine[1] || onBg[1] ? 0 : 2), cols: Array.from({ length: 10 }, () => []) }
        take.parts.push(s)
      }
      vals.push(cell); vals.forEach((v, j) => s!.cols[j].push(v))
    }
    // The layers behind and in front: the place itself, then two more.
    const dark = ((bld >> 6) & 3) === 3 && bld & 8 ? regs.get(R.BLDY) ?? 0 : 0
    for (const b of [1, 2, 3]) {
      const key = bgGfx[b] && bgMap[b] ? `${bgGfx[b]}|${bgMap[b]}|${b === 3 ? '' : cut}` : ''
      const slot = b === 3 ? 2 : b === 1 ? 8 : 9, base = palFrom.get(slot) ?? PROBE, [k, col] = drift(base.slice(1), m.U16.subarray(faded + slot * 16 + 1, faded + slot * 16 + 16))
      const vals = [-m.S16[scroll[b][0]], -m.S16[scroll[b][1]], blend && bld & (1 << b) ? eva | (evb << 5) : 16, k, col, dark]
      if (b === 3) { const id = key ? key + '|' + [...base].join(',') : ''; let n = take.pics.indexOf(id); if (n < 0) n = take.pics.push(id) - 1; [n, ...vals].forEach((v, j) => (take.back[j] ??= []).push(v)); continue }
      let s = open[64 + b]
      if (!key) { open[64 + b] = null; continue }
      const pals = [8, 9, 1, 0].map((n) => (palFrom.get(n) ? [n, ...palFrom.get(n)!].join(',') : '')).filter(Boolean).join(';')
      if (!s || s.pic !== `${key}|${pals}`) { s = open[64 + b] = { pic: `${key}|${pals}`, from: frame, z: cut, cols: Array.from({ length: 7 }, () => []) }; take.layers.push(s) }
      const seven = vals.slice(0, 5)
      if (rolls && !(eva && blend)) {
        let top = 0, end = 0, best = 0
        for (let y = 0; y < 112; y++) { const v = m.U16[(lines >>> 1) + y] & 31; if (v) { if (!best) top = y; end = y + 1; best = Math.max(best, v) } }
        seven[2] = Math.min(16, best) | (Math.max(0, 16 - best) << 5); seven.push(top, end)
      } else seven.push(0, 0)
      seven.forEach((v, j) => s!.cols[j].push(v))
    }
  }
  let open: (Seen | null)[] = [], userCols = row(), foeCols = row()

  return {
    labels, machine: m,
    record(move, label, self, turn = 0, foe = false) {
      const a = foe ? 1 : 0
      begin(a, self ? a : 1 - a)
      script = labels.get(label) ?? 0
      if (!script) throw new Error(`No ${label}`)
      open = []; userCols = row(); foeCols = row()
      take = { frames: 0, parts: [], user: a ? foeCols : userCols, target: a ? userCols : foeCols, back: [], pics: [], sounds: [], layers: [] }
      m.budget = 2e7
      m.call('LaunchBattleAnimation', num('ANIM_TYPE_MOVE'), num(move))
      m.U8[m.symbol('gAnimMoveTurn')] = turn
      for (frame = 0; frame < LONGEST; frame++) {
        m.call('TransferPlttBuffer'); m.call(m.U32[cb >>> 2]); m.call('AnimateSprites'); m.call('UpdatePaletteFade'); m.call('RunTasks')
        look()
        if (!active.get()) break
      }
      take.frames = frame
      return take
    },
  }
}

const nice = (path: string) => { const s = (path.split('/').pop() ?? '').replace(/\.\w+$/, '').replace(/_/g, ' '); return s.replace(/^./, (c) => c.toUpperCase()) }
const rgb = (v: number) => [(v & 31) * 8 + ((v & 31) >> 2), ((v >> 5) & 31) * 8 + (((v >> 5) & 31) >> 2), ((v >> 10) & 31) * 8 + (((v >> 10) & 31) >> 2)]

interface Tools {
  have: Set<string>; files: PackFiles; read: (p: string) => Promise<string>; bytes: (p: string) => Promise<Uint8Array | null>
  /** The move a constant stands for here; null for ones the battle engine doesn't know. */
  move: (constant: string) => { id: string; name: string; charge: boolean } | null
  audio: Project['audio']; note: (kind: string, what: string) => void; tick: (done: number) => Promise<void>
}

/** Every move's animation, recorded from both sides, with only the pictures they use. */
export async function readClips(t: Tools): Promise<Record<string, Clip>> {
  const out: Record<string, Clip> = {}
  if (!t.have.has(SCRIPTS) || !t.have.has(MACROS)) return out
  const text = new Map<string, string>(), raw = new Map<string, Uint8Array>()
  for (const p of t.have) if (animFiles(p)) { if (/\.(png|bin|pal)$/.test(p)) { const b = await t.bytes(p); if (b) raw.set(p, b) } else text.set(p, await t.read(p)) }
  await t.tick(0.02)
  const palette = (path: string): Uint8Array | null => {
    const b = raw.get(path), c = b && (path.endsWith('.pal') ? readPal(new TextDecoder().decode(b)) : paletteOf(b))
    if (!c) return null
    const v = new Uint16Array(Math.max(16, c.length))
    c.forEach((x, i) => { v[i] = (x[0] >> 3) | ((x[1] >> 3) << 5) | ((x[2] >> 3) << 10) })
    return new Uint8Array(v.buffer)
  }
  const studio = openStudio((p) => text.get(p) ?? null, (p, ext) => (ext === '.gbapal' || (!ext && p.endsWith('.gbapal')) ? palette(p.replace(/\.gbapal$/, '.pal')) ?? palette(p.replace(/\.gbapal$/, '.png')) : null), [...text.keys()].filter((p) => /^src\/battle_anim/.test(p)).sort())
  await t.tick(0.06)

  /* What each move plays, and at whom */
  const played = new Map<string, { script: string; self: boolean }>()
  for (const [, c, body] of (text.get('src/data/moves_info.h') ?? '').matchAll(/^ {4}\[(MOVE_\w+)\]\s*=\s*\{([\s\S]*?)\n {4}\}/gm)) {
    const script = /\.battleAnimScript\s*=\s*(\w+)/.exec(body)?.[1]
    if (script && studio.labels.has(script)) played.set(c, { script, self: /\.target\s*=\s*TARGET_(USER|ALLY|USER_AND_ALLY|FIELD|ALL_BATTLERS)\b/.test(body) })
  }

  /* Pictures are written once everything has said which cells it needs */
  const sheets = new Map<string, Map<number, number>>(), backs = new Map<string, string>(), files = new Map<string, string>()
  const cellOf = (pic: string, cell: number) => { let s = sheets.get(pic); if (!s) sheets.set(pic, (s = new Map())); let n = s.get(cell); if (n === undefined) s.set(cell, (n = s.size)); return n }
  const decoded = new Map<string, ReturnType<typeof pixelsOf>>()
  const pixels = (path: string) => { if (!decoded.has(path)) {
    const b = raw.get(path) ?? raw.get(path.replace(/\.\w+$/, '.png'))
    let p = b ? pixelsOf(b) : null
    // A few are put together from numbered pictures, one after another.
    if (!p) {
      const tiles: number[] = []
      for (let i = 0; ; i++) { const q = raw.get(path.replace(/\.\w+$/, `_${i}.png`)), r = q && pixelsOf(q); if (!r) break; for (let y = 0; y < r.h; y += 8) for (let x = 0; x < r.w; x += 8) for (let k = 0; k < 64; k++) tiles.push(r.px[(y + (k >> 3)) * r.w + x + (k & 7)]) }
      if (tiles.length) p = { w: 8, h: tiles.length / 8, px: Uint8Array.from(tiles) }
    }
    decoded.set(path, p)
  } return decoded.get(path) ?? null }
  const named = (path: string) => { const stem = nice(path).toLowerCase().replace(/ /g, '-'); let n = stem; for (let i = 2; [...files.values()].includes(`expansion/anims/${n}.png`); i++) n = `${stem}-${i}`; return `expansion/anims/${n}.png` }
  /** A whole background: tiles, a map of them, and up to four palettes. */
  const back = (key: string): string => {
    const known = backs.get(key)
    if (known !== undefined) return known
    const [img, map, , cols] = key.split('|'), p = pixels(img), m = raw.get(map)
    backs.set(key, '')
    if (!p || !m || m.length < 2048) return ''
    const pals = new Map(cols.split(';').filter(Boolean).map((l) => { const n = l.split(',').map(Number); return n.length > 16 ? [n[0], n.slice(1)] as const : [-1, n] as const })), slots = [...pals.keys()]
    const colours = [[0, 0, 0], ...slots.flatMap((k) => pals.get(k)!.map(rgb))], px = new Uint8Array(256 * 256), per = p.w >> 3
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const at = ((y >> 3) * 32 + (x >> 3)) * 2, v = m[at] | (m[at + 1] << 8), n = v & 0x3ff, a = v & 0x400 ? 7 - (x & 7) : x & 7, b = v & 0x800 ? 7 - (y & 7) : y & 7
      const c = (p.px[(Math.floor(n / per) * 8 + b) * p.w + (n % per) * 8 + a] ?? 0) & 15, slot = Math.max(0, slots.indexOf(slots[0] === -1 ? -1 : v >> 12))
      px[y * 256 + x] = c ? 1 + slot * 16 + c : 0
    }
    const file = named(map); files.set(key, file); t.files.set(file, writePng(256, 256, px, colours)); backs.set(key, file)
    return file
  }

  const list = [...played.keys()].flatMap((constant) => { const m = t.move(constant); return m ? [{ constant, ...m }] : [] })
  for (let i = 0; i < list.length; i++) {
    if (i % 8 === 0) await t.tick(0.06 + (i / list.length) * 0.9)
    const mv = list[i], { script, self } = played.get(mv.constant)!
    if (out[mv.id]) continue
    try {
      const takes = [false, true].map((foe) => studio.record(mv.constant, script, self, mv.charge ? 1 : 0, foe))
      // Some have nothing to show in the original either.
      if (takes[0].frames < 2) continue
      if (takes[0].frames >= LONGEST) { t.note('Move animations that couldn’t be recorded', mv.name); continue }
      const pics: string[] = [], walls: string[] = [], sounds = new Set<string>()
      const tracks = takes.map((k, side): Track => {
        const who = (b: number) => (b === side ? USER : TARGET), sq = (c: number[][]) => c.map((x) => squeeze(x))
        const wall = (key: string) => { const f = key ? back(key) : ''; if (!f) return 0; let n = walls.indexOf(f); if (n < 0) n = walls.push(f) - 1; return n + 1 }
        const p = k.parts.map((x): Part => {
          if (x.pic[0] === '@') return [who(Number(x.pic[1])), x.from, x.z, x.cols[0].length, ...sq(x.cols)]
          let n = pics.indexOf(x.pic); if (n < 0) n = pics.push(x.pic) - 1
          return [n, x.from, x.z, x.cols[0].length, ...sq([...x.cols.slice(0, 9), x.cols[9].map((c) => cellOf(x.pic, c))])]
        })
        const l = k.layers.flatMap((x): Part[] => { const n = wall(x.pic); return n ? [[n - 1, x.from, x.z < 0 ? NOBODY : who(x.z), x.cols[0].length, ...sq(x.cols)]] : [] })
        const at = k.pics.map(wall), b = k.back.length && (at.some(Boolean) || k.back.slice(4).some((c) => c.some(Boolean))) ? sq([k.back[0].map((n) => at[n]), ...k.back.slice(1)]) : []
        const s = k.sounds.flatMap(([f, n]): [number, string][] => { const id = n === 'cry' ? 'cry' : `ex-${n.toLowerCase()}`; if (id !== 'cry' && !t.audio[id]) return []; if (id !== 'cry') sounds.add(id); return [[f, id]] })
        return { f: k.frames, p, u: sq(k.user) as Column[], t: sq(k.target) as Column[], b, l, s }
      })
      const file = `expansion/anims/${mv.id}.clip`
      t.files.set(file, packTape({ you: tracks[0], foe: tracks[1] }))
      out[mv.id] = { id: mv.id, name: mv.name, file, frames: takes[0].frames, pics: pics.map((key) => { const [path, size] = key.split('|'), [w, h] = size.split('x').map(Number); if (!files.has(key)) files.set(key, named(path)); return { file: files.get(key)!, name: nice(path), w, h } }), backs: walls, sounds: [...sounds] }
    } catch (e) { t.note('Move animations that couldn’t be recorded', mv.name); if (!(e instanceof Error)) throw e }
  }
  for (const [key, cells] of sheets) {
    const [path, size, cols] = key.split('|'), [w, h] = size.split('x').map(Number), p = pixels(path), px = new Uint8Array(w * h * cells.size)
    if (p) for (const [cell, n] of cells) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const tile = cell + (y >> 3) * (w >> 3) + (x >> 3), per = p.w >> 3
      px[(n * h + y) * w + x] = (p.px[(Math.floor(tile / per) * 8 + (y & 7)) * p.w + (tile % per) * 8 + (x & 7)] ?? 0) & 15
    }
    t.files.set(files.get(key) ?? '', writePng(w, h * cells.size, px, cols.split(',').map(Number).map(rgb)))
  }
  t.files.delete('')
  await t.tick(1)
  return out
}
