/** What moves look like: short lists of effects, ready-made for every type, that makers can change. */
import { Dex } from '@pkmn/sim'
import type { AnimShape, AnimStep, Clip, MoveAnim, MoveCategory, Project } from '../project'
import { ClipPlay } from './clips'

type Ctx = CanvasRenderingContext2D
type Point = [number, number]

/** Original little pictures: # in the colour, + in the lighter one. */
const ART: Partial<Record<AnimShape, string[]>> = {
  flame: ['...#...', '..##...', '..###.#', '.#####.', '.##+##.', '##++###', '##+++##', '.#+++#.', '..###..'],
  drop: ['...#...', '...#...', '..###..', '.#####.', '#++####', '#+#####', '#######', '.#####.', '..###..'],
  bolt: ['...###', '..###.', '.###..', '######', '..+++#', '..++..', '.++...', '.+....', '+.....'],
  leaf: ['.....##', '...####', '.#####+', '.####+#', '###++#.', '##+###.', '#+###..', '+##....'],
  rock: ['..####..', '.#++###.', '#++#####', '#+######', '########', '.######.', '..####..'],
  ice: ['...+...', '..+#+..', '.+###+.', '+##+##+', '.+###+.', '..+#+..', '...+...'],
  star: ['....#....', '....#....', '...#+#...', '####+####', '.##+++##.', '..##+##..', '..#####..', '.##...##.', '.#.....#.'],
  bubble: ['..###..', '.#...#.', '#.++..#', '#.+...#', '#.....#', '.#...#.', '..###..'],
  feather: ['.....##.', '...####+', '..###+#.', '.###+##.', '.##+##..', '.#+##...', '.+#.....', '+.......'],
  wisp: ['..###..', '.#####.', '##.#.##', '##.#.##', '#######', '###.###', '#######', '#.#.#.#'],
  heart: ['.##.##.', '#++####', '#+#####', '#######', '.#####.', '..###..', '...#...'],
  note: ['..#####', '..#...#', '..#...#', '..#...#', '.##..##', '###.###', '.#...#.'],
  fist: ['.######.', '#+#+#+##', '#+#+#+##', '########', '########', '.######.', '..####..'],
}
export const SHAPES: { id: AnimShape; name: string }[] = [
  { id: 'dot', name: 'Sparks' }, { id: 'flame', name: 'Flames' }, { id: 'drop', name: 'Drops' }, { id: 'bolt', name: 'Lightning' }, { id: 'leaf', name: 'Leaves' }, { id: 'rock', name: 'Rocks' }, { id: 'ice', name: 'Ice' }, { id: 'star', name: 'Stars' }, { id: 'bubble', name: 'Bubbles' }, { id: 'feather', name: 'Feathers' }, { id: 'wisp', name: 'Spirits' }, { id: 'heart', name: 'Hearts' }, { id: 'note', name: 'Notes' }, { id: 'fist', name: 'Fists' }, { id: 'picture', name: 'Your own picture' },
]
/** `where`: can happen to either side. `shapes`: is made of little pictures. */
export const EFFECTS: { id: AnimStep['do']; name: string; frames: number; where?: boolean; shapes?: boolean; color?: boolean }[] = [
  { id: 'lunge', name: 'Dash forward', frames: 16 }, { id: 'throw', name: 'Throw across', frames: 28, shapes: true, color: true }, { id: 'beam', name: 'Beam', frames: 34, color: true }, { id: 'burst', name: 'Burst', frames: 20, where: true, shapes: true, color: true },
  { id: 'fall', name: 'Fall from above', frames: 34, where: true, shapes: true, color: true }, { id: 'rise', name: 'Rise up', frames: 34, where: true, shapes: true, color: true }, { id: 'swirl', name: 'Swirl around', frames: 40, where: true, shapes: true, color: true }, { id: 'slash', name: 'Slashes', frames: 18, where: true, color: true },
  { id: 'rings', name: 'Rings', frames: 30, where: true, color: true }, { id: 'glow', name: 'Glow', frames: 26, where: true, color: true }, { id: 'shake', name: 'Shake the ground', frames: 26 }, { id: 'flash', name: 'Light up the screen', frames: 20, color: true }, { id: 'move', name: 'Another move’s animation', frames: 60 }, { id: 'wait', name: 'Wait', frames: 12 },
]
export const effectOf = (s: AnimStep) => EFFECTS.find((e) => e.id === s.do) ?? EFFECTS[EFFECTS.length - 1]

