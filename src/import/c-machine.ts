/**
 * Runs C, enough of it for the battle animations in decomp sources: what a
 * sprite does there is a function, not a table, so the only way to know is to
 * run it. Memory is one block of bytes laid out as the real compiler would, so
 * pointers, unions and casts simply work. Nothing it runs can reach outside
 * that block, and every loop and call counts against a budget.
 */
import type { Tok } from './cpp'

export type CType =
  | { k: 'i'; n: 1 | 2 | 4 | 8; s: boolean }
  | { k: 'd'; n: number }
  | { k: 'v' }
  | { k: 'p'; to: CType }
  | { k: 'a'; of: CType; n: number }
  | { k: 'f'; ret: CType; ps: { name: string; t: CType }[] }
  | StructType
export interface StructType { k: 's'; f: Map<string, Field> | null; n: number; al: number }
interface Field { t: CType; o: number; bit?: number; w?: number }

type Run = (f: number) => number
interface Val { t: CType; v: Run; at?: Run; field?: Field }
interface Init { list?: { to: (string | [Tok[], Tok[] | null])[]; v: Init }[]; e?: Tok[] }
interface Func { name: string; t: CType & { k: 'f' }; body: Tok[]; unit: number; run?: Run; size: number; ps: { o: number; t: CType }[] }
interface Global { name: string; t: CType; init?: Tok[]; unit: number; fixed: boolean; addr: number }
export type Native = (m: Machine, a: number[]) => number | void

const INT: CType = { k: 'i', n: 4, s: true }, UINT: CType = { k: 'i', n: 4, s: false }, VOID: CType = { k: 'v' }, CHAR: CType = { k: 'i', n: 1, s: false }, REAL: CType = { k: 'd', n: 4 }
const ptr = (to: CType): CType => ({ k: 'p', to })
const isName = (t: Tok | undefined) => t !== undefined && /^[A-Za-z_]/.test(t)
const FN = 0x08000000
const QUAL = new Set(['const', 'volatile', 'register', 'inline', '__inline__', '__inline', 'extern', 'static', 'auto', 'restrict', '__extension__', '_Noreturn', 'typedef'])
const BASIC = new Set(['void', 'char', 'short', 'int', 'long', 'signed', 'unsigned', 'float', 'double', '_Bool', 'struct', 'union', 'enum', 'typeof', '__typeof__', '__auto_type'])
export const sizeOf = (t: CType): number => (t.k === 'i' || t.k === 'd' || t.k === 's' ? t.n : t.k === 'a' ? t.n * sizeOf(t.of) : t.k === 'v' ? 1 : 4)
const alignOf = (t: CType): number => (t.k === 'i' || t.k === 'd' ? Math.min(4, t.n) : t.k === 'a' ? alignOf(t.of) : t.k === 's' ? t.al : t.k === 'v' ? 1 : 4)
const decay = (t: CType): CType => (t.k === 'a' ? ptr(t.of) : t.k === 'f' ? ptr(t) : t)
const unsigned = (t: CType) => t.k === 'p' || (t.k === 'i' && t.n >= 4 && !t.s)
/** What a number becomes when kept as this type. */
const fit = (t: CType): ((v: number) => number) | null => (t.k === 'i' ? (t.n === 1 ? (t.s ? (v) => (v << 24) >> 24 : (v) => v & 0xff) : t.n === 2 ? (t.s ? (v) => (v << 16) >> 16 : (v) => v & 0xffff) : t.s ? (v) => v | 0 : (v) => v >>> 0) : t.k === 'd' ? null : (v) => v >>> 0)

export class CError extends Error {}
class Stop extends Error {}

export class Machine {
  readonly U8: Uint8Array
  private readonly S8: Int8Array
  readonly U16: Uint16Array
  readonly S16: Int16Array
  readonly U32: Uint32Array
  readonly S32: Int32Array
  private readonly F32: Float32Array
  private types = new Map<string, CType>([...[1, 2, 4, 8].flatMap((n) => [[`uint${n * 8}_t`, { k: 'i', n, s: false }], [`int${n * 8}_t`, { k: 'i', n, s: true }]]), ['size_t', UINT], ['uintptr_t', UINT], ['intptr_t', INT], ['ptrdiff_t', INT], ['bool', CHAR]] as [string, CType][])
  private tags = new Map<string, CType>()
  private enums = new Map<string, number>()
  private statics: Map<string, Func | Global>[] = []
  private world = new Map<string, Func | Global>()
  private loose = new Map<string, Func | Global>()
  private known = new Map<string, CType>()
  private funcs: (Func | { name: string; native?: Native })[] = []
  private ids = new Map<string, number>()
  private top = 0x1000
  private sp = 0
  private stack = 0
  private ret = 0
  private words = new Map<string, number>()
  private changing: { at: number; n: number; was: Uint8Array | null }[] = []
  /** Pictures and other files the source includes whole, by where they'd be. */
  readonly included = new Map<number, string>()
  /** Functions that were called but aren't in the sources read. */
  readonly missing = new Map<string, number>()
  natives: Record<string, Native> = {}
  budget = Infinity
  /** What a file the source includes holds, once converted; null leaves it empty. */
  file: (path: string, ext: string) => Uint8Array | null = () => null
  /** Pieces that couldn't be read, for tests and notes. */
  readonly trouble: string[] = []
  /** Works out a constant, such as an argument in a script. */
  value(t: Tok[], unit = -1): number { return new Parser(this, t, unit).value() }

  constructor(size = 1 << 23) {
    const b = new ArrayBuffer(size)
    this.U8 = new Uint8Array(b); this.S8 = new Int8Array(b); this.U16 = new Uint16Array(b); this.S16 = new Int16Array(b); this.U32 = new Uint32Array(b); this.S32 = new Int32Array(b); this.F32 = new Float32Array(b)
    this.stack = this.sp = size - (1 << 18)
  }

  /* ------------------------------------------------------------ outside */

