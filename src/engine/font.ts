/**
 * An original proportional bitmap font. Glyphs are 7 px tall plus 2 px of
 * descender. Accented letters are composed from a base letter and a mark;
 * anything else falls back to the system font, thresholded to hard pixels.
 */
const SHEET: [string, string][] = [
  ['ABCDEFGHIJ', `
.###. ####. .###. ####. ##### ##### .###. #...# ### ..###
#...# #...# #...# #...# #.... #.... #...# #...# .#. ...#.
#...# #...# #.... #...# #.... #.... #.... #...# .#. ...#.
##### ####. #.... #...# ####. ####. #.### ##### .#. ...#.
#...# #...# #.... #...# #.... #.... #...# #...# .#. ...#.
#...# #...# #...# #...# #.... #.... #...# #...# .#. #..#.
#...# ####. .###. ####. ##### #.... .###. #...# ### .##..`],
  ['KLMNOPQRST', `
#...# #.... #...# #...# .###. ####. .###. ####. .#### #####
#..#. #.... ##.## ##..# #...# #...# #...# #...# #.... ..#..
#.#.. #.... #.#.# #.#.# #...# #...# #...# #...# #.... ..#..
##... #.... #.#.# #.#.# #...# ####. #...# ####. .###. ..#..
#.#.. #.... #...# #..## #...# #.... #.#.# #.#.. ....# ..#..
#..#. #.... #...# #...# #...# #.... #..#. #..#. ....# ..#..
#...# ##### #...# #...# .###. #.... .##.# #...# ####. ..#..`],
  ['UVWXYZ0123', `
#...# #...# #...# #...# #...# ##### .###. ..#. .###. .###.
#...# #...# #...# #...# #...# ....# #...# .##. #...# #...#
#...# #...# #...# .#.#. .#.#. ...#. #..## ..#. ....# ....#
#...# #...# #.#.# ..#.. ..#.. ..#.. #.#.# ..#. ..##. ..##.
#...# #...# #.#.# .#.#. ..#.. .#... ##..# ..#. .#... ....#
#...# .#.#. ##.## #...# ..#.. #.... #...# ..#. #.... #...#
.###. ..#.. #...# #...# ..#.. ##### .###. .### ##### .###.`],
  ['456789!?.,', `
...#. ##### .###. ##### .###. .###. # .###. . ..
..##. #.... #.... ....# #...# #...# # #...# . ..
.#.#. ####. #.... ...#. #...# #...# # ....# . ..
#..#. ....# ####. ...#. .###. .#### # ...#. . ..
##### ....# #...# ..#.. #...# ....# # ..#.. . ..
...#. #...# #...# ..#.. #...# ....# . ..... . .#
...#. .###. .###. ..#.. .###. .###. # ..#.. # .#
..... ..... ..... ..... ..... ..... . ..... . #.`],
  ['abcdefghij', `
..... #.... ..... ....# ..... ..## ..... #.... # ..#
..... #.... ..... ....# ..... .#.. ..... #.... . ...
.###. ####. .###. .#### .###. #### .#### ####. # ..#
....# #...# #.... #...# #...# .#.. #...# #...# # ..#
.#### #...# #.... #...# ##### .#.. #...# #...# # ..#
#...# #...# #...# #...# #.... .#.. .#### #...# # ..#
.#### ####. .###. .#### .###. .#.. ....# #...# # ..#
..... ..... ..... ..... ..... .... #...# ..... . #.#
..... ..... ..... ..... ..... .... .###. ..... . .#.`],
  ['klmnopqrst', `
#... #. ..... ..... ..... ..... ..... .... ..... .#..
#... #. ..... ..... ..... ..... ..... .... ..... .#..
#..# #. ##.#. ####. .###. ####. .#### #.## .#### ####
#.#. #. #.#.# #...# #...# #...# #...# ##.. #.... .#..
##.. #. #.#.# #...# #...# #...# #...# #... .###. .#..
#.#. #. #.#.# #...# #...# #...# #...# #... ....# .#..
#..# .# #.#.# #...# .###. ####. .#### #... ####. ..##
.... .. ..... ..... ..... #.... ....# .... ..... ....
.... .. ..... ..... ..... #.... ....# .... ..... ....`],
  ['uvwxyz:;\'"', `
..... ..... ..... ..... ..... ..... . .. # #.#
..... ..... ..... ..... ..... ..... . .. # #.#
#...# #...# #...# #...# #...# ##### # .# . ...
#...# #...# #.#.# .#.#. #...# ...#. . .. . ...
#...# #...# #.#.# ..#.. #...# ..#.. . .. . ...
#...# .#.#. #.#.# .#.#. .#### .#... . .# . ...
.#### ..#.. .#.#. #...# ....# ##### # .# . ...
..... ..... ..... ..... #...# ..... . #. . ...
..... ..... ..... ..... .###. ..... . .. . ...`],
  ['-+=()/\\%&*', `
.... ..... .... .# #. ...# #... #...# .##.. .....
.... ..... .... #. .# ...# #... #..#. #..#. #.#.#
.... ..#.. #### #. .# ..#. .#.. ...#. #.#.. .###.
#### ..#.. .... #. .# ..#. .#.. ..#.. .#... #####
.... ##### #### #. .# .#.. ..#. .#... #.#.# .###.
.... ..#.. .... #. .# .#.. ..#. #..#. #..#. #.#.#
.... ..#.. .... .# #. #... ...# #...# .##.# .....`],
  ['[]<>_#@^~|', `
## ## ...# #... ..... .#.#. .###. ..#.. ..... #
#. .# ..#. .#.. ..... ##### #...# .#.#. ..... #
#. .# .#.. ..#. ..... .#.#. #.### #...# .##.# #
#. .# #... ...# ..... .#.#. #.#.# ..... #.##. #
#. .# .#.. ..#. ..... .#.#. #.### ..... ..... #
#. .# ..#. .#.. ..... ##### #.... ..... ..... #
## ## ...# #... ##### .#.#. .#### ..... ..... #`],
  ['$“”‘’…—♂♀×', `
..#.. #.# #.# # # ..... ...... ..### .###. .....
.#### #.# #.# # # ..... ...... ...## #...# .....
#.#.. ... ... . . ..... ...... .##.# #...# #...#
.###. ... ... . . ..... ###### #..#. .###. .#.#.
..#.# ... ... . . ..... ...... #..#. ..#.. ..#..
####. ... ... . . ..... ...... #..#. .###. .#.#.
..#.. ... ... . . #.#.# ...... .##.. ..#.. #...#`],
  ['¡¿▶▼▲ß₽★•æ', `
# ..#.. #... ....... ....... .##.. ####. ...#... .. .......
. ..... ##.. ....... ....... #..#. #...# ...#... .. .......
# ..#.. ###. ####### ...#... #.#.. #...# ####### .. .##.##.
# .#... #### .#####. ..###.. #..#. ####. .#####. ## ...#..#
# #.... ###. ..###.. .#####. #..#. #.... ..###.. ## .######
# #...# ##.. ...#... ####### #..#. ###.. .##.##. .. #..#...
# .###. #... ....... ....... #.#.. #.... .#...#. .. .##.##.`],
]

