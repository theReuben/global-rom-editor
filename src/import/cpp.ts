/**
 * Enough of a C preprocessor and parser to read data tables from decomp
 * sources. Working from tokens, not patterns, means config switches,
 * macros and ternaries come out the way the real compiler sees them.
 */
export type Tok = string
type Macro = { params: string[] | null; body: Tok[] }

const TOKEN = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_]\w*|\d+\.\d+[fF]?|\d\w*|##|<<=|>>=|<<|>>|<=|>=|==|!=|&&|\|\||->|\+\+|--|[-+*\/%&|^]=|\.\.\.|[^\s]/g
export const tokens = (s: string): Tok[] => s.match(TOKEN) ?? []
const isName = (t: Tok | undefined) => t !== undefined && /^[A-Za-z_]/.test(t)

/** Removes comments (but not inside strings) and joins continued lines. */
export const clean = (s: string) =>
  s.replace(/\r/g, '').replace(/\\\n/g, ' ').replace(/"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : m.startsWith('/*') ? ' ' + m.replace(/[^\n]/g, '') : ''))

export class Cpp {
  macros = new Map<string, Macro>()
  /** Finds an included file; without it, includes are skipped. A file is read again only if it has no guard of its own. */
  include?: (name: string) => string | null
  /** Told about each name as it's defined. */
  defined?: (name: string) => void
  define(name: string, body = '1') { this.macros.set(name, { params: null, body: tokens(body) }) }

  /** Runs one file and returns its tokens with macros applied. */
  run(source: string): Tok[] {
    const out: Tok[] = []
    let pending: Tok[] = []
    const flush = () => { if (pending.length) for (const t of this.expand(pending)) out.push(t); pending = [] }
    // Each level: are we inside a live branch, and has one been taken?
    const stack: { live: boolean; taken: boolean; outer: boolean }[] = []
    const live = () => !stack.length || stack[stack.length - 1].live
    for (const line of clean(source).split('\n')) {
      const d = /^\s*#\s*(\w+)\s*(.*)$/.exec(line)
      if (!d) { if (live()) for (const t of tokens(line)) pending.push(t); continue }
      const [, word, rest] = d
      const top = stack[stack.length - 1]
      if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
        const outer = live()
        const ok = outer && (word === 'if' ? this.test(rest) : this.macros.has(rest.trim()) === (word === 'ifdef'))
        stack.push({ live: ok, taken: ok, outer })
      } else if (word === 'elif') { if (top) { const ok = top.outer && !top.taken && this.test(rest); top.live = ok; top.taken ||= ok } }
      else if (word === 'else') { if (top) { top.live = top.outer && !top.taken; top.taken = true } }
      else if (word === 'endif') stack.pop()
      else if (live() && word === 'define') {
        const m = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(rest)
        if (!m) continue
        if (this.macros.has(m[1])) flush()
        this.defined?.(m[1])
        this.macros.set(m[1], { params: m[2] === undefined ? null : m[3].split(',').map((s) => s.trim()).filter(Boolean), body: tokens(m[4]) })
      } else if (live() && word === 'include' && this.include) {
        const inner = this.include(/["<]([^">]+)[">]/.exec(rest)?.[1] ?? '')
        if (inner !== null) { flush(); for (const t of this.run(inner)) out.push(t) }
      } else if (live() && word === 'undef') { flush(); this.macros.delete(rest.trim()) }
    }
    flush()
    return out
  }
  private test(expr: string): boolean {
    const t = tokens(expr.replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, n) => (this.macros.has(n) ? '1' : '0')))
    return this.number(t) !== 0
  }

  expand(input: Tok[], hidden: ReadonlySet<string> = new Set()): Tok[] {
    const out: Tok[] = []
    for (let i = 0; i < input.length; i++) {
      const t = input[i], m = isName(t) && !hidden.has(t) ? this.macros.get(t) : undefined
      if (!m) { out.push(t); continue }
      let body = m.body
      if (m.params) {
        if (input[i + 1] !== '(') { out.push(t); continue }
        const end = closing(input, i + 1), args = split(input.slice(i + 2, end))
        const ready = new Map<string, Tok[]>()
        const raw = (n: string) => (n === '__VA_ARGS__' ? (m.params!.includes('...') ? join(args.slice(m.params!.indexOf('...'))) : null) : m.params!.includes(n) ? (args[m.params!.indexOf(n)] ?? []) : null)
        // What's handed over is worked out first, except next to # and ##.
        const at = (n: string) => { let r = ready.get(n); if (!r) { const a = raw(n); if (!a) return null; r = this.expand(a, hidden); ready.set(n, r) } return r }
        const made: Tok[] = []
        for (let o = body.indexOf('__VA_OPT__'); o >= 0; o = body.indexOf('__VA_OPT__')) { const e = closing(body, o + 1); body = [...body.slice(0, o), ...(raw('__VA_ARGS__')?.length ? body.slice(o + 2, e) : []), ...body.slice(e + 1)] }
        body.forEach((b, k) => {
          if (b === '##' || (b === '#' && raw(body[k + 1] ?? ''))) return
          if (body[k - 1] === '#' && raw(b)) { made.push(JSON.stringify(raw(b)!.join(' '))); return }
          const pasted = body[k - 1] === '##' || body[k + 1] === '##', a = (pasted ? raw(b) : at(b)) ?? [b]
          if (body[k - 1] === '##' && made.length && a.length && !(b === '__VA_ARGS__' && made[made.length - 1] === ',')) { made[made.length - 1] += a[0]; made.push(...a.slice(1)) } else if (b === '__VA_ARGS__' && !a.length && body[k - 1] === '##' && made[made.length - 1] === ',') made.pop(); else made.push(...a)
        })
        body = made
        i = end
      }
      for (const x of this.expand(body, new Set([...hidden, t]))) out.push(x)
    }
    return out
  }

  /** Follows ternaries and outer brackets down to the part that applies. */
  resolve(t: Tok[]): Tok[] {
    while (t[0] === '(' && closing(t, 0) === t.length - 1) t = t.slice(1, -1)
    let depth = 0
    for (let i = 0; i < t.length; i++) {
      if ('([{'.includes(t[i])) depth++
      else if (')]}'.includes(t[i])) depth--
      else if (t[i] === '?' && !depth) {
        let nest = 0, d = 0
        for (let j = i + 1; j < t.length; j++) {
          if ('([{'.includes(t[j])) d++
          else if (')]}'.includes(t[j])) d--
          else if (d) continue
          else if (t[j] === '?') nest++
          else if (t[j] === ':' && nest-- === 0) return this.resolve(this.number(t.slice(0, i)) ? t.slice(i + 1, j) : t.slice(j + 1))
        }
      }
    }
    return t
  }

  /** Works out a constant expression; names it doesn't know count as 0, like the preprocessor. */
  number(t: Tok[]): number {
    t = this.resolve(this.expand(t))
    let i = 0
    const LEVELS: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']]
    const OPS: Record<string, (a: number, b: number) => number> = {
      '||': (a, b) => Number(!!a || !!b), '&&': (a, b) => Number(!!a && !!b), '|': (a, b) => a | b, '^': (a, b) => a ^ b, '&': (a, b) => a & b, '==': (a, b) => Number(a === b), '!=': (a, b) => Number(a !== b),
      '<': (a, b) => Number(a < b), '>': (a, b) => Number(a > b), '<=': (a, b) => Number(a <= b), '>=': (a, b) => Number(a >= b), '<<': (a, b) => a << b, '>>': (a, b) => a >> b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : 0), '%': (a, b) => (b ? a % b : 0),
    }
    const unary = (): number => {
      const x = t[i++]
      if (x === '!') return Number(!unary())
      if (x === '-') return -unary()
      if (x === '+') return unary()
      if (x === '~') return ~unary()
      if (x === '(') { const end = closing(t, i - 1), v = this.number(t.slice(i, end)); i = end + 1; return v }
      if (isName(x)) { if (t[i] === '(') i = closing(t, i) + 1; return 0 }
      return Number((x ?? '0').replace(/^(0[xX][0-9a-fA-F]+|[\d.]+)[uUlLfF]*$/, '$1')) || 0
    }
    const level = (n: number): number => { if (n === LEVELS.length) return unary(); let a = level(n + 1); while (LEVELS[n].includes(t[i])) { const op = t[i++]; a = OPS[op](a, level(n + 1)) } return a }
    return level(0)
  }
  /** The single name an expression settles on, e.g. TYPE_FAIRY. */
  name(t: Tok[] | undefined): string { const r = t ? this.resolve(t) : []; return isName(r[0]) ? r[0] : '' }
  /** All string pieces joined, with C escapes undone. */
  text(t: Tok[] | undefined): string { return t ? this.resolve(t).filter((x) => x[0] === '"').map((x) => x.slice(1, -1)).join('').replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 'l' || c === 'p' ? '\n' : c)) : '' }
}