  /** Takes in the declarations of one source file, already preprocessed. */
  add(t: Tok[]) {
    const unit = this.statics.push(new Map()) - 1
    const p = new Parser(this, t, unit)
    while (!p.done) p.outer()
  }
  /** Sets aside room that starts as zeros again for every run. */
  room(n: number, al = 4, fixed = false): number {
    this.top = (this.top + al - 1) & -al
    const at = this.top
    this.top += Math.max(1, n)
    if (this.top > this.stack) throw new CError('Out of memory')
    if (!fixed) this.changing.push({ at, n, was: null })
    return at
  }
  /** Puts everything that can change back to how it began. */
  reset() {
    for (const g of this.changing) if (g.was) this.U8.set(g.was, g.at); else this.U8.fill(0, g.at, g.at + g.n)
    this.sp = this.stack
  }
  number(name: string): number | undefined { return this.enums.get(name) }
  has(name: string) { return this.world.has(name) || this.loose.has(name) }
  /** The address of a variable, or what stands for a function. */
  symbol(name: string, unit = -1): number {
    const g = this.find(name, unit)
    if (g && 'body' in g) return this.idOf(g)
    if (g) return this.place(g)
    const d = this.dream(name)
    return d ? this.place(d) : this.idByName(name)
  }
  sizeOfVar(name: string): number { const g = this.find(name, -1); return g && 'addr' in g ? sizeOf(g.t) : 0 }
  nameOf(fn: number): string { return this.funcs[(fn - FN) >>> 2]?.name ?? '' }
  struct(name: string): StructType { const t = this.tags.get(name); if (!t || t.k !== 's' || !t.f) throw new CError(`No struct ${name}`); return t }
  /** Reads and writes a field of a struct at an address. */
  field(name: string, path: string): { get(at: number): number; set(at: number, v: number): void; o: number } {
    let t: CType = this.struct(name), o = 0, f: Field | undefined
    for (const part of path.split('.')) {
      if (/^\d+$/.test(part)) { const a = t as { of: CType }; t = a.of; o += Number(part) * sizeOf(t); f = { t, o: 0 }; continue }
      f = (t as StructType).f?.get(part)
      if (!f) throw new CError(`No field ${path} in ${name}`)
      o += f.o; t = f.t
    }
    const last = f!
    if (last.w === undefined) { const g = this.loader(t), s = this.storer(t); return { get: (at) => g(at + o), set: (at, v) => s(at + o, v), o } }
    return { get: (at) => this.bits(at + o, last), set: (at, v) => this.putBits(at + o, last, v), o }
  }
  call(fn: number | string, ...args: number[]): number {
    const id = typeof fn === 'string' ? this.symbol(fn) : fn
    return this.go(id, args)
  }

  /* ------------------------------------------------------------- memory */

  loader(t: CType): (a: number) => number {
    if (t.k === 'i') return t.n === 1 ? (t.s ? (a) => this.S8[a] | 0 : (a) => this.U8[a] | 0) : t.n === 2 ? (t.s ? (a) => this.S16[a >>> 1] | 0 : (a) => this.U16[a >>> 1] | 0) : t.s ? (a) => this.S32[a >>> 2] | 0 : (a) => this.U32[a >>> 2] >>> 0
    if (t.k === 'd') return (a) => this.F32[a >>> 2] ?? 0
    if (t.k === 'p') return (a) => this.U32[a >>> 2] >>> 0
    return (a) => a
  }
  storer(t: CType): (a: number, v: number) => void {
    if (t.k === 'i') return t.n === 1 ? (a, v) => { this.U8[a] = v } : t.n === 2 ? (a, v) => { this.U16[a >>> 1] = v } : (a, v) => { this.U32[a >>> 2] = v }
    if (t.k === 'd') return (a, v) => { this.F32[a >>> 2] = v }
    if (t.k === 'p') return (a, v) => { this.U32[a >>> 2] = v }
    const n = sizeOf(t)
    return (a, v) => { if (a !== v && v + n <= this.U8.length) this.U8.copyWithin(a, v, v + n) }
  }
  bits(a: number, f: Field): number {
    const raw = this.raw(a, sizeOf(f.t)) >>> f.bit!, v = f.w === 32 ? raw : raw & ((1 << f.w!) - 1)
    return f.t.k === 'i' && f.t.s ? (v << (32 - f.w!)) >> (32 - f.w!) : v >>> 0
  }
  putBits(a: number, f: Field, v: number) {
    const n = sizeOf(f.t), mask = (f.w === 32 ? -1 : (1 << f.w!) - 1) << f.bit!, now = (this.raw(a, n) & ~mask) | ((v << f.bit!) & mask)
    if (n === 1) this.U8[a] = now; else if (n === 2) this.U16[a >>> 1] = now; else this.U32[a >>> 2] = now
  }
  private raw(a: number, n: number) { return n === 1 ? this.U8[a] | 0 : n === 2 ? this.U16[a >>> 1] | 0 : this.S32[a >>> 2] | 0 }

  /* ------------------------------------------------------------ running */

  private go(id: number, args: number[]): number {
    const f = this.funcs[(id - FN) >>> 2]
    if (!f) return 0
    if (--this.budget < 0) throw new Stop('This ran for too long')
    const n = this.natives[f.name]
    if (n && this.plain !== f.name) return n(this, args) ?? 0
    this.plain = ''
    if (!('body' in f)) { this.missing.set(f.name, (this.missing.get(f.name) ?? 0) + 1); return 0 }
    if (!f.run) this.compile(f)
    const at = this.sp - f.size
    if (at < this.stack - 0x40000 || at < this.top) throw new Stop('Called too deeply')
    for (let i = 0; i < f.ps.length; i++) this.storer(f.ps[i].t)(at + f.ps[i].o, args[i] ?? 0)
    this.sp = at
    f.run!(at)
    this.sp = at + f.size
    return this.ret
  }
  private compile(f: Func) {
    const p = new Parser(this, f.body, f.unit)
    const s = p.func(f)
    f.run = s
  }

  /* -------------------------------------------------------------- names */

