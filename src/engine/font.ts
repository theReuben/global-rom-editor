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
interface Glyph { w: number; px: [number, number][] }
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

export function glyph(ch: string): Glyph {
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
  for (const ch of s) w += glyph(ch).w + 1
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
  const pass = (dx: number, dy: number, color: string) => {
    c.fillStyle = color
    let at = x + dx
    for (const ch of s) {
      const g = glyph(ch)
      for (const [px, py] of g.px) c.fillRect(at + px * k, y + dy + py * k, k, k)
      at += (g.w + 1) * k
    }
  }
  if (o.shadow !== null) {
    const sh = o.shadow ?? shade
    pass(k, k, sh); pass(k, 0, sh); pass(0, k, sh)
  }
  pass(0, 0, o.color ?? ink)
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
