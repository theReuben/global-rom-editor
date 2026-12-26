/** Follows an event in a ROM the way the game would the first time, and turns it into blocks. */
import type { Block } from '../engine/project'
import { ptr, u16, u32, words } from './rom-bytes'

export interface Fight { trainer: number; before: string; defeat: string }
export interface Told { blocks: Block[]; fight?: Fight; found?: { item: number; qty: number }; flags: number[] }
interface Command { name: string; args: number[]; at: number; next: number }

const VAR_RESULT = 0x800d
export class RomScripts {
  private sizes: ({ name: string; args: number[] } | null)[]
  /** What each kind of trainer battle carries, from the trainerbattle macro. */
  private static POINTERS: Record<number, number> = { 0: 2, 1: 3, 2: 3, 3: 1, 4: 3, 5: 2, 6: 4, 7: 3, 8: 4, 9: 2, 10: 2, 11: 2, 12: 2 }
  constructor(private readonly b: Uint8Array, commands: string[], private readonly flags: Set<number>, private readonly item: (id: number) => string, private readonly received = -1) {
    this.sizes = commands.map((c) => { const [name, ...a] = c.split(' '); return name ? { name, args: a[0] === '?' ? [] : a.map(Number) } : null })
  }
  private read(at: number): Command | null {
    const c = this.sizes[this.b[at]]
    if (!c || at < 0) return null
    if (c.name === 'trainerbattle' && !c.args.length) {
      const kind = this.b[at + 1], n = RomScripts.POINTERS[kind]
      if (!n) return null
      return { name: c.name, args: [kind, u16(this.b, at + 2), ...Array.from({ length: n }, (_, i) => u32(this.b, at + 6 + i * 4))], at, next: at + 6 + n * 4 }
    }
    let o = at + 1
    const args = c.args.map((n) => { const v = n === 1 ? this.b[o] : n === 2 ? u16(this.b, o) : u32(this.b, o); o += n; return v })
    return o <= this.b.length ? { name: c.name, args, at, next: o } : null
  }
  private to = (v: number) => (v >= 0x08000000 && v < 0x08000000 + this.b.length ? v - 0x08000000 : null)
  private text(v: number, sign = false): string { const p = this.to(v); return p === null ? '' : (words(this.b, p, sign) ?? '') }

