/** Assembles decomp scripts written with GAS macros, straight into a Machine's memory. */
import { split, tokens, type Cpp, type Tok } from './cpp'
import type { Machine } from './c-machine'

interface Macro { name: string; ps: { name: string; or?: string; rest?: boolean }[]; body: string[] }
const comma = (s: string) => { const out: string[] = []; let d = 0, from = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '(') d++; if (s[i] === ')') d--; if (s[i] === ',' && !d) { out.push(s.slice(from, i).trim()); from = i + 1 } } const last = s.slice(from).trim(); if (last || out.length) out.push(last); return out }
/** Arguments may be set apart by spaces alone, outside brackets. */
const apart = (s: string) => { let d = 0; return s.replace(/[()]|([\w])\s+(?=\w)/g, (x, w?: string) => { if (x === '(') d++; else if (x === ')') d--; else if (!d) return `${w}, `; return x }) }
const SIZE: Record<string, number> = { '.byte': 1, '.2byte': 2, '.4byte': 4, '.hword': 2, '.word': 4 }

/** Macro files first, then the script. Gives each label's address. */
export function assemble(m: Machine, cpp: Cpp, macroText: string, text: string): Map<string, number> {
  const macros = new Map<string, Macro>()
  const lines = (s: string) => s.replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/@.*$/, '').trim())
  let open: Macro | null = null
  // "\@" would look like a comment, so it's renamed first.
  const define = (raw: string) => {
    for (const l of lines(raw.replace(/\\@/g, '\\UNIQUE'))) {
      const d = /^\.macro\s+(\w+)\s*(.*)$/.exec(l)
      if (d) { open = { name: d[1], body: [], ps: d[2].split(d[2].includes(',') ? ',' : /\s+/).map((x) => x.trim()).filter(Boolean).map((x) => { const p = /^(\w+)(?::(\w+))?(?:\s*=\s*(.*))?$/.exec(x); return { name: p?.[1] ?? x, or: p?.[3], rest: p?.[2] === 'vararg' } }) }; continue }
      if (l === '.endm') { if (open) macros.set(open.name, open); open = null; continue }
      if (open && l) open.body.push(l)
    }
  }
  define(macroText)
  const items: { n: number; t: Tok[] }[] = [], labels = new Map<string, number>()
  let at = 0, unique = 0
  const cond: boolean[] = []
  const value = (t: Tok[]) => { try { return m.value(cpp.expand(t).map((x) => (labels.has(x) ? String(labels.get(x)! + base) : x))) } catch { return 0 } }
  let base = 0
  const line = (l: string, deep: number) => {
    const w = /^(\.?\w+)\s*(.*)$/.exec(l)
    if (!w) return
    const [, word, rest] = w
    if (word === '.if' || word === '.ifb' || word === '.ifnb') { cond.push(cond.every(Boolean) && (word === '.if' ? value(tokens(rest)) !== 0 : (rest === '') === (word === '.ifb'))); return }
    if (word === '.else') { cond.push(!cond.pop()); return }
    if (word === '.endif') { cond.pop(); return }
    if (!cond.every(Boolean)) return
    const lab = /^(\.?\w+)::?\s*(.*)$/.exec(l)
    if (lab) { labels.set(lab[1].replace(/^\.L/, 'L__'), at); if (lab[2]) line(lab[2], deep); return }
    const n = SIZE[word]
    if (n) { for (const t of split(tokens(rest.replace(/\.L(\w)/g, 'L__$1')))) { items.push({ n, t }); at += n } return }
    const mac = macros.get(word)
    if (!mac || deep > 20) return
    const given = new Map<string, string>(), args = comma(apart(rest))
    let k = 0
    for (let i = 0; i < args.length; i++) {
      const named = /^(\w+)\s*=(?!=)\s*(.*)$/.exec(args[i])
      if (named && mac.ps.some((p) => p.name === named[1])) { given.set(named[1], named[2]); continue }
      const p = mac.ps[k++]
      if (!p) break
      if (p.rest) { given.set(p.name, args.slice(i).join(', ')); break }
      given.set(p.name, args[i])
    }
    const id = ++unique
    for (const b of mac.body) line(b.replace(/\\(\w+)/g, (all, x: string) => { if (x.startsWith('UNIQUE')) return id + x.slice(6); const p = mac.ps.find((q) => q.name === x); return p ? (given.get(x) || p.or || '') : all }), deep + 1)
  }
  for (const l of lines(text)) if (l && l[0] !== '#') line(l, 0)
  base = m.room(at, 4, true)
  let o = base
  for (const { n, t } of items) { const v = value(t); for (let i = 0; i < n; i++) m.U8[o++] = v >> (i * 8) }
  return new Map([...labels].filter(([k]) => !k.startsWith('L__')).map(([k, v]) => [k, v + base]))
}