SHEET.push(['♥♪', `
....... ..##.
.##.##. ..#.#
####### ..#.#
####### ..#..
.#####. .##..
..###.. ###..
...#... .#...`])

export const LINE = 14
const ASCENT = 7
/** `step` is how far to move on; `shade` a shadow drawn by hand. */
interface Glyph { w: number; px: [number, number][]; step?: number; shade?: [number, number][] }
const stepOf = (g: Glyph) => g.step ?? g.w + 1
const glyphs = new Map<string, Glyph>([[' ', { w: 3, px: [] }], ['\u00a0', { w: 3, px: [] }]])
for (const [chars, art] of SHEET) {
  const rows = art.trim().split('\n').map((r) => r.trim().split(/ +/))
  ;[...chars].forEach((ch, i) => {
    const px: [number, number][] = []
    rows.forEach((r, y) => [...r[i]].forEach((c, x) => c === '#' && px.push([x, y])))
    glyphs.set(ch, { w: rows[0][i].length, px })
  })
}
const MARKS: Record<string, [number, number][]> = {
  '\u0301': [[1, 0], [0, 1]], '\u0300': [[0, 0], [1, 1]], '\u0302': [[1, 0], [0, 1], [2, 1]], '\u0303': [[1, 0], [3, 0], [0, 1], [2, 1]],
  '\u0308': [[0, 1], [2, 1]], '\u030a': [[1, -1], [0, 0], [2, 0], [1, 1]], '\u030c': [[0, 0], [2, 0], [1, 1]],
}

function fallback(ch: string): Glyph {
  if (typeof OffscreenCanvas === 'undefined') return glyphs.get('?')!
  const c = new OffscreenCanvas(24, 24).getContext('2d', { willReadFrequently: true })!
  c.font = '10px sans-serif'
  c.textBaseline = 'alphabetic'
  c.fillText(ch, 0, 10)
  const w = Math.max(1, Math.ceil(c.measureText(ch).width))
  const d = c.getImageData(0, 0, 24, 24).data
  const px: [number, number][] = []
  for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) if (d[(y * 24 + x) * 4 + 3] > 110) px.push([x, y - 10 + ASCENT])
  return { w, px }
}

/* ------------------------------------------------- other fonts */

