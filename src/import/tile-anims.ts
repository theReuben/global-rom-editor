/**
 * Moving map tiles (water, flowers, flags). The games overwrite a few tile
 * pictures every so many ticks from code, so there's no table to read: from
 * source the code is read with patterns, and in a ROM the same routine is run
 * on a very small processor that only does what these routines need, and what
 * it would have copied is noted.
 */
import type { TileMove } from './tiles'

/* ------------------------------------------------------- from source */

interface Queued { list: string; dest: string; count: number; mod: boolean; shift: number }

/** Tileset callback (InitTilesetAnim_…) → what moves. `load` gives a picture's tiles, 64 bytes each. */
export async function sourceMoves(c: string, load: (path: string) => Promise<Uint8Array | null>): Promise<(init: string, first: number) => Promise<TileMove[]>> {
  const pictures = new Map([...c.matchAll(/const u16 (\w+)\[\]\s*=\s*INC(?:GFX|BIN)_U16\("([^"]+)"/g)].map((m) => [m[1], m[2]]))
  const lists = new Map([...c.matchAll(/const u16 \*const (\w+)\[\]\s*=\s*\{([^}]*)\}/g)].map((m) => [m[1], m[2].split(',').map((x) => x.trim()).filter(Boolean)]))
  const places = new Map([...c.matchAll(/u16 \*const (\w+_VDests)\[\]\s*=\s*\{([^}]*)\}/g)].map((m) => [m[1], [...m[2].matchAll(/TILE_OFFSET_4BPP\(([^)]*)\)/g)].map((x) => x[1])]))
  const body = (name: string) => new RegExp(`void ${name}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}`).exec(c)?.[1] ?? ''
  const queued = (name: string): Queued[] => {
    const out: Queued[] = [], text = body(name)
    let shift = 0
    for (const m of text.matchAll(/=\s*\(timer \+ (\d+)\)|AppendTilesetAnimToBuffer\((\w+)\[[^;]*?,\s*(?:\(u16 \*\)\(BG_VRAM \+ TILE_OFFSET_4BPP\(([^)]*)\)\)|(\w+)\[timer_mod\]),\s*(\d+) \* TILE_SIZE_4BPP\)/g)) {
      if (m[1]) { shift = Number(m[1]); continue }
      out.push({ list: m[2], dest: m[3] ?? m[4], count: Number(m[5]), mod: !!m[4], shift })
    }
    // Some start differently before settling into a loop; only the loop matters.
    return /else/.test(text) ? out.slice(out.length / 2) : out
  }
  const cache = new Map<string, Uint8Array | null>()
  const picture = async (name: string) => { const p = pictures.get(name); if (!p) return null; if (!cache.has(p)) cache.set(p, await load(p.replace(/\.4bpp.*$/, '.png'))); return cache.get(p)! }
  return async (init, first) => {
    const main = /TilesetAnimCallback = (\w+);/.exec(body(init))?.[1], out: TileMove[] = []
    if (!main || main === 'NULL') return out
    const tile = (s: string) => s.split('+').reduce((n, x) => n + (/NUM_TILES_IN_PRIMARY/.test(x) ? first : Number(x)), 0)
    for (const m of body(main).matchAll(/if \(timer % (\d+) == \d+\)\s*(\{[^}]*\}|[^;]*;)/g))
      for (const call of m[2].matchAll(/(\w+)\(timer \/ \d+(?:, (\d+))?\)/g))
        for (const q of queued(call[1])) {
          const names = lists.get(q.list), k = Number(call[2] ?? 0), at = tile(q.mod ? (places.get(q.dest)?.[k] ?? '') : q.dest)
          if (!names || !Number.isInteger(at)) continue
          const frames: Uint8Array[] = []
          for (let i = 0; i < names.length; i++) {
            const n = (((i + q.shift - (q.mod ? k : 0)) % names.length) + names.length) % names.length, px = await picture(names[n])
            if (px && px.length >= q.count * 64) frames.push(px.subarray(0, q.count * 64))
          }
          if (frames.length > 1 && frames.length === names.length) out.push({ at: at >= first ? at - first : at, frames, ticks: Number(m[1]) })
        }
    return out
  }
}

/* -------------------------------------------------------- from a ROM */

const ROM = 0x08000000
class Lost extends Error {}