  find(name: string, unit: number): Func | Global | undefined { return this.statics[unit]?.get(name) ?? this.world.get(name) ?? this.loose.get(name) }
  private idByName(name: string): number { let i = this.ids.get(name); if (i === undefined) { i = this.funcs.push({ name }) - 1; this.ids.set(name, i) } return FN + i * 4 }
  private idOf(f: Func): number { let i = this.funcs.indexOf(f); if (this.own.has(f)) i = this.own.get(f)!; else { i = this.funcs.push(f) - 1; this.own.set(f, i) } return FN + i * 4 }
  private own = new Map<Func, number>()
  place(g: Global): number {
    if (g.addr) return g.addr
    const words = g.init && g.init.find((x) => isName(x))
    if (words && /^INC(BIN|GFX)_/.test(words)) {
      const [path = '', ext = ''] = g.init!.filter((x) => x[0] === '"').map((x) => x.slice(1, -1)), b = this.file(path, ext)
      const size = b?.length || 4, t = g.t as { of: CType }
      g.addr = this.room(size, 4, true)
      if (b) this.U8.set(b, g.addr)
      if (g.t.k === 'a') g.t = { ...g.t, n: Math.ceil(size / sizeOf(t.of)) }
      this.included.set(g.addr, path)
      return g.addr
    }
    const p = g.init ? new Parser(this, g.init, g.unit) : null, tree = p?.init()
    let t = g.t
    if (t.k === 'a' && t.n < 0) t = g.t = { ...t, n: tree ? p!.countOf(tree, t.of) : 256 }
    const n = sizeOf(t)
    g.addr = this.room(n, Math.max(4, alignOf(t)), true)
    if (tree) for (const put of p!.fill(t, tree, 0)) put(g.addr)
    if (!g.fixed) this.changing.push({ at: g.addr, n, was: tree ? this.U8.slice(g.addr, g.addr + n) : null })
    return g.addr
  }
  define(name: string, d: Func | Global, still: boolean, unit: number) {
    if (still) { this.statics[unit].set(name, d); if (!this.loose.has(name)) this.loose.set(name, d) } else this.world.set(name, d)
  }
  declare(name: string, t: CType) { if (!this.known.has(name)) this.known.set(name, t) }
  typeNamed(n: string) { return this.types.get(n) }
  setType(n: string, t: CType) { this.types.set(n, t) }
  tag(n: string) { return this.tags.get(n) }
  setTag(n: string, t: CType) { this.tags.set(n, t) }
  setEnum(n: string, v: number) { this.enums.set(n, v) }
  /** Something only declared: made on demand, filled with zeros. */
  dream(name: string): Global | null {
    const t = this.known.get(name)
    if (!t || t.k === 'f') return null
    const g: Global = { name, t: t.k === 'a' && t.n < 0 ? { ...t, n: 256 } : t, unit: -1, fixed: false, addr: 0 }
    this.world.set(name, g)
    return g
  }
  knownType(name: string) { return this.known.get(name) }
  word(s: string): number {
    let a = this.words.get(s)
    if (a === undefined) { const b = new TextEncoder().encode(s.slice(1, -1)); a = this.room(b.length + 1, 4, true); this.U8.set(b, a); this.words.set(s, a) }
    return a
  }
  spend() { if (--this.budget < 0) throw new Stop('This ran for too long') }
  answer(v: number) { this.ret = v }
  private plain = ''
  /** Runs a function from the source that something here stands in for. */
  real(name: string, args: number[]): number { this.plain = name; return this.go(this.symbol(name), args) }
  invoke(id: number, args: number[]) { return this.go(id, args) }
}

/** Signals from statements. */
const NEXT = 0, BREAK = 1, AGAIN = 2, RETURN = 3
const OPS: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']]
const LEVEL = new Map(OPS.flatMap((l, i) => l.map((o) => [o, i] as const)))

class Parser {
  i = 0
  private locals: Map<string, { o: number; t: CType } | Global>[] = []
  private size = 0
  private rt: CType = INT
  constructor(private m: Machine, private t: Tok[], private unit: number) {}
  get done() { return this.i >= this.t.length }
  private fail(why: string): never { throw new CError(`${why} near “${this.t.slice(Math.max(0, this.i - 8), this.i + 6).join(' ')}”`) }
  private is(x: Tok) { return this.t[this.i] === x }
  private eat(x: Tok) { if (this.t[this.i] === x) { this.i++; return true } return false }
  private need(x: Tok) { if (!this.eat(x)) this.fail(`Expected ${x}`) }
  /** Skips to the matching bracket and gives what was inside. */
  private inside(): Tok[] {
    const from = this.i + 1
    let d = 0
    for (; this.i < this.t.length; this.i++) { const x = this.t[this.i]; if (x === '(' || x === '{' || x === '[') d++; else if ((x === ')' || x === '}' || x === ']') && --d === 0) { this.i++; return this.t.slice(from, this.i - 1) } }
    return this.fail('Unclosed bracket')
  }
  private attributes(): boolean { let packed = false; for (;;) { if (this.is('__attribute__') || this.is('__attribute') || this.is('_Alignas')) { this.i++; if (/pack/.test(this.inside().join(' '))) packed = true } else if (this.is('PACKED')) { this.i++; packed = true } else if (this.is('[') && this.t[this.i + 1] === '[') this.inside(); else if (this.is('asm') || this.is('__asm__')) { this.i++; while (this.is('volatile')) this.i++; this.inside() } else return packed } }

  /* -------------------------------------------------------------- types */