/* ------------------------------------------------------- ready-made */

interface Look { shape: AnimShape; color: string; light: string; sound: string }
const LOOKS: Record<string, Look> = {
  Normal: { shape: 'star', color: '#d8d0b8', light: '#ffffff', sound: 'chip:whoosh' }, Fire: { shape: 'flame', color: '#f06820', light: '#f8d848', sound: 'chip:crackle' }, Water: { shape: 'drop', color: '#3888e8', light: '#b8e0f8', sound: 'chip:splash' },
  Electric: { shape: 'bolt', color: '#f0c020', light: '#fff8b0', sound: 'chip:zap' }, Grass: { shape: 'leaf', color: '#48a838', light: '#a8e070', sound: 'chip:rustle' }, Ice: { shape: 'ice', color: '#70c8e8', light: '#ffffff', sound: 'chip:chime' },
  Fighting: { shape: 'fist', color: '#c85838', light: '#f8c8a0', sound: 'chip:whoosh' }, Poison: { shape: 'bubble', color: '#a048b8', light: '#e0a8f0', sound: 'chip:bubble' }, Ground: { shape: 'rock', color: '#b08848', light: '#e8d098', sound: 'chip:rumble' },
  Flying: { shape: 'feather', color: '#90a8e0', light: '#ffffff', sound: 'chip:whoosh' }, Psychic: { shape: 'dot', color: '#f060a0', light: '#ffc0e0', sound: 'chip:warp' }, Bug: { shape: 'dot', color: '#98b020', light: '#e0f080', sound: 'chip:rustle' },
  Rock: { shape: 'rock', color: '#988050', light: '#d8c890', sound: 'chip:rumble' }, Ghost: { shape: 'wisp', color: '#685098', light: '#b8a0e0', sound: 'chip:warp' }, Dragon: { shape: 'flame', color: '#6048e0', light: '#a8c0ff', sound: 'chip:rumble' },
  Dark: { shape: 'wisp', color: '#483848', light: '#907888', sound: 'chip:warp' }, Steel: { shape: 'star', color: '#90a0b0', light: '#f0f8ff', sound: 'chip:chime' }, Fairy: { shape: 'heart', color: '#e878b0', light: '#ffd8ec', sound: 'chip:chime' },
}
/** Types whose attacks come down from above or up from below, rather than across. */
const ABOVE = new Set(['Rock', 'Electric', 'Ice']), BELOW = new Set(['Ground', 'Dark', 'Ghost'])
const step = (does: AnimStep['do'], more: Partial<AnimStep> = {}): AnimStep => ({ do: does, ...more })