/** Enough of the ARM7's Thumb instructions for compiled code that only does sums and copies. */
export class Thumb {
  /** Everything written, by byte address. */
  ram = new Map<number, number>()
  words: { at: number; value: number }[] = []
  r = new Int32Array(16)
  private n = false; private z = false; private c = false; private v = false
  constructor(private readonly rom: Uint8Array) {}

  get(at: number, size: 1 | 2 | 4): number {
    at >>>= 0
    let v = 0
    for (let i = 0; i < size; i++) { const a = at + i, o = a - ROM; v |= (o >= 0 ? (o < this.rom.length ? this.rom[o] : 0) : (this.ram.get(a) ?? 0)) << (i * 8) }
    return v
  }
  set(at: number, size: 1 | 2 | 4, v: number) {
    at >>>= 0
    if (at >= ROM || at < 0x02000000) throw new Lost('wrote somewhere odd')
    for (let i = 0; i < size; i++) this.ram.set(at + i, (v >>> (i * 8)) & 255)
    if (size === 4) this.words.push({ at, value: v >>> 0 })
  }
  private nz(v: number) { this.n = v < 0; this.z = v === 0; return v | 0 }
  private add(a: number, b: number, carry = 0) {
    const s = (a >>> 0) + (b >>> 0) + carry, v = s | 0
    this.c = s > 0xffffffff; this.v = ((a ^ v) & (b ^ v)) < 0
    return this.nz(v)
  }
  private sub(a: number, b: number) { return this.add(a, ~b, 1) }
  private shift(kind: number, v: number, by: number): number {
    if (by === 0) return this.nz(v)
    if (kind === 0) { this.c = by <= 32 && ((v >>> (32 - by)) & 1) === 1; return this.nz(by > 31 ? 0 : v << by) }
    if (kind === 1) { this.c = by <= 32 && ((v >>> (by - 1)) & 1) === 1; return this.nz(by > 31 ? 0 : v >>> by) }
    this.c = ((v >> Math.min(31, by - 1)) & 1) === 1
    return this.nz(v >> Math.min(31, by))
  }
  private test(k: number): boolean {
    const { n, z, c, v } = this
    return [z, !z, c, !c, n, !n, v, !v, c && !z, !c || z, n === v, n !== v, !z && n === v, z || n !== v][k]
  }

  /** Division is often in the full-size instructions; this knows sums, shifts and jumps, and returns where it left for. */
  private arm(pc: number): number {
    const r = this.r
    for (let left = 2000; left; left--) {
      const op = this.get(pc, 4), pcv = pc + 8, cond = op >>> 28
      if (cond === 15) break
      const go = cond === 14 || this.test(cond)
      pc += 4
      if (!go) continue
      if ((op & 0x0ffffff0) === 0x012fff10) { const to = r[op & 15]; if (to & 1) return to; pc = to >>> 0; if (pc === 0x7ffffffe) return to | 1; continue }
      if ((op & 0x0f000000) === 0x0a000000) { pc = pcv + ((op << 8) >> 6); continue }
      if ((op & 0x0c000000) !== 0 || (!(op & 0x02000000) && (op & 0x90) === 0x90)) break
      const code = (op >> 21) & 15, s = (op >> 20) & 1, rd = (op >> 12) & 15, val = (i: number) => (i === 15 ? pcv : r[i]), a = val((op >> 16) & 15)
      if (rd === 15 || (!s && code >= 8 && code < 12)) break
      const was = [this.n, this.z, this.c, this.v] as const
      let b: number
      if (op & 0x02000000) { const by = ((op >> 8) & 15) * 2, i = op & 255; b = by ? (i >>> by) | (i << (32 - by)) : i }
      else {
        const kind = (op >> 5) & 3, reg = op & 16, by = reg ? r[(op >> 8) & 15] & 255 : (op >> 7) & 31
        if (kind === 3) break
        b = this.shift(kind, val(op & 15), reg ? by : by || (kind ? 32 : 0))
      }
      const carry = this.c, old = was[2] ? 1 : 0
      const logic = (v: number) => { this.c = carry; this.v = was[3]; return this.nz(v) }
      let v: number
      switch (code) {
        case 0: case 8: v = logic(a & b); break
        case 1: case 9: v = logic(a ^ b); break
        case 2: case 10: v = this.sub(a, b); break
        case 3: v = this.sub(b, a); break
        case 4: case 11: v = this.add(a, b); break
        case 5: v = this.add(a, b, old); break
        case 6: v = this.add(a, ~b, old); break
        case 7: v = this.add(b, ~a, old); break
        case 12: v = logic(a | b); break
        case 13: v = logic(b); break
        case 14: v = logic(a & ~b); break
        default: v = logic(~b)
      }
      if (code < 8 || code > 11) r[rd] = v
      if (!s) [this.n, this.z, this.c, this.v] = was
    }
    throw new Lost('unknown')
  }