  private startsType(): boolean {
    const x = this.t[this.i]
    if (!isName(x)) return false
    if (QUAL.has(x) || BASIC.has(x) || x === '__attribute__') return true
    return !!this.m.typeNamed(x) && !this.local(x)
  }
  private spec(): { t: CType; typedef: boolean; still: boolean; far: boolean; fixed: boolean } {
    let t: CType | null = null, long = 0, short = false, sign: boolean | null = null, base = ''
    const r = { typedef: false, still: false, far: false, fixed: false }
    for (;;) {
      this.attributes()
      const x = this.t[this.i]
      if (x === undefined) break
      if (QUAL.has(x)) { this.i++; if (x === 'typedef') r.typedef = true; if (x === 'static') r.still = true; if (x === 'extern') r.far = true; if (x === 'const') r.fixed = true; continue }
      if (x === 'struct' || x === 'union') { t = this.structure(); continue }
      if (x === 'enum') { t = this.enumeration(); continue }
      if (x === 'typeof' || x === '__typeof__') { this.i++; const inner = this.inside(), p = this.sub(inner); t = p.startsType() ? p.typeName() : decay(p.expr().t); continue }
      if (x === '__auto_type') { this.i++; t = { k: 'v' }; base = 'auto'; continue }
      if (x === 'long') { long++; this.i++; continue }
      if (x === 'short') { short = true; this.i++; continue }
      if (x === 'signed' || x === 'unsigned') { sign = x === 'signed'; this.i++; continue }
      if (BASIC.has(x)) { base = x; this.i++; continue }
      const named: CType | undefined = !t && !base && !long && !short && sign === null ? this.m.typeNamed(x) : undefined
      if (named) { t = named; this.i++; continue }
      break
    }
    if (!t) {
      if (base === 'void') t = VOID
      else if (base === 'float' || base === 'double') t = REAL
      else if (base === '_Bool') t = { k: 'i', n: 1, s: false }
      else if (base === 'char') t = { k: 'i', n: 1, s: sign === true }
      else if (short) t = { k: 'i', n: 2, s: sign !== false }
      else if (long || base === 'int' || sign !== null) t = long > 1 ? { k: 'i', n: 8, s: sign !== false } : { k: 'i', n: 4, s: sign !== false }
      else this.fail('Unknown type')
    }
    return { t: t!, ...r }
  }
  private sub(t: Tok[]): Parser { const p = new Parser(this.m, t, this.unit); p.locals = this.locals; p.size = this.size; p.rt = this.rt; p.up = this; return p }
  private up: Parser | null = null
  private structure(): CType {
    const union = this.t[this.i++] === 'union'
    let packed = this.attributes()
    const name = isName(this.t[this.i]) ? this.t[this.i++] : ''
    packed = this.attributes() || packed
    let s = name ? (this.m.tag(name) as StructType | undefined) : undefined
    if (!s) { s = { k: 's', f: null, n: 0, al: 1 }; if (name) this.m.setTag(name, s) }
    if (!this.is('{')) return s
    if (s.f) s = { k: 's', f: null, n: 0, al: 1 }
    const p = this.sub(this.inside()), f = new Map<string, Field>()
    packed = this.attributes() || packed
    let bit = 0, most = 0, al = 1
    const put = (n: string, t: CType, w?: number) => {
      const size = sizeOf(t), a = packed ? 1 : alignOf(t)
      if (union) bit = 0
      if (w !== undefined) {
        const unit = size * 8
        if (w === 0) { bit = Math.ceil(bit / unit) * unit; return }
        if (!packed && Math.floor(bit / unit) !== Math.floor((bit + w - 1) / unit)) bit = Math.ceil(bit / unit) * unit
        const o = Math.floor(bit / unit) * size
        if (n) f.set(n, { t, o, bit: bit - o * 8, w })
        bit += w
      } else {
        const o = Math.ceil(Math.ceil(bit / 8) / a) * a
        if (n) f.set(n, { t, o }); else if (t.k === 's' && t.f) for (const [k, x] of t.f) f.set(k, { ...x, o: x.o + o })
        bit = (o + size) * 8
      }
      if (n || w === undefined) al = Math.max(al, a)
      most = Math.max(most, Math.ceil(bit / 8))
    }
    while (!p.done) {
      if (p.eat(';')) continue
      if (p.is('_Static_assert') || p.is('static_assert')) { p.i++; p.inside(); continue }
      const b = p.spec()
      if (p.is(';')) { put('', b.t); continue }
      do {
        if (p.eat(':')) { put('', b.t, p.fixed()); continue }
        const d = p.declarator(b.t)
        if (p.eat(':')) put(d.name, d.t, p.fixed()); else put(d.name, d.t.k === 'a' && d.t.n < 0 ? { ...d.t, n: 0 } : d.t)
        p.attributes()
      } while (p.eat(','))
      p.need(';')
    }
    s.f = f; s.al = al; s.n = Math.ceil(most / al) * al
    if (name) this.m.setTag(name, s)
    return s
  }
  private enumeration(): CType {
    this.i++
    let packed = this.attributes()
    const name = isName(this.t[this.i]) ? this.t[this.i++] : ''
    packed = this.attributes() || packed
    if (this.eat(':')) { const t = this.spec().t; if (!this.is('{')) return t; this.members(); if (name) this.m.setTag(`enum ${name}`, t); return t }
    if (!this.is('{')) return this.m.tag(`enum ${name}`) ?? UINT
    const [lo, hi] = this.members()
    packed = this.attributes() || packed
    const t: CType = packed ? { k: 'i', n: lo < 0 ? (lo >= -128 && hi < 128 ? 1 : 2) : hi < 256 ? 1 : hi < 65536 ? 2 : 4, s: lo < 0 } : lo < 0 ? INT : UINT
    if (name) this.m.setTag(`enum ${name}`, t)
    return t
  }
  private members(): [number, number] {
    const p = this.sub(this.inside())
    let n = 0, lo = 0, hi = 0
    while (!p.done) {
      const name = p.t[p.i++]
      p.attributes()
      if (p.eat('=')) n = p.fixed()
      this.m.setEnum(name, n); lo = Math.min(lo, n); hi = Math.max(hi, n); n++
      p.eat(',')
    }
    return [lo, hi]
  }
  private declarator(t: CType): { name: string; t: CType } {
    this.attributes()
    while (this.is('*') || QUAL.has(this.t[this.i])) { if (this.t[this.i++] === '*') t = ptr(t); this.attributes() }
    let name = '', inner: Tok[] | null = null
    if (this.is('(') && (this.t[this.i + 1] === '*' || this.t[this.i + 1] === '(' || (isName(this.t[this.i + 1]) && !this.m.typeNamed(this.t[this.i + 1]) && !BASIC.has(this.t[this.i + 1]) && !QUAL.has(this.t[this.i + 1])))) inner = this.inside()
    else if (isName(this.t[this.i])) name = this.t[this.i++]
    this.attributes()
    t = this.suffix(t)
    if (inner) return this.sub(inner).declarator(t)
    return { name, t }
  }
  private suffix(t: CType): CType {
    if (this.is('[')) { const n = this.inside(), size = n.length ? this.sub(n.filter((x) => x !== 'static')).fixed() : -1, of = this.suffix(t); return { k: 'a', of, n: size } }
    if (this.is('(')) {
      const p = this.sub(this.inside()), ps: { name: string; t: CType }[] = []
      while (!p.done) { if (p.eat('...')) break; const s = p.spec(), d = p.declarator(s.t); if (d.t.k !== 'v') ps.push({ name: d.name, t: decay(d.t) }); if (!p.eat(',')) break }
      return { k: 'f', ret: t, ps }
    }
    return t
  }
  private typeName(): CType { return this.declarator(this.spec().t).t }
  /** A number known before anything runs. */
  value(): number { return this.expr().v(0) }
  private fixed(): number { return this.ternary().v(0) }

  /* ------------------------------------------------------ declarations */

  outer() {
    if (this.eat(';')) return
    if (this.is('_Static_assert') || this.is('static_assert') || this.is('STATIC_ASSERT')) { this.i++; this.inside(); this.eat(';'); return }
    if (this.is('asm') || this.is('__asm__')) { this.attributes(); this.eat(';'); return }
    const from = this.i
    try {
      const s = this.spec()
      if (this.eat(';')) return
      for (;;) {
        const d = this.declarator(s.t)
        this.attributes()
        if (s.typedef) this.m.setType(d.name, d.t)
        else if (d.t.k === 'f') {
          if (this.is('{')) { this.m.define(d.name, { name: d.name, t: d.t, body: this.inside(), unit: this.unit, size: 0, ps: [] }, s.still, this.unit); return }
          this.m.declare(d.name, d.t)
        } else {
          let init: Tok[] | undefined
          if (this.eat('=')) init = this.upTo()
          if (s.far && !init) this.m.declare(d.name, d.t)
          else this.m.define(d.name, { name: d.name, t: d.t, init, unit: this.unit, fixed: s.fixed, addr: 0 }, s.still, this.unit)
        }
        if (!this.eat(',')) break
      }
      this.need(';')
    } catch (e) {
      if (!(e instanceof CError)) throw e
      this.m.trouble.push(e.message)
      // One thing that can't be read shouldn't lose the rest of the file.
      this.i = Math.max(this.i, from + 1)
      for (let d = 0; this.i < this.t.length; this.i++) { const x = this.t[this.i]; if ('({['.includes(x)) d++; if (')}]'.includes(x)) { d--; if (d <= 0 && x === '}' && this.t[this.i + 1] !== ';' && this.t[this.i + 1] !== ',') { this.i++; break } } if (x === ';' && d <= 0) { this.i++; break } }
    }
  }
  /** Tokens up to the next comma or semicolon outside brackets. */
  private upTo(): Tok[] { const from = this.i; let d = 0; for (; this.i < this.t.length; this.i++) { const x = this.t[this.i]; if (x === '(' || x === '{' || x === '[') d++; else if (x === ')' || x === '}' || x === ']') d--; else if (!d && (x === ',' || x === ';')) break } return this.t.slice(from, this.i) }