export interface FontSource { file: string; bytes: Uint8Array; size?: number; cell?: [number, number]; letters?: Record<string, [number, number]>; ink?: string }
let own: { glyphs: Map<string, Glyph>; make?: (ch: string) => Glyph | null } | null = null

type Pixels = { data: Uint8ClampedArray; width: number; height: number }
/** Capitals sit where the built-in font has them, whatever their height. */
function settle(all: Map<string, Glyph>) {
  const rows = (all.get('H') ?? all.get('A') ?? all.get('0'))?.px.map(([, y]) => y)
  if (!rows?.length) return
  const top = Math.min(...rows), lift = top + Math.round((Math.max(...rows) - top + 1 - ASCENT) / 2)
  for (const g of all.values()) for (const p of [...g.px, ...(g.shade ?? [])]) p[1] -= lift
}
/** Reads a sheet of letters. Without a list, it's taken to be in the usual computer order, from space. */
export function readSheet(img: Pixels, o: Pick<FontSource, 'cell' | 'letters' | 'ink'> = {}): Map<string, Glyph> {
  const { data: d, width: W, height: H } = img, at = (x: number, y: number) => { const i = (y * W + x) * 4; return d[i + 3] < 128 ? -1 : (d[i] << 16) | (d[i + 1] << 8) | d[i + 2] }
  const cw = o.cell?.[0] ?? Math.floor(W / 16), per = Math.floor(W / cw)
  // The commonest colour is the paper, unless the sheet is see-through. The next is ink.
  const n = new Map<number, number>()
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = at(x, y); n.set(c, (n.get(c) ?? 0) + 1) }
  const ranked = [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c), paper = n.has(-1) ? -1 : ranked[0], ink = o.ink ? parseInt(o.ink.slice(1), 16) : ranked.find((c) => c !== paper)
  // Six rows start with a space and then "!"; more rows start with letters nobody types.
  const marked = (cell: number, h: number) => { for (let y = 0; y < h; y++) for (let x = 0; x < cw; x++) if (at(cell * cw + x, y) !== paper) return true; return false }
  const fits = (n: number) => H % n === 0 && H / n >= cw * 0.75 && H / n <= cw * 2.5
  const rows = o.cell ? 0 : fits(6) && !marked(0, H / 6) && marked(1, H / 6) ? 6 : [16, 8, 6].find(fits)
  if (!o.cell && (W % 16 || !rows)) throw new Error('A letter sheet needs 16 letters across, and 6, 8 or 16 rows.')
  const ch = o.cell?.[1] ?? H / rows!
  const all = new Map<string, Glyph>()
  const read = (index: number, width?: number): Glyph => {
    const px: [number, number][] = [], shade: [number, number][] = [], X = (index % per) * cw, Y = Math.floor(index / per) * ch
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const c = Y + y < H ? at(X + x, Y + y) : -1; if (c === ink) px.push([x, y]); else if (c !== paper && c !== -1) shade.push([x, y]) }
    if (width !== undefined) return { w: Math.max(0, width - 1), step: width, px, shade }
    const xs = [...px, ...shade].map(([x]) => x), left = Math.min(...xs), w = xs.length ? Math.max(...xs) - left + 1 : Math.ceil(cw / 4)
    for (const p of [...px, ...shade]) p[0] -= left
    return { w, step: w + 1, px, ...(shade.length ? { shade } : {}) }
  }
  if (o.letters) for (const [k, [i, w]] of Object.entries(o.letters)) all.set(k, read(i, w))
  else for (let i = 0, from = rows === 6 ? 32 : 0; i < per * rows!; i++) { const c = from + i; if (c === 32 || (c > 32 && c < 127) || (c > 160 && c < 256)) { const g = read(i); if (c === 32 || g.px.length) all.set(String.fromCharCode(c), g) } }
  settle(all)
  return all
}
/** Changes the letters everything is written in; null goes back to the built-in ones. */
export async function useFont(f: FontSource | null) {
  own = null
  if (!f) return
  if (/\.(ttf|otf|woff2?)$/i.test(f.file)) {
    const name = `game-${f.file.replace(/\W+/g, '-')}`, size = f.size ?? 10, face = new FontFace(name, f.bytes as BufferSource)
    await face.load()
    const fonts = document.fonts
    for (const x of [...fonts]) if (x.family.replace(/"/g, '') === name) fonts.delete(x)
    fonts.add(face)
    const cap = drawn('H', `${size}px "${name}", sans-serif`, size), rows = cap.px.length ? cap.px.map(([, y]) => y) : [size * 2 - ASCENT, size * 2 - 1], top = Math.min(...rows), lift = top + Math.round((Math.max(...rows) - top + 1 - ASCENT) / 2)
    own = { glyphs: new Map(), make: (ch) => { const g = drawn(ch, `${size}px "${name}", sans-serif`, size); for (const p of g.px) p[1] -= lift; return g } }
    return
  }
  const b = await createImageBitmap(new Blob([f.bytes as BlobPart])), c = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true })!
  c.drawImage(b, 0, 0)
  own = { glyphs: readSheet(c.getImageData(0, 0, b.width, b.height), f) }
}
/** One letter of a font file, with hard edges. */
function drawn(ch: string, font: string, size: number): Glyph {
  const box = size * 3, c = new OffscreenCanvas(box, box).getContext('2d', { willReadFrequently: true })!, px: [number, number][] = []
  c.font = font; c.textBaseline = 'alphabetic'
  c.fillText(ch, size, size * 2)
  const d = c.getImageData(0, 0, box, box).data, w = Math.max(1, Math.round(c.measureText(ch).width))
  // Hairline fonts never get fully dark at this size, so judge each letter by its own darkest part.
  let most = 0
  for (let i = 3; i < d.length; i += 4) most = Math.max(most, d[i])
  const cut = Math.min(110, most * 0.45)
  if (most > 8) for (let y = 0; y < box; y++) for (let x = 0; x < box; x++) if (d[(y * box + x) * 4 + 3] > cut) px.push([x - size, y])
  return { w, step: w, px }
}