export function closing(t: Tok[], open: number): number {
  let d = 0
  for (let i = open; i < t.length; i++) { if (t[i] === '(' || t[i] === '{' || t[i] === '[') d++; else if ((t[i] === ')' || t[i] === '}' || t[i] === ']') && --d === 0) return i }
  return t.length
}
/** Splits at commas that aren't inside brackets. */
export function split(t: Tok[]): Tok[][] {
  const out: Tok[][] = []
  let cur: Tok[] = [], d = 0
  for (const x of t) { if (x === ',' && !d) { out.push(cur); cur = []; continue } if (x === '(' || x === '{' || x === '[') d++; if (x === ')' || x === '}' || x === ']') d--; cur.push(x) }
  if (cur.length || out.length) out.push(cur)
  return out
}
const join = (a: Tok[][]) => a.flatMap((x, i) => (i ? [',', ...x] : x))
/** `FOO(a, b)` or `{a, b}` → its parts. */
export function parts(t: Tok[] | undefined): Tok[][] {
  if (!t) return []
  const at = t.findIndex((x) => x === '(' || x === '{')
  return at < 0 ? [] : split(t.slice(at + 1, closing(t, at))).filter((x) => x.length)
}

/** Every `[KEY] = value` in the tokens, whatever surrounds them. */
export function* entries(t: Tok[]): Generator<[string, Tok[]]> {
  for (let i = 0; i + 4 < t.length; i++) {
    if (t[i] !== '[' || !isName(t[i + 1]) || t[i + 2] !== ']' || t[i + 3] !== '=') continue
    const start = i + 4
    let end = start, d = 0
    for (; end < t.length; end++) { const x = t[end]; if (x === ',' && !d) break; if (x === '(' || x === '{' || x === '[') d++; if ((x === ')' || x === '}' || x === ']') && --d < 0) break }
    yield [t[i + 1], t.slice(start, end)]
    i = end
  }
}
/** `{ .a = 1, .b = {…} }` → fields, ignoring helper macros between them. */
export function fields(t: Tok[]): Map<string, Tok[]> {
  const out = new Map<string, Tok[]>()
  const open = t.indexOf('{')
  if (open < 0) return out
  const end = closing(t, open)
  let d = 0
  for (let i = open + 1; i < end; i++) {
    if (!d && t[i] === '.' && isName(t[i + 1]) && t[i + 2] === '=') {
      let j = i + 3, n = 0
      for (; j < end; j++) { if (t[j] === ',' && !n) break; if ('({['.includes(t[j])) n++; if (')}]'.includes(t[j])) n-- }
      out.set(t[i + 1], t.slice(i + 3, j))
      i = j
    } else if ('({['.includes(t[i])) d++
    else if (')}]'.includes(t[i])) d--
  }
  return out
}
/** Values of an enum, by name. */
export function enumValues(c: Cpp, t: Tok[], into = new Map<string, number>()): Map<string, number> {
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== 'enum') continue
    const open = t.indexOf('{', i)
    if (open < 0) break
    const end = closing(t, open)
    let n = 0
    for (const e of split(t.slice(open + 1, end))) {
      const name = e.find((x) => isName(x) && x !== '__attribute__')
      if (!name) continue
      const eq = e.indexOf('=')
      if (eq >= 0) { const v = e.slice(eq + 1); n = v.length === 1 && into.has(v[0]) ? into.get(v[0])! : c.number(v.map((x) => (into.has(x) ? String(into.get(x)) : x))) }
      into.set(name, n++)
    }
    i = end
  }
  return into
}