  init(): Init {
    if (!this.is('{')) return { e: this.done ? [] : this.upTo() }
    const p = this.sub(this.inside()), list: Init['list'] = []
    while (!p.done) {
      const to: (string | [Tok[], Tok[] | null])[] = []
      for (;;) {
        if (p.is('.') && isName(p.t[p.i + 1])) { to.push(p.t[p.i + 1]); p.i += 2 }
        else if (p.is('[')) { const n = p.inside(), dots = n.indexOf('...'); to.push(dots < 0 ? [n, null] : [n.slice(0, dots), n.slice(dots + 1)]) } else break
      }
      if (to.length) p.eat('=')
      list.push({ to, v: p.init() })
      if (!p.eat(',')) break
    }
    return { list }
  }
  countOf(x: Init, of: CType): number {
    if (!x.list) { const s = x.e?.filter((w) => w[0] === '"'); return s?.length ? s.join('').length - s.length * 2 + 1 : 1 }
    let n = 0, most = 0
    // Without inner braces, several values make up one element.
    const flat = of.k === 's' && x.list.every((l) => !l.to.length && !l.v.list), per = flat ? Math.max(1, (of as StructType).f?.size ?? 1) : 1
    for (const l of x.list) { const at = l.to[0]; if (Array.isArray(at)) n = this.sub(at[1] ?? at[0]).fixed(); most = Math.max(most, ++n) }
    return Math.ceil(most / per)
  }
  /** What to write where, for a value given in braces. */
  *fill(t: CType, x: Init, o: number): Generator<(base: number, f?: number) => void> {
    if (x.list && t.k !== 's' && t.k !== 'a') { if (x.list[0]) yield* this.fill(t, x.list[0].v, o); return }
    if (x.e) {
      if (!x.e.length) return
      if (t.k === 'a' && x.e[0][0] === '"') { const b = new TextEncoder().encode(x.e.map((w) => w.slice(1, -1)).join('')); yield (at) => { this.m.U8.set(b.slice(0, sizeOf(t)), at + o) }; return }
      if (t.k === 'a') { const p = this.sub(x.e); if (p.is('(')) { p.inside(); if (p.is('{')) yield* this.fill(t, p.init(), o) } return }
      const v = this.sub(x.e).assign(), put = this.m.storer(t), c = this.convert(v, t)
      yield (at, f = 0) => put(at + o, c(f))
      return
    }
    if (t.k === 'a') {
      const size = sizeOf(t.of)
      let n = 0
      for (let k = 0; k < x.list!.length; k++) {
        const l = x.list![k], at = l.to[0]
        let last = n
        if (Array.isArray(at)) { n = this.sub(at[0]).fixed(); last = at[1] ? this.sub(at[1]).fixed() : n }
        if (!l.to.length && (t.of.k === 's' || t.of.k === 'a') && !l.v.list && !this.whole(l.v, t.of)) {
          const need = t.of.k === 's' ? t.of.f!.size : t.of.n
          yield* this.fill(t.of, { list: x.list!.slice(k, k + need) }, o + n * size); k += need - 1; n++; continue
        }
        for (; n <= last; n++) yield* this.fill(t.of, l.to.length > 1 ? { list: [{ to: l.to.slice(1), v: l.v }] } : l.v, o + n * size)
      }
      return
    }
    const all = [...((t as StructType).f ?? new Map<string, Field>())]
    let n = 0
    for (const l of x.list!) {
      if (typeof l.to[0] === 'string') n = all.findIndex(([k]) => k === l.to[0])
      const f = all[n]?.[1]
      n++
      if (!f) continue
      if (f.w !== undefined) { const v = this.sub(l.v.e ?? l.v.list![0].v.e!).assign(); yield (at, b = 0) => this.m.putBits(at + o + f.o, f, v.v(b)) }
      else yield* this.fill(f.t, l.to.length > 1 ? { list: [{ to: l.to.slice(1), v: l.v }] } : l.v, o + f.o)
    }
  }
  private whole(x: Init, t: CType): boolean { try { const v = this.sub(x.e!).assign().t; return v.k === t.k || x.e![0][0] === '"' } catch { return false } }

  /* --------------------------------------------------------- functions */