export function glyph(ch: string): Glyph {
  if (own) {
    const mine = own.glyphs.get(ch) ?? own.make?.(ch)
    if (mine) { own.glyphs.set(ch, mine); return mine }
  }
  let g = glyphs.get(ch)
  if (g) return g
  const [base, ...marks] = ch.normalize('NFD')
  const b = glyphs.get(base)
  if (b && marks.length && marks.every((m) => MARKS[m] || m === '\u0327')) {
    // Lower-case letters leave two free rows for the mark; capitals don't.
    const top = Math.min(...b.px.map(([, y]) => y))
    const body = base === 'i' || base === 'j' ? b.px.filter(([, y]) => y > 1) : b.px
    const px = [...body]
    let w = b.w
    for (const m of marks) {
      if (m === '\u0327') { px.push([2, 7], [1, 8]); continue }
      const mw = Math.max(...MARKS[m].map(([x]) => x)) + 1
      w = Math.max(w, mw)
      const dx = Math.floor((w - mw) / 2), dy = (body.length ? Math.max(0, top === 0 && base !== 'i' ? 0 : 2) : 0) - 3
      for (const [x, y] of MARKS[m]) px.push([x + dx, y + dy + (dy < -1 ? 0 : 0)])
    }
    g = { w, px }
  } else g = fallback(ch)
  glyphs.set(ch, g)
  return g
}

export function textWidth(s: string): number {
  let w = 0
  for (const ch of s) w += stepOf(glyph(ch))
  return Math.max(0, w - 1)
}

export interface TextStyle { color?: string; shadow?: string | null; align?: 'left' | 'center' | 'right'; scale?: number }

let ink = '#403c50', shade = '#d0ccd8'
/** The usual colours for writing and its shadow. */
export function inkUp(color: string, shadow: string) { ink = color; shade = shadow }

/** `y` is the top of a capital letter. */
export function drawText(c: CanvasRenderingContext2D, s: string, x: number, y: number, o: TextStyle = {}) {
  const k = o.scale ?? 1
  if (o.align === 'center') x -= Math.floor((textWidth(s) * k) / 2)
  if (o.align === 'right') x -= textWidth(s) * k
  x = Math.round(x); y = Math.round(y)
  const pass = (dx: number, dy: number, color: string, part: 'ink' | 'cast' | 'shade' = 'cast') => {
    c.fillStyle = color
    let at = x + dx
    for (const ch of s) {
      const g = glyph(ch)
      if (part !== 'shade') for (const [px, py] of g.px) if (part === 'ink' || !g.shade) c.fillRect(at + px * k, y + dy + py * k, k, k)
      if (part === 'shade' && g.shade) for (const [px, py] of g.shade) c.fillRect(at + px * k, y + dy + py * k, k, k)
      at += stepOf(g) * k
    }
  }
  if (o.shadow !== null) {
    const sh = o.shadow ?? shade
    pass(k, k, sh); pass(k, 0, sh); pass(0, k, sh)
    if (own) pass(0, 0, sh, 'shade')
  }
  pass(0, 0, o.color ?? ink, 'ink')
}

export function wrapText(s: string, width: number): string[] {
  const out: string[] = []
  for (const para of s.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? line + ' ' + word : word
      if (textWidth(next) <= width || !line) line = next
      else { out.push(line); line = word }
    }
    out.push(line)
  }
  return out
}
