/** The starter pack's original creatures, front and back, plain and shiny. */
import { limb, oval, poly, Px, ramp, sculpt, type Ramp, type Shape } from './px'

type Pal = Record<string, Ramp>
interface Creature { id: string; colors: Record<string, string>; shiny: Record<string, string>; front: (c: Pal) => Shape[]; back: (c: Pal) => Shape[]; face: (p: Px) => void; marks?: (p: Px) => void }

const DARK = '#282038'
const eye = (p: Px, x: number, y: number, h = 5, iris = '#784830') => {
  p.rect(x, y, 4, h, DARK).rect(x + 1, y + h - 3, 2, 2, iris).rect(x, y, 2, 2, '#ffffff')
}
const blush = (p: Px, x: number, y: number) => p.rect(x, y, 3, 2, '#f09898')

const LIST: Creature[] = [
  {
    // A mossy hedgehog with a sprout on its head.
    id: 'mossling', colors: { fur: '#e8c890', moss: '#58b060', leaf: '#88d050' }, shiny: { fur: '#f4e4d8', moss: '#d888a8', leaf: '#f4b050' },
    front: (c) => [
      ...[-64, -40, -14, 14, 40, 64].map((a) => limb(32, 38, 9, 32 + Math.sin((a * Math.PI) / 180) * 24, 38 - Math.cos((a * Math.PI) / 180) * 21, 1.5, c.moss)),
      oval(22, 56, 6, 4, c.fur), oval(43, 56, 6, 4, c.fur), oval(32, 40, 20, 17, c.moss), oval(32, 44, 16, 13, c.fur),
      limb(32, 24, 1.5, 32, 15, 1.2, c.leaf), oval(25, 11, 8, 4, c.leaf, 28), oval(40, 10, 8, 4, c.leaf, -28),
    ],
    back: (c) => [
      oval(18, 60, 8, 5, c.fur), oval(46, 60, 8, 5, c.fur), oval(32, 44, 26, 21, c.moss),
      ...[[14, 40], [26, 34], [40, 34], [52, 40], [20, 50], [33, 47], [46, 50]].map(([x, y]) => poly(c.moss, [x - 5, y + 6], [x, y - 9], [x + 5, y + 6])),
      limb(32, 26, 2, 32, 14, 1.5, c.leaf), oval(22, 9, 11, 5, c.leaf, 28), oval(43, 8, 11, 5, c.leaf, -28),
    ],
    face: (p) => { eye(p, 23, 39); eye(p, 38, 39); blush(p, 19, 46); blush(p, 43, 46); p.rect(31, 45, 3, 2, DARK).rect(29, 49, 2, 1, DARK).rect(34, 49, 2, 1, DARK).rect(31, 50, 3, 1, DARK) },
  },
  {
    id: 'bramblore', colors: { fur: '#d8b880', moss: '#388858', leaf: '#78c048', rose: '#e86888' }, shiny: { fur: '#f0dcd0', moss: '#b86090', leaf: '#f0a040', rose: '#68b0f0' },
    front: (c) => [
      ...[-78, -58, -38, -16, 10, 34, 58, 80].map((a) => limb(34, 32, 11, 34 + Math.sin((a * Math.PI) / 180) * 29, 33 - Math.cos((a * Math.PI) / 180) * 28, 1.5, c.moss)),
      oval(48, 57, 7, 5, c.fur), limb(46, 44, 7, 48, 56, 5, c.fur), oval(35, 38, 21, 18, c.moss),
      limb(22, 46, 6, 19, 57, 5, c.fur), oval(17, 59, 7, 4, c.fur), oval(34, 60, 7, 4, c.fur), limb(34, 48, 6, 34, 57, 5, c.fur),
      oval(24, 33, 14, 12, c.fur), oval(17, 37, 7, 5, c.fur), oval(33, 21, 4, 5, c.fur, 20), oval(17, 21, 4, 5, c.fur, -20),
      oval(40, 13, 7, 4, c.leaf, 30), oval(20, 11, 7, 4, c.leaf, -30), oval(30, 12, 7, 7, c.rose), oval(30, 11, 3.5, 3.5, c.rose),
    ],
    back: (c) => [
      ...[-70, -48, -24, 0, 24, 48, 70].map((a) => limb(32, 44, 14, 32 + Math.sin((a * Math.PI) / 180) * 31, 42 - Math.cos((a * Math.PI) / 180) * 32, 2, c.moss)),
      oval(32, 50, 27, 21, c.moss), ...[[14, 48], [28, 42], [43, 42], [21, 57], [36, 54], [51, 53]].map(([x, y]) => poly(c.moss, [x - 5, y + 6], [x + 1, y - 10], [x + 6, y + 6])),
      oval(24, 13, 9, 4, c.leaf, 25), oval(45, 13, 9, 4, c.leaf, -25), oval(34, 13, 8, 8, c.rose), oval(34, 12, 4, 4, c.rose),
    ],
    face: (p) => { eye(p, 16, 28, 5, '#a03848'); eye(p, 27, 28, 5, '#a03848'); p.rect(15, 26, 5, 1, DARK).rect(27, 26, 5, 1, DARK).rect(11, 34, 4, 3, DARK).rect(14, 40, 7, 1, DARK).rect(20, 39, 1, 1, DARK) },
  },
  {
    // A fox kit whose tail tip smoulders.
    id: 'cindkit', colors: { fur: '#f09048', cream: '#fcecc8', flame: '#f8d848', hot: '#f05840' }, shiny: { fur: '#8890b8', cream: '#f0f0fc', flame: '#90e8f8', hot: '#5880e8' },
    front: (c) => [
      limb(44, 50, 5, 54, 34, 6, c.fur), oval(54, 27, 8, 11, c.hot, 12), oval(54, 29, 5, 7, c.flame, 12), poly(c.hot, [49, 22], [55, 8], [60, 23]),
      oval(39, 57, 5, 4, c.fur), oval(33, 49, 12, 10, c.fur), oval(28, 51, 7, 8, c.cream), oval(24, 58, 5, 3.5, c.fur), oval(34, 59, 5, 3.5, c.fur),
      poly(c.fur, [11, 25], [10, 4], [25, 17]), poly(c.fur, [30, 17], [45, 4], [43, 26]), poly(c.cream, [14, 19], [13, 9], [20, 16]), poly(c.cream, [35, 16], [42, 9], [40, 20]),
      oval(27, 29, 17, 14, c.fur), oval(18, 36, 8, 6, c.cream), oval(35, 36, 8, 6, c.cream), oval(26, 36, 9, 6, c.cream),
    ],
    back: (c) => [
      poly(c.fur, [8, 34], [4, 6], [26, 23]), poly(c.fur, [34, 23], [52, 6], [51, 34]), oval(30, 36, 23, 18, c.fur), oval(31, 60, 20, 14, c.fur),
      limb(44, 60, 6, 53, 44, 7, c.fur), oval(54, 33, 9, 13, c.hot, 10), oval(54, 36, 5.5, 8, c.flame, 10), poly(c.hot, [48, 27], [55, 10], [61, 28]),
    ],
    face: (p) => { eye(p, 18, 26, 6, '#c05828'); eye(p, 32, 26, 6, '#c05828'); p.rect(26, 34, 3, 2, DARK).rect(24, 38, 2, 1, DARK).rect(29, 38, 2, 1, DARK).rect(26, 39, 3, 1, DARK) },
  },
  {
    id: 'pyrelynx', colors: { fur: '#e07038', cream: '#fce8c0', flame: '#f8d040', hot: '#e84838' }, shiny: { fur: '#6870a0', cream: '#e8ecfc', flame: '#88e0f8', hot: '#4870e0' },
    front: (c) => [
      limb(46, 44, 5, 57, 30, 4, c.fur), oval(57, 22, 6, 10, c.hot, 8), oval(57, 24, 3.5, 6, c.flame, 8),
      limb(45, 46, 7, 47, 58, 4.5, c.fur), oval(46, 60, 6, 3.4, c.fur), oval(37, 43, 17, 11, c.fur, 8), limb(36, 50, 5, 37, 58, 4.5, c.fur), oval(35, 60, 6, 3.4, c.fur),
      poly(c.hot, [18, 44], [9, 34], [14, 30], [8, 21], [20, 24], [24, 10], [32, 22], [43, 13], [41, 26], [49, 32], [41, 38], [42, 48], [30, 44], [24, 52]),
      limb(24, 48, 6, 23, 58, 4.5, c.fur), oval(21, 60, 6, 3.4, c.fur),
      poly(c.fur, [15, 24], [13, 5], [25, 17]), poly(c.fur, [28, 17], [38, 4], [38, 24]), oval(26, 28, 13, 11.5, c.fur), oval(20, 34, 6, 4.5, c.cream), oval(29, 34, 6, 4.5, c.cream), oval(25, 46, 6, 6, c.flame),
    ],
    back: (c) => [
      poly(c.hot, [8, 48], [2, 34], [10, 32], [6, 18], [20, 22], [26, 6], [36, 20], [50, 10], [49, 25], [60, 32], [50, 42], [54, 56], [30, 58]),
      poly(c.fur, [14, 26], [12, 4], [26, 18]), poly(c.fur, [32, 18], [45, 4], [45, 26]), oval(29, 31, 17, 14, c.fur), oval(33, 60, 24, 14, c.fur), oval(30, 46, 11, 7, c.flame),
    ],
    face: (p) => { eye(p, 18, 25, 4, '#d0a020'); eye(p, 29, 25, 4, '#d0a020'); p.rect(17, 23, 5, 1, DARK).rect(29, 23, 5, 1, DARK).rect(24, 31, 3, 2, DARK).rect(21, 36, 3, 1, DARK).rect(27, 36, 3, 1, DARK).rect(24, 37, 3, 1, DARK).rect(21, 37, 1, 2, '#ffffff').rect(29, 37, 1, 2, '#ffffff') },
  },
  {
    // A newt with a droplet for a crest.
    id: 'dripple', colors: { skin: '#68b0e8', belly: '#f4f0d0', fin: '#f088a0' }, shiny: { skin: '#a088e0', belly: '#fce8f0', fin: '#f8d050' },
    front: (c) => [
      limb(40, 50, 6, 56, 50, 4, c.skin), limb(56, 50, 4, 58, 38, 2, c.skin), oval(57, 35, 6, 4, c.fin, -70), oval(22, 58, 7, 3.6, c.skin), oval(41, 58, 7, 3.6, c.skin),
      oval(32, 46, 13, 13, c.skin), oval(30, 49, 9, 9, c.belly), limb(20, 42, 3.4, 13, 48, 2.6, c.skin), limb(42, 42, 3.4, 48, 49, 2.6, c.skin),
      oval(10, 23, 7, 4, c.fin, 25), oval(9, 31, 7, 3.6, c.fin, -10), oval(54, 23, 7, 4, c.fin, -25), oval(55, 31, 7, 3.6, c.fin, 10),
      poly(c.skin, [25, 16], [31, 1], [38, 16]), oval(31.5, 26, 20, 15, c.skin), oval(31, 35, 13, 5, c.belly),
    ],
    back: (c) => [
      oval(8, 28, 9, 5, c.fin, 25), oval(8, 38, 9, 4.5, c.fin, -10), oval(56, 28, 9, 5, c.fin, -25), oval(56, 38, 9, 4.5, c.fin, 10),
      poly(c.skin, [23, 21], [32, 1], [41, 21]), oval(32, 60, 20, 16, c.skin), oval(32, 34, 24, 18, c.skin), oval(32, 58, 5, 8, c.fin),
    ],
    face: (p) => { eye(p, 19, 22, 6, '#3868a8'); eye(p, 40, 22, 6, '#3868a8'); p.rect(26, 33, 12, 1, DARK).set(25, 32, DARK); p.set(38, 32, DARK); blush(p, 15, 29); blush(p, 46, 29) },
  },
  {
    id: 'torrenewt', colors: { skin: '#4080c8', belly: '#f0ecc8', fin: '#e86080' }, shiny: { skin: '#7860c0', belly: '#fce4ec', fin: '#f0c038' },
    front: (c) => [
      limb(42, 50, 8, 58, 54, 5, c.skin), limb(58, 54, 5, 60, 38, 2, c.skin), oval(59, 34, 8, 4.5, c.fin, -75),
      limb(24, 50, 7, 21, 58, 5, c.skin), limb(41, 50, 7, 43, 58, 5, c.skin), oval(19, 60, 8, 3.4, c.skin), oval(45, 60, 8, 3.4, c.skin),
      poly(c.fin, [40, 28], [54, 22], [50, 32], [56, 38], [48, 42]), oval(32, 42, 15, 15, c.skin), oval(30, 45, 10, 11, c.belly),
      limb(19, 36, 4.4, 10, 45, 3.6, c.skin), limb(44, 36, 4.4, 51, 46, 3.6, c.skin), oval(8, 47, 4.4, 4, c.skin), oval(52, 48, 4.4, 4, c.skin),
      poly(c.fin, [14, 22], [3, 12], [5, 21], [1, 27], [13, 29]), poly(c.fin, [47, 22], [59, 12], [56, 21], [61, 27], [48, 29]), poly(c.fin, [23, 12], [30, 0], [38, 12]),
      oval(30.5, 21, 18, 12.5, c.skin), oval(30, 28, 13, 5, c.belly),
    ],
    back: (c) => [
      poly(c.fin, [10, 26], [0, 12], [3, 24], [0, 33], [11, 34]), poly(c.fin, [54, 26], [63, 12], [61, 24], [63, 33], [53, 34]), poly(c.fin, [22, 14], [32, 0], [42, 14]),
      oval(32, 58, 25, 19, c.skin), oval(32, 26, 23, 15, c.skin), poly(c.fin, [27, 40], [32, 30], [37, 40], [35, 62], [29, 62]),
    ],
    face: (p) => { eye(p, 18, 17, 5, '#e8b830'); eye(p, 38, 17, 5, '#e8b830'); p.rect(17, 15, 6, 1, DARK).rect(37, 15, 6, 1, DARK).rect(23, 27, 15, 1, DARK).rect(24, 28, 2, 2, '#ffffff').rect(35, 28, 2, 2, '#ffffff') },
  },
  {
    // A round finch that never stops looking surprised.
    id: 'pipwing', colors: { down: '#b09078', cream: '#f8ecd8', beak: '#f8b048', cap: '#785848' }, shiny: { down: '#e0a860', cream: '#fffce8', beak: '#f07858', cap: '#a86838' },
    front: (c) => [
      poly(c.cap, [42, 44], [60, 34], [58, 44], [62, 50], [44, 52]), limb(27, 54, 1.6, 26, 60, 1.6, c.beak), limb(37, 54, 1.6, 38, 60, 1.6, c.beak), oval(24, 61, 5, 2, c.beak), oval(39, 61, 5, 2, c.beak),
      oval(32, 38, 18, 18, c.down), oval(29, 43, 13, 12, c.cream), oval(47, 40, 6, 11, c.cap, 18), oval(15, 40, 5, 10, c.cap, -14),
      oval(31, 22, 9, 6, c.cap), poly(c.cap, [27, 18], [26, 7], [33, 13], [38, 6], [38, 18]), poly(c.beak, [19, 32], [28, 29], [28, 36]),
    ],
    back: (c) => [
      poly(c.cap, [24, 56], [32, 40], [42, 56], [40, 63], [26, 63]), oval(32, 42, 24, 22, c.down), oval(13, 46, 8, 14, c.cap, -14), oval(51, 46, 8, 14, c.cap, 14),
      oval(32, 24, 15, 8, c.cap), poly(c.cap, [25, 19], [22, 4], [32, 13], [41, 4], [41, 19]), poly(c.cap, [26, 63], [32, 48], [38, 63]),
    ],
    face: (p) => { eye(p, 28, 28, 5, '#504038'); eye(p, 16, 28, 4, '#504038'); },
  },
  {
    // A burrower with ears as big as it is.
    id: 'nibbit', colors: { fur: '#c8b0d0', cream: '#fcf4f4', ear: '#f0a8b8' }, shiny: { fur: '#a8d0b8', cream: '#fcfcf0', ear: '#f8d088' },
    front: (c) => [
      oval(46, 53, 6, 6, c.cream), oval(16, 17, 9, 16, c.fur, -18), oval(47, 17, 9, 16, c.fur, 18), oval(16, 18, 5, 11, c.ear, -18), oval(47, 18, 5, 11, c.ear, 18),
      oval(32, 48, 13, 12, c.fur), oval(32, 51, 8, 8, c.cream), oval(23, 60, 7, 3.4, c.fur), oval(41, 60, 7, 3.4, c.fur), oval(31.5, 33, 16, 13, c.fur), oval(27, 39, 6, 4.5, c.cream), oval(36, 39, 6, 4.5, c.cream),
      oval(24, 49, 3.4, 4, c.fur), oval(39, 49, 3.4, 4, c.fur),
    ],
    back: (c) => [
      oval(13, 20, 11, 20, c.fur, -16), oval(51, 20, 11, 20, c.fur, 16), oval(32, 62, 21, 15, c.fur), oval(32, 42, 21, 17, c.fur), oval(33, 60, 7, 6, c.cream),
    ],
    face: (p) => { eye(p, 21, 29, 6, '#904868'); eye(p, 38, 29, 6, '#904868'); p.rect(30, 36, 3, 2, '#e07890').rect(31, 38, 1, 2, DARK).rect(30, 41, 3, 3, '#ffffff').rect(30, 44, 3, 1, DARK).rect(31, 41, 1, 3, '#c0b0c8') },
  },
  {
    // A storm cloud pretending to be a sheep.
    id: 'voltuft', colors: { fluff: '#f8e078', skin: '#586090', bolt: '#f8a030' }, shiny: { fluff: '#c0ecf8', skin: '#784868', bolt: '#e86890' },
    front: (c) => [
      limb(20, 50, 3, 18, 60, 2.6, c.skin), limb(29, 52, 3, 28, 61, 2.6, c.skin), limb(39, 52, 3, 40, 61, 2.6, c.skin), limb(48, 50, 3, 50, 59, 2.6, c.skin),
      ...[[18, 30], [30, 23], [44, 25], [53, 35], [50, 46], [37, 50], [22, 47], [13, 40]].map(([x, y]) => oval(x, y, 10, 9.5, c.fluff)), oval(34, 37, 17, 13, c.fluff),
      poly(c.bolt, [12, 26], [2, 14], [10, 15], [6, 5], [20, 19]), poly(c.bolt, [31, 21], [38, 13], [34, 11], [45, 1], [41, 11], [45, 13], [36, 24]),
      oval(22, 36, 11, 10.5, c.skin), oval(24, 25, 8, 5, c.fluff),
    ],
    back: (c) => [
      poly(c.bolt, [18, 22], [8, 6], [17, 9], [16, 0], [28, 18]), poly(c.bolt, [38, 18], [46, 8], [42, 6], [57, 0], [51, 9], [57, 10], [44, 24]),
      ...[[14, 34], [28, 24], [44, 26], [54, 38], [52, 52], [36, 58], [18, 54], [8, 46]].map(([x, y]) => oval(x, y, 12, 11.5, c.fluff)), oval(33, 42, 20, 16, c.fluff),
    ],
    face: (p) => { eye(p, 15, 33, 5, '#f0c040'); eye(p, 25, 33, 5, '#f0c040'); p.rect(20, 41, 4, 1, '#d8dcf0') },
  },
]

export function creatures(): Record<string, Px> {
  const out: Record<string, Px> = {}
  for (const c of LIST)
    for (const [key, colors] of [['', c.colors], ['shiny-', c.shiny]] as const) {
      const pal = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, ramp(v)]))
      const front = sculpt(64, 64, c.front(pal))
      c.face(front)
      out[`pokemon/${c.id}/${key}front.png`] = front
      out[`pokemon/${c.id}/${key}back.png`] = sculpt(64, 64, c.back(pal))
      if (!key) {
        const icon = new Px(32, 32)
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) icon.set(x, y, front.get(x * 2, y * 2) ?? front.get(x * 2 + 1, y * 2 + 1))
        out[`pokemon/${c.id}/icon.png`] = icon
      }
    }
  return out
}