export function readyMade(type: string, category: MoveCategory, color?: string): MoveAnim {
  const k = LOOKS[type] ?? { shape: 'dot' as const, color: color ?? '#888888', light: '#ffffff', sound: 'chip:whoosh' }, paint = { color: k.color, light: k.light }, sprites = { shape: k.shape, ...paint }
  if (category === 'Physical') return { steps: [step('lunge', { sound: 'chip:whoosh', together: true }), step('wait', { frames: 6 }), ...(type === 'Bug' || type === 'Dark' || type === 'Steel' || type === 'Dragon' ? [step('slash', { on: 'target', ...paint, count: 3, sound: 'chip:slash', together: true })] : []), ...(type === 'Ground' ? [step('shake', { together: true })] : []), step('burst', { on: 'target', ...sprites, count: 9, sound: k.sound })] }
  if (category === 'Status') return { steps: [step('rings', { on: 'user', ...paint, count: 2, sound: k.sound, together: true }), step('rise', { on: 'user', ...sprites, count: 9 })] }
  if (type === 'Psychic') return { steps: [step('flash', { color: k.color, together: true, sound: k.sound }), step('rings', { on: 'target', ...paint, count: 4, frames: 40, together: true }), step('glow', { on: 'target', color: k.color, frames: 40 })] }
  if (ABOVE.has(type)) return { steps: [...(type === 'Electric' ? [step('flash', { color: k.light, together: true })] : []), step('fall', { on: 'target', ...sprites, count: type === 'Electric' ? 7 : 12, sound: k.sound }), step('burst', { on: 'target', ...sprites, shape: 'dot', count: 14 })] }
  if (BELOW.has(type)) return { steps: [step(type === 'Ground' ? 'shake' : 'glow', { on: 'target', color: k.color, together: true, sound: k.sound }), step('rise', { on: 'target', ...sprites, count: 14 })] }
  if (type === 'Water' || type === 'Dragon' || type === 'Steel') return { steps: [step('beam', { ...paint, sound: k.sound }), step('burst', { on: 'target', ...sprites, count: 12 })] }
  return { steps: [step('throw', { ...sprites, count: 12, sound: k.sound }), step('burst', { on: 'target', ...sprites, count: 12, together: true }), step('glow', { on: 'target', color: k.color, frames: 18 })] }
}
const say = (type: string) => LOOKS[type] ?? LOOKS.Normal
/** Famous kinds of move, told by their names. The first that fits is used. */
const NAMED: [RegExp, (type: string, c: MoveCategory) => MoveAnim | null][] = [
  [/^(earthquake|magnitude|bulldoze|fissure)$/, () => ({ steps: [step('shake', { frames: 44, together: true, sound: 'chip:rumble' }), step('rise', { on: 'target', shape: 'rock', color: '#b08848', light: '#e8d098', count: 14, frames: 44 })] })],
  [/(explosion|selfdestruct)$/, () => ({ steps: [step('glow', { on: 'user', color: '#ffffff', frames: 24, sound: 'chip:warp' }), step('shake', { together: true, sound: 'chip:rumble' }), step('flash', { color: '#ffffff', together: true }), step('burst', { on: 'user', shape: 'flame', color: '#f06820', light: '#f8d848', count: 26, size: 2, frames: 34 })] })],
  [/^(megadrain|absorb|gigadrain|leechlife|drainpunch|dreameater|drainingkiss|hornleech|paraboliccharge)$/, (t) => ({ steps: [step('glow', { on: 'target', color: say(t).color, sound: say(t).sound }), step('throw', { shape: 'dot', color: say(t).color, light: say(t).light, count: 14, size: 2, back: true }), step('rise', { on: 'user', shape: 'dot', color: '#80e080', light: '#ffffff', count: 10 })] })],
  [/^(recover|softboiled|milkdrink|moonlight|morningsun|synthesis|roost|slackoff|rest|healorder|wish|healpulse|shoreup|strengthsap|healbell|aromatherapy)$/, () => ({ steps: [step('glow', { on: 'user', color: '#a0f8b0', together: true, sound: 'chip:chime' }), step('rise', { on: 'user', shape: 'star', color: '#80e080', light: '#ffffff', count: 12 })] })],
  [/^(protect|detect|reflect|lightscreen|safeguard|endure|kingsshield|spikyshield|banefulbunker|auroraveil|irondefense|barrier)$/, (t) => ({ steps: [step('rings', { on: 'user', color: say(t).color, light: '#ffffff', count: 3, size: 2, together: true, sound: 'chip:chime' }), step('glow', { on: 'user', color: '#ffffff' })] })],
  [/^(sing|growl|roar|screech|hypervoice|supersonic|metalsound|perishsong|uproar|round|echoedvoice|boomburst|snarl|partingshot|bugbuzz|chatter|grasswhistle|disarmingvoice)$/, (t) => ({ steps: [step('rings', { on: 'user', color: say(t).color, light: say(t).light, count: 4, together: true, sound: 'chip:warp' }), step('throw', { shape: 'note', color: say(t).color, light: say(t).light, count: 6 })] })],
  [/(powder|spore)$/, (t) => ({ steps: [step('fall', { on: 'target', shape: 'dot', color: say(t).color, light: say(t).light, count: 26, frames: 50, sound: 'chip:rustle' })] })],
  [/(beam|cannon|pump|blast|pulse|ray)$/, (t, c) => (c === 'Special' ? { steps: [step('beam', { color: say(t).color, light: say(t).light, size: 2, sound: say(t).sound }), step('burst', { on: 'target', shape: say(t).shape, color: say(t).color, light: say(t).light, count: 14 })] } : null)],
  [/(slash|claw|cut|blade|scratch|swipes|cleave|chop|scissor|razorleaf|aerialace|sacredsword)$/, (t, c) => (c === 'Physical' ? { steps: [step('lunge', { together: true, sound: 'chip:whoosh' }), step('wait', { frames: 6 }), step('slash', { on: 'target', color: say(t).color, light: '#ffffff', count: 3, sound: 'chip:slash' })] } : null)],
  [/(punch|chop|palm|kick|jab)$/, (t, c) => (c === 'Physical' ? { steps: [step('lunge', { together: true, sound: 'chip:whoosh' }), step('wait', { frames: 6 }), step('burst', { on: 'target', shape: say(t).shape, color: say(t).color, light: say(t).light, count: 10, together: true }), step('throw', { shape: 'fist', color: say(t).color, light: say(t).light, count: 1, size: 3, frames: 8 })] } : null)],
]
export const animKey = (type: string, category: MoveCategory) => `${type}/${category}`
/** The effects for a move: its own, then what the maker chose for its kind, then what comes with the engine. */
export function animFor(p: Project, m: { id: string; type: string; category: MoveCategory; aimed?: boolean }): MoveAnim {
  const kind = p.anims?.[animKey(m.type, m.category)]
  if (p.anims?.[m.id]) return p.anims[m.id]
  if (kind) return kind
  return original(p, m)
}
/** What it looks like when the maker hasn't changed anything. */
export function original(p: Project, m: { id: string; type: string; category: MoveCategory; aimed?: boolean }): MoveAnim {
  const like = p.moves[m.id]?.basedOn ?? m.id, clip = p.plainAnims ? undefined : p.clips?.[m.id] ?? p.clips?.[like]
  if (clip) return { steps: [{ do: 'move', move: clip.id }] }
  for (const [name, make] of NAMED) if (name.test(like)) { const a = make(m.type, m.category); if (a) return a }
  // A status move meant for the opponent shows on them.
  if (m.category === 'Status' && m.aimed) { const k = say(m.type); return { steps: [step('throw', { shape: k.shape, color: k.color, light: k.light, count: 5, frames: 30, sound: k.sound }), step('glow', { on: 'target', color: k.color, together: true }), step('swirl', { on: 'target', shape: 'dot', color: k.color, light: k.light, count: 6, frames: 30 })] } }
  return readyMade(m.type, m.category, p.types?.find((t) => t.id === m.type)?.color)
}
export const animPictures = (p: Project) => Object.values(p.anims ?? {}).flatMap((a) => a.steps.map((s) => (s.shape === 'picture' ? (p.art?.[s.image ?? '']?.file ?? '') : '')))

