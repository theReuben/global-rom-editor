/** 24×24 item pictures. */
import { oval, limb, poly, Px, ramp, sculpt } from './px'

const ball = (top: string, bottom: string, mark = '#fff4c0') => {
  const p = sculpt(24, 24, [oval(12, 12, 9.4, 9.4, ramp(top))])
  const low = sculpt(24, 24, [oval(12, 12, 9.4, 9.4, ramp(bottom))])
  for (let y = 13; y < 24; y++) for (let x = 0; x < 24; x++) if (low.get(x, y)) p.set(x, y, low.get(x, y))
  p.rect(3, 12, 18, 1, '#403050')
  return p.art(['..#..', '.#o#.', '#ooo#', '.#o#.', '..#..'], { '#': '#403050', o: mark }, 10, 10)
}
const bottle = (c: string, cap: string) => sculpt(24, 24, [poly(ramp(cap), [9, 3], [15, 3], [15, 9], [9, 9]), oval(12, 14.5, 7, 7.4, ramp(c)), oval(12, 16, 3.4, 3, ramp('#ffffff'))])

export function icons(): Record<string, Px> {
  const o: Record<string, Px> = {
    catchball: ball('#f08848', '#f8f4ec'), greatcatch: ball('#5890e0', '#f8f4ec', '#f86868'), ultracatch: ball('#504868', '#f8d858', '#ffffff'),
    potion: bottle('#a878d8', '#f0f0f8'), superpotion: bottle('#f08858', '#f8d860'), hyperpotion: bottle('#e868a0', '#80d0e8'),
    antidote: bottle('#f0d050', '#70a8d8'), paralyzeheal: bottle('#f0f060', '#f09848'), awakening: bottle('#78c8e8', '#f0a0b8'), fullheal: bottle('#80d890', '#f8f8f8'),
    revive: sculpt(24, 24, [poly(ramp('#f8d048'), [12, 1], [21, 9], [12, 23], [3, 9]), poly(ramp('#fff0a0'), [12, 5], [16, 9], [12, 17], [8, 9])]),
    berry: sculpt(24, 24, [oval(12, 14, 7.6, 7.6, ramp('#5890e8')), limb(12, 7, 1.4, 14, 3, 1, ramp('#80604c')), oval(17, 5, 4.4, 2, ramp('#70c060'), -20)]),
    leftovers: sculpt(24, 24, [oval(12, 13, 8, 8, ramp('#e86858')), oval(20, 11, 4.4, 6, ramp('#fcecc0')), limb(11, 6, 1.4, 12, 2, 1, ramp('#80604c'))]),
    repelspray: bottle('#70c8b0', '#e8e8f0').rect(14, 1, 5, 3, '#584860'),
    caverope: sculpt(24, 24, [oval(12, 9, 8, 5, ramp('#c89860')), oval(12, 13, 8.4, 5, ramp('#d8a870')), oval(12, 17, 8, 5, ramp('#c89860')), limb(18, 17, 1.6, 21, 22, 1.2, ramp('#d8a870'))]),
    candy: sculpt(24, 24, [poly(ramp('#f8d860'), [1, 7], [8, 12], [1, 17]), poly(ramp('#f8d860'), [23, 7], [16, 12], [23, 17]), oval(12, 12, 6.4, 6, ramp('#80a8f0'))]),
    rod: sculpt(24, 24, [limb(3, 21, 1.8, 19, 4, 0.9, ramp('#a87848')), oval(7, 17, 2.6, 2.6, ramp('#8890a8'))]).rect(20, 4, 1, 12, '#e8e8f0').rect(19, 16, 3, 3, '#e06060'),
    raft: sculpt(24, 24, [oval(12, 17, 11, 4, ramp('#78b8e8')), ...[3, 8, 13, 18].map((x) => limb(x, 15, 2.2, x + 3, 9, 2.2, ramp('#c08850')))]),
    hatchet: sculpt(24, 24, [limb(6, 21, 1.8, 15, 5, 1.6, ramp('#a87848')), poly(ramp('#b0b8c8'), [13, 2], [22, 5], [21, 13], [15, 10])]),
    letter: new Px(24, 24).box(2, 5, 20, 14, '#fcf8ec', '#584860').rect(11, 11, 3, 3, '#e06060').art(['#................#', '.#..............#.', '..##..........##..', '....##......##....', '......##..##......', '........##........'], { '#': '#b8a898' }, 3, 6),
    key: sculpt(24, 24, [limb(9, 9, 2, 19, 19, 1.8, ramp('#f0c848')), oval(7.5, 7.5, 5.5, 5.5, ramp('#f0c848')), limb(16, 19, 1.4, 19, 16, 1.4, ramp('#f0c848'))]).rect(6, 6, 3, 3, null),
    stone: sculpt(24, 24, [poly(ramp('#78c868'), [7, 4], [17, 3], [22, 12], [15, 21], [5, 19], [2, 10]), poly(ramp('#d0f0a0'), [12, 6], [16, 11], [12, 17], [8, 11])]),
  }
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [`items/${k}.png`, v]))
}