  /** Runs a routine to its end. */
  call(at: number, args: number[] = [], limit = 20000) {
    const r = this.r, END = 0x7ffffffe
    this.words = []
    args.forEach((a, i) => { r[i] = a })
    r[13] = 0x03007f00; r[14] = END | 1
    let pc = at & ~1
    for (let left = limit; pc !== END; left--) {
      if (!left || pc < ROM || pc - ROM >= this.rom.length) throw new Lost('ran away')
      const op = this.get(pc, 2), d = op & 7, s = (op >> 3) & 7, m = (op >> 6) & 7
      let next = pc + 2
      const pcv = pc + 4, jump = (to: number) => { next = ((to & 1 ? to : this.arm(to >>> 0)) & ~1) >>> 0 }
      switch (op >> 12) {
        case 0: case 1:
          if ((op >> 11) === 3) { const b = op & 0x400 ? m : r[m]; r[d] = op & 0x200 ? this.sub(r[s], b) : this.add(r[s], b) }
          else { const kind = op >> 11, by = (op >> 6) & 31; r[d] = this.shift(kind, r[s], by || (kind ? 32 : 0)) }
          break
        case 2: case 3: {
          const k = (op >> 8) & 7, i = op & 255
          switch ((op >> 11) & 3) { case 0: r[k] = this.nz(i); break; case 1: this.sub(r[k], i); break; case 2: r[k] = this.add(r[k], i); break; default: r[k] = this.sub(r[k], i) }
          break
        }
        case 4:
          if (op & 0x800) { r[(op >> 8) & 7] = this.get((pcv & ~3) + (op & 255) * 4, 4); break }
          if (op & 0x400) {
            const hd = d | ((op >> 4) & 8), hs = (op >> 3) & 15, from = hs === 15 ? pcv : r[hs]
            switch ((op >> 8) & 3) { case 0: r[hd] = r[hd] + from; if (hd === 15) throw new Lost('jump'); break; case 1: this.sub(r[hd], from); break; case 2: if (hd === 15) next = (from & ~1) >>> 0; else r[hd] = from; break; default: jump(from) }
            break
          }
          switch ((op >> 6) & 15) {
            case 0: r[d] = this.nz(r[d] & r[s]); break
            case 1: r[d] = this.nz(r[d] ^ r[s]); break
            case 2: r[d] = this.shift(0, r[d], r[s] & 255); break
            case 3: r[d] = this.shift(1, r[d], r[s] & 255); break
            case 4: r[d] = this.shift(2, r[d], r[s] & 255); break
            case 5: r[d] = this.add(r[d], r[s], this.c ? 1 : 0); break
            case 6: r[d] = this.add(r[d], ~r[s], this.c ? 1 : 0); break
            case 7: { const by = r[s] & 31; r[d] = this.nz(by ? (r[d] >>> by) | (r[d] << (32 - by)) : r[d]); break }
            case 8: this.nz(r[d] & r[s]); break
            case 9: r[d] = this.sub(0, r[s]); break
            case 10: this.sub(r[d], r[s]); break
            case 11: this.add(r[d], r[s]); break
            case 12: r[d] = this.nz(r[d] | r[s]); break
            case 13: r[d] = this.nz(Math.imul(r[d], r[s])); break
            case 14: r[d] = this.nz(r[d] & ~r[s]); break
            default: r[d] = this.nz(~r[s])
          }
          break
        case 5: {
          const a = r[s] + r[m]
          switch ((op >> 9) & 7) { case 0: this.set(a, 4, r[d]); break; case 1: this.set(a, 2, r[d]); break; case 2: this.set(a, 1, r[d]); break; case 3: r[d] = (this.get(a, 1) << 24) >> 24; break; case 4: r[d] = this.get(a, 4); break; case 5: r[d] = this.get(a, 2); break; case 6: r[d] = this.get(a, 1); break; default: r[d] = (this.get(a, 2) << 16) >> 16 }
          break
        }
        case 6: case 7: case 8: {
          const size = op >> 12 === 6 ? 4 : op >> 12 === 7 ? 1 : 2, a = r[s] + ((op >> 6) & 31) * size
          if (op & 0x800) r[d] = this.get(a, size); else this.set(a, size, r[d])
          break
        }
        case 9: { const a = r[13] + (op & 255) * 4, k = (op >> 8) & 7; if (op & 0x800) r[k] = this.get(a, 4); else this.set(a, 4, r[k]); break }
        case 10: r[(op >> 8) & 7] = (op & 0x800 ? r[13] : pcv & ~3) + (op & 255) * 4; break
        case 11:
          if ((op & 0xf00) === 0) { r[13] += (op & 0x80 ? -1 : 1) * (op & 127) * 4; break }
          if ((op & 0x600) === 0x400) {
            const list = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => op & (1 << i))
            if (op & 0x100) list.push(op & 0x800 ? 15 : 14)
            if (op & 0x800) for (const i of list) { const v = this.get(r[13], 4); r[13] += 4; if (i === 15) jump(v); else r[i] = v }
            else { r[13] -= list.length * 4; list.forEach((i, n) => this.set(r[13] + n * 4, 4, r[i])) }
            break
          }
          throw new Lost('unknown')
        case 12: {
          const k = (op >> 8) & 7
          for (let i = 0; i < 8; i++) if (op & (1 << i)) { if (op & 0x800) r[i] = this.get(r[k], 4); else this.set(r[k], 4, r[i]); r[k] += 4 }
          break
        }
        case 13: if (((op >> 8) & 15) > 13) throw new Lost('software call'); if (this.test((op >> 8) & 15)) next = pcv + ((op << 24) >> 23); break
        case 14: if (op & 0x800) throw new Lost('unknown'); next = pcv + ((op << 21) >> 20); break
        default: {
          const low = this.get(pc + 2, 2)
          if ((op & 0xf800) !== 0xf000 || (low & 0xf800) !== 0xf800) throw new Lost('unknown')
          r[14] = (pc + 4) | 1
          next = pcv + ((op << 21) >> 9) + (low & 0x7ff) * 2
        }
      }
      pc = next
    }
  }
}