  func(f: Func): Run {
    this.rt = f.t.ret
    this.locals = [new Map()]
    f.ps = f.t.ps.map((p) => { const o = this.slot(p.t); this.locals[0].set(p.name, { o, t: p.t }); return { o, t: p.t } })
    const body = this.block()
    f.size = (this.size + 15) & -8
    const m = this.m
    return (at) => { m.answer(0); body(at); return 0 }
  }
  private slot(t: CType): number { let p: Parser = this; while (p.up) p = p.up; const a = Math.max(4, alignOf(t)); p.size = Math.ceil(p.size / a) * a; const o = p.size; p.size += Math.max(4, sizeOf(t)); return o }
  private local(n: string) { for (let i = this.locals.length - 1; i >= 0; i--) { const l = this.locals[i].get(n); if (l) return l } return undefined }
  private block(): Run {
    this.locals.push(new Map())
    const out: Run[] = []
    while (!this.done) { const s = this.statement(); if (s) out.push(s) }
    this.locals.pop()
    return sequence(out)
  }
  private scoped(t: Tok[]): Run { const p = this.sub(t); return p.block() }
  private statement(): Run | null {
    const m = this.m, x = this.t[this.i]
    if (this.eat(';')) return null
    if (x === '[' && this.t[this.i + 1] === '[') { this.inside(); return null }
    if (x === '{') return this.scoped(this.inside())
    if (x === '__attribute__' || x === 'asm' || x === '__asm__') { this.attributes(); this.eat(';'); return null }
    switch (x) {
      case 'if': {
        this.i++
        const c = this.sub(this.inside()).expr().v, a = this.statement() ?? nothing
        if (!this.eat('else')) return (f) => (c(f) ? a(f) : NEXT)
        const b = this.statement() ?? nothing
        return (f) => (c(f) ? a(f) : b(f))
      }
      case 'while': {
        this.i++
        const c = this.sub(this.inside()).expr().v, b = this.statement() ?? nothing
        return (f) => { while (c(f)) { m.spend(); const r = b(f); if (r === BREAK) break; if (r === RETURN) return r } return NEXT }
      }
      case 'do': {
        this.i++
        const b = this.statement() ?? nothing
        this.need('while')
        const c = this.sub(this.inside()).expr().v
        this.eat(';')
        return (f) => { do { m.spend(); const r = b(f); if (r === BREAK) break; if (r === RETURN) return r } while (c(f)); return NEXT }
      }
      case 'for': {
        this.i++
        const p = this.sub(this.inside())
        this.locals.push(new Map())
        const a = p.is(';') ? (p.i++, nothing) : (p.startsType() ? p.declaration() : ((): Run => { const e = p.expr().v; p.need(';'); return (f) => (e(f), NEXT) })()) ?? nothing
        const c = p.is(';') ? () => 1 : p.expr().v
        p.need(';')
        const n = p.done ? () => 0 : p.expr().v
        const b = this.statement() ?? nothing
        this.locals.pop()
        return (f) => { a(f); while (c(f)) { m.spend(); const r = b(f); if (r === BREAK) break; if (r === RETURN) return r; n(f) } return NEXT }
      }
      case 'switch': {
        this.i++
        const v = this.sub(this.inside()).expr().v
        const p = this.sub(this.inside()), steps: Run[] = [], cases: { lo: number; hi: number; to: number }[] = []
        let other = -1
        this.locals.push(new Map())
        while (!p.done) {
          if (p.eat('case')) { const lo = p.fixed(), hi = p.eat('...') ? p.fixed() : lo; p.need(':'); cases.push({ lo, hi, to: steps.length }); continue }
          if (p.is('default') && p.t[p.i + 1] === ':') { p.i += 2; other = steps.length; continue }
          const s = p.statement(); if (s) steps.push(s)
        }
        this.locals.pop()
        return (f) => {
          const n = v(f) | 0, hit = cases.find((k) => n >= (k.lo | 0) && n <= (k.hi | 0)), from = hit ? hit.to : other
          if (from >= 0) for (let i = from; i < steps.length; i++) { const r = steps[i](f); if (r === BREAK) return NEXT; if (r) return r }
          return NEXT
        }
      }
      case 'break': this.i++; this.eat(';'); return () => BREAK
      case 'continue': this.i++; this.eat(';'); return () => AGAIN
      case 'return': {
        this.i++
        if (this.eat(';')) return () => RETURN
        const e = this.expr(), c = this.rt.k === 'v' ? e.v : this.convert(e, this.rt)
        this.need(';')
        return (f) => { const v = c(f); m.answer(v); return RETURN }
      }
      case 'goto': this.fail('goto')
    }
    if (this.startsType() && this.t[this.i + 1] !== ':') return this.declaration()
    if (isName(x) && this.t[this.i + 1] === ':' && x !== 'default') { this.i += 2; return null }
    const e = this.expr().v
    if (!this.done) this.need(';')
    return (f) => (e(f), NEXT)
  }
  private declaration(): Run | null {
    const s = this.spec(), out: Run[] = [], m = this.m
    if (this.eat(';')) return null
    do {
      const d = this.declarator(s.t)
      this.attributes()
      if (s.typedef) { m.setType(d.name, d.t); continue }
      if (d.t.k === 'f') { m.declare(d.name, d.t); continue }
      const has = this.eat('=')
      if (s.still || s.far) { const g: Global = { name: d.name, t: d.t, init: has ? this.upTo() : undefined, unit: this.unit, fixed: s.fixed, addr: 0 }; if (s.still) this.locals[this.locals.length - 1].set(d.name, g); continue }
      if (!has) { this.locals[this.locals.length - 1].set(d.name, { o: this.slot(d.t), t: d.t }); continue }
      const tree = this.init()
      let t: CType = d.t as CType
      if (t.k === 'v') t = decay(this.sub(tree.e!).assign().t)
      if (t.k === 'a' && t.n < 0) t = { ...t, n: this.countOf(tree, t.of) }
      const o = this.slot(t)
      if (t.k !== 'a' && t.k !== 's') this.locals[this.locals.length - 1].set(d.name, { o, t })
      const puts = [...this.fill(t, tree, o)], n = sizeOf(t), wipe = !!tree.list
      this.locals[this.locals.length - 1].set(d.name, { o, t })
      out.push((f) => { if (wipe) m.U8.fill(0, f + o, f + o + n); for (const p of puts) p(f, f); return NEXT })
    } while (this.eat(','))
    if (!this.done) this.need(';')
    return out.length ? sequence(out) : null
  }

  /* ------------------------------------------------------- expressions */

