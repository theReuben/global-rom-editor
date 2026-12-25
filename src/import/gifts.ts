/** Presents are given once: a story switch remembers, and people say something else after. */
import { walkBlocks, type Block } from '../engine/project'

/** The same script with some blocks taken out, however deep they are. */
export const without = (list: Block[], drop: (b: Block) => boolean): Block[] => list.flatMap((b): Block[] => (drop(b) ? [] : b.t === 'ask' ? [{ ...b, yes: without(b.yes, drop), no: without(b.no, drop) }] : b.t === 'if' ? [{ ...b, then: without(b.then, drop), else: without(b.else, drop) }] : [b]))

/** `first` is what happens the first time, `after` what the game does once its own flags are set. */
export function once(first: Block[], after: () => Block[], id: string, who: string, switches: Record<string, string>): Block[] {
  if (![...walkBlocks(first)].some((b) => b.t === 'giveItem')) return first
  switches[id] = `Got ${who}'s present`
  const marked = (list: Block[]): Block[] => {
    const last = list.map((b) => b.t).lastIndexOf('giveItem')
    return list.flatMap((b, i): Block[] => [b.t === 'ask' ? { ...b, yes: marked(b.yes), no: marked(b.no) } : b, ...(i === last ? [{ t: 'switch', id, on: true } as const] : [])])
  }
  return [{ t: 'if', cond: { kind: 'switch', id }, then: without(after(), (b) => b.t === 'giveItem' || b.t === 'switch'), else: marked(first) }]
}