  /** `also` are flags to take as set, for what happens a second time. */
  play(start: number, also: number[] = []): Told {
    const out: Told = { blocks: [], flags: [] }
    let budget = 400, loaded = 0
    const vars = new Map<number, number>()
    // How the last comparison came out: 0 less, 1 equal, 2 more, or not known.
    let last: number | null = null
    const holds = (how: number) => last !== null && [last === 0, last === 1, last === 2, last <= 1, last >= 1, last !== 1][how] === true
    const known = (v: number) => (v < 0x4000 ? v : (vars.get(v) ?? (v >= 0x4010 && v < 0x8000 ? 0 : null)))
    const order = (a: number | null, b: number | null) => (a === null || b === null ? null : a < b ? 0 : a === b ? 1 : 2)
    const walk = (at: number | null, depth: number): Block[] => {
      const list: Block[] = []
      while (at !== null && depth < 9 && budget-- > 0) {
        const c = this.read(at)
        if (!c) return list
        const [a, b2] = c.args
        at = c.next
        const say = (sign = false) => { const text = this.text(loaded, sign); if (text) list.push({ t: 'say', text }) }
        switch (c.name) {
          case 'end': case 'return': case 'multichoice': case 'multichoicedefault': case 'multichoicegrid': case 'dynmultichoice': case 'yesnobox': case 'warp': case 'warpsilent': case 'warpdoor': case 'warphole': case 'warpteleport': case 'gotostd': case 'gotonative': return list
          case 'goto': return [...list, ...walk(this.to(a), depth + 1)]
          case 'call': list.push(...walk(this.to(a), depth + 1)); break
          case 'setvar': vars.set(a, b2); break
          case 'copyvar': case 'setorcopyvar': { const v = b2 >= 0x4000 && c.name === 'copyvar' ? known(b2) : b2 < 0x4000 ? b2 : known(b2); if (v === null) vars.delete(a); else vars.set(a, v); break }
          case 'addvar': case 'subvar': { const v = known(a); if (v !== null) vars.set(a, c.name === 'addvar' ? v + b2 : v - b2); break }
          case 'special': if (!a) list.push({ t: 'heal' }); break // the first is always "heal everyone"
          case 'specialvar': vars.delete(a); break
          case 'checkflag': last = this.flags.has(a) || also.includes(a) ? 1 : 0; break
          case 'setflag': out.flags.push(a); break
          case 'checktrainerflag': last = 0; break
          case 'compare_var_to_value': last = order(known(a), b2); break
          case 'compare_var_to_var': last = order(known(a), known(b2)); break
          case 'checkitem': case 'checkitemspace': case 'checkpartymove': case 'checkplayergender': case 'random': case 'checkmoney': case 'checkcoins': case 'getpartysize': vars.delete(VAR_RESULT); break
          case 'goto_if': if (holds(a)) return [...list, ...walk(this.to(b2), depth + 1)]; break
          case 'call_if': if (holds(a)) list.push(...walk(this.to(b2), depth + 1)); break
          case 'loadword': if (a === 0) loaded = b2; break
          case 'message': if (this.to(a) !== null) { loaded = a; say() } else if (!a) say(); break
          case 'pokemart': {
            const items: string[] = []
            for (let p = this.to(a); p !== null && u16(this.b, p) && items.length < 40; p += 2) { const i = this.item(u16(this.b, p)); if (i) items.push(i) }
            if (items.length) list.push({ t: 'shop', items })
            break
          }
          case 'trainerbattle': {
            // The expansion gives every kind the same shape.
            const wide = c.args.length > 10, kind = wide ? -1 : a, trainer = wide ? c.args[2] : b2, quiet = kind === 3, t = (wide ? c.args.slice(3, 5) : c.args.slice(2)).map((v) => this.text(v))
            if (out.fight) return list
            out.fight = { trainer, before: quiet ? '' : (t[0] ?? ''), defeat: (quiet ? t[0] : t[1]) ?? '' }
            list.length = 0
            // What's said when you come back later follows; a script of its own is for just after.
            break
          }
          case 'callstd': {
            if (a === 1) { const item = known(0x8000), qty = known(0x8001); if (item) out.found ??= { item, qty: qty || 1 }; break }
            if (a === 0 || a === this.received) { const i = this.item(known(0x8000) ?? 0); if (i) list.push({ t: 'giveItem', item: i, qty: known(0x8001) || 1 }); break }
            if (a !== 5) { if (a === 2 || a === 3 || a === 4 || a === 6) say(a === 3); break }
            const text = this.text(loaded)
            if (!text) return list
            // The answer decides what follows: 1 is yes.
            const look = this.read(at), jump = look && this.read(look.next)
            if (look?.name === 'compare_var_to_value' && look.args[0] === VAR_RESULT && jump?.name === 'goto_if') {
              const keep = new Map(vars), there = walk(this.to(jump.args[1]), depth + 1)
              vars.clear(); keep.forEach((v, k) => vars.set(k, v))
              const here = walk(jump.next, depth + 1), yes = jump.args[0] === 1 ? look.args[1] === 1 : jump.args[0] === 5 && look.args[1] === 0
              return [...list, { t: 'ask', text, yes: yes ? there : here, no: yes ? here : there }]
            }
            const rest = walk(at, depth + 1)
            return [...list, { t: 'ask', text, yes: rest, no: [] }]
          }
        }
      }
      return list
    }
    out.blocks = walk(start, 0).slice(0, 40)
    return out
  }
}
export { ptr }