/* ------------------------------------------- one move made from others */

/** A step with whatever it borrows found: a recording, or another list of steps. */
export interface Cast extends AnimStep { clip?: Clip; inner?: { steps: Cast[] } }
export const about = (p: Project, id: string) => { const own = p.moves[id], m = Dex.moves.get(own?.basedOn ?? id); return { id, type: own?.type ?? (m.exists ? m.type : 'Normal'), category: (own?.category ?? (m.exists ? m.category : 'Physical')) as MoveCategory, aimed: m.target !== 'self' } }
const paler = (hex: string) => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.45).toString(16).padStart(2, '0')).join('')}`
/** Follows every borrowed animation to what it's made of. `key` is the move being shown: borrowing from itself means the original. */
export function cast(p: Project, a: MoveAnim, key = '', seen: ReadonlySet<string> = new Set()): { steps: Cast[] } {
  const known = new Set([...seen, key])
  return { steps: a.steps.map((s): Cast => {
    if (s.do !== 'move' || !s.move) return s
    const mine = known.has(s.move) ? undefined : p.anims?.[s.move]
    if (!mine && p.clips?.[s.move]) return { ...s, clip: p.clips[s.move] }
    const { steps } = cast(p, mine ?? original(p, about(p, s.move)), s.move, known)
    return { ...s, inner: { steps: steps.map((x) => restyle(x, s)) } }
  }) }
}
function restyle(x: Cast, s: AnimStep): Cast {
  const y: Cast = { ...x }
  if (s.color && x.color) { y.color = s.color; if (x.light) y.light = paler(s.color) }
  if (s.color && x.do === 'move') y.color = s.color
  if (s.size && x.do !== 'lunge') y.size = (x.size ?? 1) * s.size
  if (s.quiet) { y.sound = undefined; y.quiet = true }
  if (s.still) { y.still = true; if (x.do === 'lunge') y.do = 'wait' }
  if (x.inner) y.inner = { steps: x.inner.steps.map((z) => restyle(z, s)) }
  return y
}
/** The files an animation needs before it can be drawn. */
export const castFiles = (a: { steps: Cast[] }): string[] => a.steps.flatMap((s) => (s.clip ? [...s.clip.pics.map((x) => x.file), ...s.clip.backs] : s.inner ? castFiles(s.inner) : []))
/** How long one step lasts when nobody has said. */
export const naturalFrames = (s: Cast): number => (s.clip ? Math.max(1, (s.to ?? s.clip.frames) - (s.from ?? 0)) : s.inner ? lengthOf(s.inner) : effectOf(s).frames)
export const lengthOf = (a: { steps: Cast[] }) => Math.max(1, groupsOf(a).reduce((n, g) => n + Math.max(...g.map(framesOf)), 0))

/* -------------------------------------------------------- showing them */

interface Bit { x: number; y: number; vx: number; vy: number; g: number; life: number; full: number; s: AnimStep; size: number }
export interface Body {
  dx: number; dy: number; tint?: { color: string; much: number }
  /** Turned or stretched about its middle, and how solid. */
  pose?: { m: [number, number, number, number] | null; alpha: number }
}
export interface Stage {
  W: number
  /** How far down the field goes. */
  H: number
  /** Where each stands: the middle of their feet. */
  user: Point; target: Point
  bodies: { user: Body; target: Body }
  play(sound: string): void
  picture(id: string): ImageBitmap | null
  /** For recordings: a file, a picture by its file, one of the two drawn about its middle, and its voice. */
  tape?(file: string): Uint8Array | null
  sheet?(file: string): ImageBitmap | null
  twin?(c: Ctx, who: 'user' | 'target'): void
  cry?(who: 'user' | 'target'): void
}
/** The same stage with the two sides' parts exchanged. */
const turned = (st: Stage): Stage => { const o = (w: 'user' | 'target') => (w === 'user' ? 'target' : 'user'); return { ...st, user: st.target, target: st.user, bodies: { user: st.bodies.target, target: st.bodies.user }, twin: (c, w) => st.twin?.(c, o(w)), cry: (w) => st.cry?.(o(w)) } }
/** Steps that begin at the same moment. */
export function groupsOf<S extends AnimStep>(a: { steps: S[] }): S[][] {
  const out: S[][] = [[]]
  for (const s of a.steps) { out[out.length - 1].push(s); if (!s.together) out.push([]) }
  return out.filter((g) => g.length)
}
export const framesOf = (s: Cast): number => Math.max(1, s.frames ?? naturalFrames(s))

export class Effects {
  private bits: Bit[] = []
  private plays: ClipPlay[] = []
  private layers: ((c: Ctx) => void)[] = []
  private light: { color: string; much: number } | null = null
  shake = 0

  /** Sets up a step; the answer moves it along, from 0 to 1. */
  begin(s: Cast, st: Stage): (k: number) => void {
    if (s.do === 'move') {
      if (s.back) st = turned(st)
      if (s.clip) {
        const play = new ClipPlay(s.clip, s, st)
        this.plays.push(play)
        return (k) => { play.go(k); if (k >= 1) this.plays = this.plays.filter((x) => x !== play) }
      }
      // A list of steps inside a step, played at whatever speed it was given.
      let from = 0
      const inside = groupsOf(s.inner ?? { steps: [] }).map((g) => { const at = from; from += Math.max(...g.map(framesOf)); return { at, steps: g.map((x) => ({ x, n: framesOf(x), go: null as ((k: number) => void) | null, over: false })) } })
      return (k) => { const now = k * from; for (const g of inside) if (now > g.at || k >= 1) for (const y of g.steps) if (!y.over) { y.go ??= this.begin(y.x, st); const q = Math.min(1, (now - g.at) / y.n); y.go(q); y.over = q >= 1 } }
    }
    if (s.sound) st.play(s.sound)
    const dir = st.target[0] >= st.user[0] ? 1 : -1, up = 26, on = s.on ?? 'target', me = st.bodies[s.do === 'lunge' ? 'user' : on]
    const [ux, uy] = st.user, [tx, ty] = st.target, [x, y] = on === 'user' ? st.user : st.target, count = s.count ?? 10, size = s.size ?? 1, color = s.color ?? '#ffffff', light = s.light ?? '#ffffff'
    let made = 0
    // Spread evenly over the time there is, however few steps it's shown in.
    const until = (k: number, f: (i: number) => void) => { const n = Math.min(count, Math.ceil(k * count)); for (; made < n; made++) f(made) }
    const bit = (b: Partial<Bit>) => { const life = b.life ?? 24; this.bits.push({ x, y, vx: 0, vy: 0, g: 0, s, size, ...b, life, full: life }) }
    switch (s.do) {
      case 'lunge': return (k) => { const a = Math.sin(Math.min(1, k) * Math.PI) * 22 * size; me.dx = k >= 1 ? 0 : dir * a; me.dy = k >= 1 ? 0 : (ty > uy ? 0.4 : -0.4) * a }
      case 'throw': {
        const [ax, ay, bx, by] = s.back ? [tx, ty, ux, uy] : [ux, uy, tx, ty], life = Math.max(8, Math.round(framesOf(s) * 0.6))
        return (k) => until(Math.min(1, k / 0.6), (i) => { const j = count > 1 ? 10 : 0, g = 0.12; bit({ x: ax + spread(i, j), y: ay - up + spread(i + 3, j), vx: (bx - ax) / life, vy: (by - ay) / life - (g * life) / 2, g, life }) })
      }
      case 'burst': return (k) => until(Math.min(1, k * 4), (i) => { const a = (i / count) * Math.PI * 2 + 0.3, v = (1.3 + (i % 3) * 0.45) * Math.sqrt(size); bit({ y: y - up, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.03, life: framesOf(s) }) })
      case 'fall': return (k) => until(Math.min(1, k / 0.65), (i) => { const life = Math.max(8, Math.round(framesOf(s) * 0.35)); bit({ x: x + spread(i, 30), y: y - 74, vy: 66 / life, life }) })
      case 'rise': return (k) => until(Math.min(1, k / 0.55), (i) => bit({ x: x + spread(i, 28), y: y - 2, vy: -1.5, life: Math.max(12, Math.round(framesOf(s) * 0.45)) }))
      case 'swirl': return (k) => { this.layers.push((c) => { for (let i = 0; i < count; i++) { const a = (i / count + k * 1.5) * Math.PI * 2, r = 30 * size * Math.sin(Math.min(1, k * 1.1) * Math.PI); this.shape(c, s, x + Math.cos(a) * r, y - up + Math.sin(a) * r * 0.55, 1, st) } }) }
      case 'beam': return (k) => { this.layers.push((c) => {
        const far = Math.min(1, k * 2.4), near = Math.max(0, (k - 0.7) / 0.3), wide = 5 * size
        for (let j = Math.floor(near * 40); j < far * 40; j++) { const q = j / 40, w = Math.round(wide * (0.8 + 0.2 * Math.sin(j * 0.9 - k * 40))), bx = Math.round(ux + (tx - ux) * q), by = Math.round(uy - up + (ty - uy) * q); c.fillStyle = color; c.fillRect(bx - w, by - w, w * 2, w * 2) }
        for (let j = Math.floor(near * 40); j < far * 40; j++) { const q = j / 40, w = Math.max(1, Math.round(wide * 0.45)), bx = Math.round(ux + (tx - ux) * q), by = Math.round(uy - up + (ty - uy) * q); c.fillStyle = light; c.fillRect(bx - w, by - w, w * 2, w * 2) }
      }) }
      case 'slash': return (k) => { this.layers.push((c) => { for (let i = 0; i < count; i++) {
        const q = k * 1.6 - i * 0.12, len = 46 * size
        for (let j = 0; j < len; j++) { const at = j / len; if (at > q || at < q - 0.7) continue; const w = 1 + Math.round(3 * Math.sin(at * Math.PI)); c.fillStyle = j % 5 ? light : color; c.fillRect(Math.round(x + dir * (len / 2 - j) + (i - (count - 1) / 2) * 13), Math.round(y - up - len / 2 + j), w, 2) }
      } }) }
      case 'rings': return (k) => { this.layers.push((c) => { for (let i = 0; i < count; i++) {
        const q = k * (1 + count * 0.18) - i * 0.18
        if (q <= 0 || q >= 1) continue
        const r = Math.round(q * 34 * size); c.fillStyle = i % 2 ? light : color
        for (let a = 0; a < 48; a++) c.fillRect(Math.round(x + Math.cos((a / 24) * Math.PI) * r) - 1, Math.round(y - up + Math.sin((a / 24) * Math.PI) * r * 0.75) - 1, 2, 2)
      } }) }
      case 'glow': return (k) => { me.tint = k >= 1 ? undefined : { color, much: Math.sin(k * Math.PI) * 0.75 } }
      case 'shake': return (k) => { this.shake = k >= 1 ? 0 : Math.ceil(3 * size * (1 - k * 0.6)) }
      // Swells once, softly: quick full-screen flashes can hurt people.
      case 'flash': return (k) => { this.light = k >= 1 ? null : { color, much: Math.sin(k * Math.PI) * 0.45 } }
      default: return () => {}
    }
  }
  /** What goes behind both Pokémon (2), or only behind yours (1). */
  under(c: Ctx, where: 1 | 2) { for (const p of this.plays) if (p.on) p.draw(c, where) }
  /** Moves everything on by a frame and draws it. */
  draw(c: Ctx, st: Stage) {
    for (const p of this.plays) if (p.on) p.draw(c, 0)
    for (const f of this.layers.splice(0)) f(c)
    this.bits = this.bits.filter((b) => b.life-- > 0)
    for (const b of this.bits) { this.shape(c, b.s, b.x, b.y, b.size, st, b.life / b.full); b.x += b.vx; b.y += b.vy; b.vy += b.g }
    if (this.light) { c.save(); c.globalAlpha = this.light.much; c.fillStyle = this.light.color; c.fillRect(-4, 0, st.W + 8, st.H); c.restore() }
  }
  stopClips() { this.plays = [] }
  get busy() { return this.bits.length > 0 }
  clear() { this.bits = []; this.plays = []; this.layers = []; this.light = null; this.shake = 0 }

  private shape(c: Ctx, s: AnimStep, x: number, y: number, size: number, st: Stage, left = 1) {
    const color = s.color ?? '#ffffff', light = s.light ?? '#ffffff', k = Math.max(1, Math.round(size)), art = ART[s.shape ?? 'dot']
    if (s.shape === 'picture') { const i = s.image ? st.picture(s.image) : null; if (i) { c.drawImage(i, Math.round(x - (i.width * k) / 2), Math.round(y - (i.height * k) / 2), i.width * k, i.height * k); return } }
    if (!art) { const n = (left > 0.5 ? 3 : 2) * k; c.fillStyle = Math.floor(left * 8) % 3 ? color : light; c.fillRect(Math.round(x - n / 2), Math.round(y - n / 2), n, n); return }
    const X = Math.round(x - (art[0].length * k) / 2), Y = Math.round(y - (art.length * k) / 2)
    c.save(); c.globalAlpha = Math.min(1, left * 4)
    art.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') { c.fillStyle = row[i] === '+' ? light : color; c.fillRect(X + i * k, Y + j * k, k, k) } })
    c.restore()
  }
}
/** Scattered but the same each time: -n to n. */
const spread = (i: number, n: number) => (((i * 7919 + 13) % 97) / 48.5 - 1) * n

/** Plays a whole animation. `run` calls back over a number of frames, with 0 to 1. */
export async function playAnim(a: { steps: Cast[] }, st: Stage, fx: Effects, run: (frames: number, f: (k: number) => void) => Promise<void>) {
  try {
    for (const g of groupsOf(a)) {
      const all = Math.max(...g.map(framesOf)), steps = g.map((s) => ({ go: fx.begin(s, st), n: framesOf(s), over: false }))
      await run(all, (k) => { for (const x of steps) if (!x.over) { const q = Math.min(1, (k * all) / x.n); x.go(q); x.over = q >= 1 } })
    }
  } finally {
    for (const b of Object.values(st.bodies)) { b.dx = 0; b.dy = 0; b.tint = undefined; b.pose = undefined }
    fx.shake = 0
    fx.stopClips()
  }
}