  private convert(v: Val, to: CType): Run {
    if (to.k === 's' || to.k === 'v') return v.v
    if (v.t.k === 'd' && to.k !== 'd') { const g = v.v, c = fit(to)!; return (f) => c(Math.trunc(g(f))) }
    const c = fit(to)
    if (!c || (v.t.k === to.k && v.t.k === 'i' && to.k === 'i' && v.t.n === to.n && v.t.s === to.s)) return v.v
    const g = v.v
    return (f) => c(g(f))
  }
  expr(): Val { let a = this.assign(); while (this.eat(',')) { const x = a.v, b = this.assign(); a = { t: b.t, v: (f) => (x(f), b.v(f)) } } return a }
  private set(l: Val, make: Run, t: CType): Val {
    const m = this.m, at = l.at ?? this.fail('Can’t assign to this')
    if (l.field?.w !== undefined) { const d = l.field; return { t: l.t, v: (f) => { const a = at(f), v = make(f); m.putBits(a, d, v); return m.bits(a, d) } } }
    const put = m.storer(t), c = fit(t)
    if (t.k === 's') return { t, v: (f) => { const v = make(f), a = at(f); put(a, v); return a }, at }
    return { t: l.t, v: (f) => { const a = at(f), v = c ? c(make(f)) : make(f); put(a, v); return v } }
  }
  assign(): Val {
    const l = this.ternary(), op = this.t[this.i]
    if (op === '=') { this.i++; const r = this.assign(); return this.set(l, this.convert(r, l.t), l.t) }
    if (op && op.length > 1 && op.endsWith('=') && !['==', '!=', '<=', '>='].includes(op)) {
      this.i++
      const r = this.assign(), at = l.at ?? this.fail('Can’t assign to this')
      // The place is worked out once, then read and written.
      let held = 0
      const now: Val = { t: l.t, at: () => held, field: l.field, v: this.read({ t: l.t, at: () => held, field: l.field }) }
      const sum = this.binary(op.slice(0, -1), now, r), done = this.set(now, this.convert(sum, l.t), l.t)
      return { t: l.t, v: (f) => { const was = held, a = at(f); held = a; const x = r.v; void x; const v = done.v(f); held = was; return v } }
    }
    return l
  }
  private ternary(): Val {
    const c = this.level(0)
    if (!this.eat('?')) return c
    if (this.eat(':')) { const b = this.ternary(); return { t: c.t, v: (f) => c.v(f) || b.v(f) } }
    const a = this.expr()
    this.need(':')
    const b = this.ternary(), t = a.t.k === 'v' || b.t.k === 'v' ? VOID : a.t.k === 'i' && b.t.k === 'i' ? this.usual(a.t, b.t) : a.t.k === 'i' ? decay(b.t) : decay(a.t), p = t.k === 'v' ? a.v : this.convert(a, t), q = t.k === 'v' ? b.v : this.convert(b, t)
    return { t, v: (f) => (c.v(f) ? p(f) : q(f)), ...(t.k === 's' && a.at && b.at ? { at: (f: number) => (c.v(f) ? a.at!(f) : b.at!(f)) } : {}) }
  }
  private usual(a: CType, b: CType): CType { return a.k === 'd' || b.k === 'd' ? REAL : unsigned(a) || unsigned(b) ? UINT : INT }
  private level(n: number): Val {
    if (n === OPS.length) return this.unary()
    let a = this.level(n + 1)
    while (LEVEL.get(this.t[this.i]) === n) { const op = this.t[this.i++]; a = this.binary(op, a, this.level(n + 1)) }
    return a
  }
  private binary(op: string, a: Val, b: Val): Val {
    const x = a.v, y = b.v
    if (op === '&&') return { t: INT, v: (f) => (x(f) && y(f) ? 1 : 0) }
    if (op === '||') return { t: INT, v: (f) => (x(f) || y(f) ? 1 : 0) }
    const at = decay(a.t), bt = decay(b.t)
    if (op === '+' || op === '-') {
      if (at.k === 'p' && bt.k === 'p') { const n = sizeOf(at.to) || 1; return { t: INT, v: (f) => ((x(f) - y(f)) / n) | 0 } }
      if (at.k === 'p') { const n = sizeOf(at.to); return { t: at, v: op === '+' ? (f) => (x(f) + y(f) * n) >>> 0 : (f) => (x(f) - y(f) * n) >>> 0 } }
      if (bt.k === 'p') { const n = sizeOf(bt.to); return { t: bt, v: (f) => (x(f) * n + y(f)) >>> 0 } }
    }
    const t = this.usual(at, bt), big = t.k === 'i' && !t.s, l = t.k === 'd' ? x : big ? (f: number) => x(f) >>> 0 : x, r = t.k === 'd' ? y : big ? (f: number) => y(f) >>> 0 : y
    switch (op) {
      case '==': return { t: INT, v: (f) => (l(f) === r(f) ? 1 : 0) }
      case '!=': return { t: INT, v: (f) => (l(f) !== r(f) ? 1 : 0) }
      case '<': return { t: INT, v: (f) => (l(f) < r(f) ? 1 : 0) }
      case '>': return { t: INT, v: (f) => (l(f) > r(f) ? 1 : 0) }
      case '<=': return { t: INT, v: (f) => (l(f) <= r(f) ? 1 : 0) }
      case '>=': return { t: INT, v: (f) => (l(f) >= r(f) ? 1 : 0) }
    }
    if (t.k === 'd') return { t, v: op === '+' ? (f) => l(f) + r(f) : op === '-' ? (f) => l(f) - r(f) : op === '*' ? (f) => l(f) * r(f) : (f) => l(f) / (r(f) || 1) }
    if (op === '<<' || op === '>>') { const u = unsigned(at); return { t: u ? UINT : INT, v: op === '<<' ? (u ? (f) => (y(f) > 31 ? 0 : (x(f) << y(f)) >>> 0) : (f) => (y(f) > 31 ? 0 : x(f) << y(f))) : u ? (f) => (y(f) > 31 ? 0 : x(f) >>> y(f)) : (f) => x(f) >> Math.min(31, y(f)) } }
    const make: Record<string, Run> = { '+': (f) => l(f) + r(f), '-': (f) => l(f) - r(f), '*': (f) => Math.imul(l(f), r(f)), '&': (f) => l(f) & r(f), '|': (f) => l(f) | r(f), '^': (f) => l(f) ^ r(f), '/': (f) => { const d = r(f); return d ? Math.trunc(l(f) / d) : 0 }, '%': (f) => { const d = r(f); return d ? l(f) % d : 0 } }
    const g = make[op] ?? this.fail(`Unknown operator ${op}`)
    return { t, v: big ? (f) => g(f) >>> 0 : (f) => g(f) | 0 }
  }
  /** Reads what's at a place. */
  private read(l: { t: CType; at: Run; field?: Field }): Run {
    const m = this.m, at = l.at
    if (l.field?.w !== undefined) { const d = l.field; return (f) => m.bits(at(f), d) }
    if (l.t.k === 'a' || l.t.k === 's' || l.t.k === 'f' || l.t.k === 'v') return at
    const g = m.loader(l.t)
    return (f) => g(at(f))
  }
  private place(t: CType, at: Run, field?: Field): Val {
    // A few bits of an unsigned number count as a signed one in sums.
    if (field?.w !== undefined && field.w < 32 && t.k === 'i') t = INT
    return { t, at, field, v: this.read({ t, at, field }) }
  }
  private unary(): Val {
    const x = this.t[this.i]
    switch (x) {
      case '!': { this.i++; const a = this.unary().v; return { t: INT, v: (f) => (a(f) ? 0 : 1) } }
      case '~': { this.i++; const a = this.unary(), u = unsigned(a.t), g = a.v; return { t: u ? UINT : INT, v: u ? (f) => ~g(f) >>> 0 : (f) => ~g(f) } }
      case '+': this.i++; return this.unary()
      case '-': { this.i++; const a = this.unary(), g = a.v; if (a.t.k === 'd') return { t: REAL, v: (f) => -g(f) }; const u = unsigned(a.t); return { t: u ? UINT : INT, v: u ? (f) => -g(f) >>> 0 : (f) => -g(f) | 0 } }
      case '*': { this.i++; const a = this.unary(), t = decay(a.t); if (t.k !== 'p') this.fail('Not a pointer'); if (t.to.k === 'f') return a; return this.place(t.to, a.v) }
      case '&': { this.i++; const a = this.unary(); if (a.t.k === 'f') return { t: ptr(a.t), v: a.v }; return { t: ptr(a.t), v: a.at ?? this.fail('No address') } }
      case '++': case '--': { this.i++; const a = this.unary(), at = a.at ?? this.fail('Can’t change this'); let held = 0; const now = this.place(a.t, () => held, a.field), s = this.set(now, this.convert(this.binary(x[0], now, ONE), a.t), a.t).v; return { t: a.t, v: (f) => { held = at(f); return s(f) } } }
      case 'sizeof': case '_Alignof': {
        this.i++
        let t: CType
        if (this.is('(')) { const save = this.i, p = this.sub(this.inside()); if (p.startsType()) t = p.typeName(); else { this.i = save; t = this.unary().t } } else t = this.unary().t
        const n = x === 'sizeof' ? sizeOf(t) : alignOf(t)
        return { t: UINT, v: () => n }
      }
      case '(': {
        const p = this.sub(this.t)
        p.i = this.i + 1
        if (p.startsType()) {
          const t = this.sub(this.inside()).typeName()
          if (this.is('{')) return this.compound(t)
          const a = this.unary(), g = t.k === 'v' ? a.v : this.convert({ t: decay(a.t), v: a.v }, t)
          return { t, v: g }
        }
      }
    }
    return this.postfix()
  }
  private compound(t: CType): Val {
    const tree = this.init()
    if (t.k === 'a' && t.n < 0) t = { ...t, n: this.countOf(tree, t.of) }
    const m = this.m, n = sizeOf(t)
    if (!this.locals.length) { let at = 0; const p = this.sub([]); return this.place(t, () => { if (!at) { at = m.room(n, 4, true); for (const w of p.fill(t, tree, 0)) w(at) } return at }) }
    const o = this.slot(t), puts = [...this.fill(t, tree, o)]
    return this.place(t, (f) => { m.U8.fill(0, f + o, f + o + n); for (const p of puts) p(f, f); return f + o })
  }
  private postfix(): Val {
    let a = this.primary()
    const m = this.m
    for (;;) {
      if (this.is('[')) {
        const p = this.sub(this.inside()).expr(), t = decay(a.t), [base, idx, bt] = t.k === 'p' ? [a.v, p.v, t] : [p.v, a.v, decay(p.t) as CType & { k: 'p' }], n = sizeOf(bt.to)
        a = this.place(bt.to, (f) => (base(f) + idx(f) * n) >>> 0)
      } else if (this.is('.') || this.is('->')) {
        const deep = this.t[this.i++] === '->', name = this.t[this.i++], t = decay(a.t), s = deep ? (t.k === 'p' ? t.to : t) : a.t
        if (s.k !== 's' || !s.f) this.fail(`Not a struct for ${name}`)
        const d = (s as StructType).f!.get(name) ?? this.fail(`No field ${name}`), base = deep ? a.v : (a.at ?? a.v), o = d.o
        a = this.place(d.t, (f) => base(f) + o, d.w !== undefined ? d : undefined)
      } else if (this.is('(')) {
        const args: Val[] = [], p = this.sub(this.inside())
        while (!p.done) { args.push(p.assign()); if (!p.eat(',')) break }
        const t = a.t.k === 'p' ? a.t.to : a.t, fn = t.k === 'f' ? t : null, g = a.v, vs = args.map((x, i) => (fn?.ps[i] ? this.convert(x, fn.ps[i].t) : x.v)), ret = fn?.ret ?? INT, c = ret.k === 'i' ? fit(ret)! : (v: number) => v
        a = { t: ret, v: (f) => { const id = g(f), list = new Array<number>(vs.length); for (let i = 0; i < vs.length; i++) list[i] = vs[i](f); return c(m.invoke(id, list)) } }
      } else if (this.is('++') || this.is('--')) {
        const op = this.t[this.i++][0], at = a.at ?? this.fail('Can’t change this'), old = a
        let held = 0
        const now = this.place(old.t, () => held, old.field), s = this.set(now, this.convert(this.binary(op, now, ONE), old.t), old.t).v
        a = { t: old.t, v: (f) => { held = at(f); const was = now.v(f); s(f); return was } }
      } else return a
    }
  }
  private primary(): Val {
    const x = this.t[this.i++]
    if (x === undefined) this.fail('Ends too soon')
    if (x === '(') {
      this.i--
      const p = this.sub(this.inside())
      if (!p.is('{')) return p.expr()
      // A block that gives its last value.
      const q = p.sub(p.inside()), out: Run[] = []
      let last: Val = { t: VOID, v: () => 0 }
      q.locals.push(new Map())
      while (!q.done) {
        const from = q.i
        if (!q.startsType() && !['{', 'if', 'for', 'while', 'do', 'switch', 'return', ';'].includes(q.t[q.i])) { const e = q.expr(); if (q.eat(';') && q.done) { last = e; break } if (q.done) { last = e; break } out.push((f) => (e.v(f), NEXT)); continue }
        q.i = from
        const s = q.statement(); if (s) out.push(s)
      }
      q.locals.pop()
      const all = sequence(out), v = last.v
      return { t: decay(last.t), v: (f) => { all(f); return v(f) } }
    }
    if (x[0] === '"') { let s = x; while (this.t[this.i]?.[0] === '"') s = s.slice(0, -1) + this.t[this.i++].slice(1); const m = this.m; return { t: ptr(CHAR), v: () => m.word(s) } }
    if (x[0] === "'") { const n = x[1] === '\\' ? ({ n: 10, t: 9, 0: 0, r: 13 } as Record<string, number>)[x[2]] ?? x.charCodeAt(2) : x.charCodeAt(1); return { t: INT, v: () => n } }
    if (/^\d/.test(x)) {
      if (/^\d+\.\d/.test(x) || (/^\d+[fF]$/.test(x))) { const n = parseFloat(x); return { t: REAL, v: () => n } }
      const n = Number(x.replace(/[uUlL]+$/, '')), u = /u/i.test(x) || n > 0x7fffffff, v = u ? n >>> 0 : n | 0
      return { t: u ? UINT : INT, v: () => v }
    }
    if (!isName(x)) this.fail('Unexpected')
    const l = this.local(x), m = this.m
    if (l && 'o' in l) { const o = l.o; return this.place(l.t, (f) => f + o) }
    if (l) { let at = 0; m.place(l); return this.place(l.t, () => (at ||= m.place(l))) }
    const e = m.number(x)
    if (e !== undefined) return { t: INT, v: () => e }
    if (x === '__func__' || x === '__FILE__') return { t: ptr(CHAR), v: () => 0 }
    if (x === '__LINE__') return { t: INT, v: () => 0 }
    if (x === '__builtin_constant_p') { this.inside(); return { t: INT, v: () => 0 } }
    const g = m.find(x, this.unit) ?? (this.is('(') ? null : m.dream(x))
    if (g && 'body' in g) { let id = 0; const t: CType = g.t; return { t, v: () => (id ||= m.symbol(x, this.unit)) } }
    if (g) { if (g.t.k === 'a' && g.t.n < 0) m.place(g as Global); let at = 0; const v = g as Global; return this.place(v.t, () => (at ||= m.place(v))) }
    // Something that isn't in the sources read: a function, as far as anyone can tell.
    let id = 0
    const t = m.knownType(x)
    return { t: t?.k === 'f' ? t : { k: 'f', ret: INT, ps: [] }, v: () => (id ||= m.symbol(x)) }
  }
}
const ONE: Val = { t: INT, v: () => 1 }
const nothing: Run = () => NEXT
const sequence = (s: Run[]): Run => {
  if (s.length === 1) return s[0]
  if (s.length === 2) { const [a, b] = s; return (f) => a(f) || b(f) }
  return (f) => { for (let i = 0; i < s.length; i++) { const r = s[i](f); if (r) return r } return NEXT }
}