/** Runs a tileset's own animation routine and notes the copies it asks for. */
export function romMoves(rom: Uint8Array, init: number, first: number, decode: (at: number, tiles: number) => Uint8Array): TileMove[] {
  try {
    const cpu = new Thumb(rom)
    cpu.call(init)
    const step = cpu.words.map((w) => w.value).filter((v) => v & 1 && v >= ROM && v - ROM < rom.length)
    if (step.length !== 1) return []
    const seen = new Map<string, { at: number; count: number; when: [number, number][] }>()
    for (let t = 0; t < 1280; t++) {
      cpu.ram.clear()
      cpu.call(step[0], [t])
      for (const w of cpu.words) {
        // Each copy asked for is kept as from, to and size, one after another.
        const tile = (w.value - 0x06000000) / 32, src = cpu.get(w.at - 4, 4) - ROM, size = cpu.get(w.at + 4, 2)
        if (w.at >= 0x03007000 || !Number.isInteger(tile) || tile < 0 || tile >= 1024 || src < 0 || !size || size % 32 || tile + size / 32 > 1024 || src + size > rom.length) continue
        const k = `${tile}:${size}`
        if (!seen.has(k)) seen.set(k, { at: tile, count: size / 32, when: [] })
        seen.get(k)!.when.push([t, src])
      }
    }
    return [...seen.values()].flatMap(({ at, count, when }) => {
      if (when.length < 2) return []
      const ticks = when[1][0] - when[0][0]
      if (when.some(([t], i) => t !== when[0][0] + i * ticks)) return []
      // The shortest loop the end of it settles into; some start differently.
      const src = when.map(([, s]) => s), half = src.length >> 1
      const loop = Array.from({ length: half }, (_, i) => i + 1).find((n) => src.slice(half).every((v, i) => half + i + n >= src.length || src[half + i + n] === v))
      if (!loop || loop < 2) return []
      const start = Math.ceil(half / loop) * loop
      if (start + loop > src.length) return []
      return [{ at: at >= first ? at - first : at, ticks, frames: src.slice(start, start + loop).map((s) => decode(s, count)) }]
    })
  } catch (e) {
    if (e instanceof Lost) { return [] }
    throw e
  }
}
