/** Decodes a project's pictures once and hands them out ready to draw. */
import type { Assets, CharacterSprite, Dir } from './project'

export class Images {
  private done = new Map<string, ImageBitmap | null>()
  private busy = new Map<string, Promise<ImageBitmap | null>>()
  private feet = new Map<string, number>()
  constructor(private assets: Assets) {}

  async load(path: string): Promise<ImageBitmap | null> {
    if (this.done.has(path)) return this.done.get(path)!
    let job = this.busy.get(path)
    if (!job) {
      const bytes = this.assets.get(path)
      job = (bytes ? createImageBitmap(new Blob([bytes as BlobPart])).catch(() => null) : Promise.resolve(null)).then((b) => {
        this.done.set(path, b)
        this.busy.delete(path)
        return b
      })
      this.busy.set(path, job)
    }
    return job
  }
  all(paths: (string | undefined)[]) { return Promise.all(paths.filter((p): p is string => !!p).map((p) => this.load(p))) }
  /** Null until loaded; asking starts the load. */
  get(path: string | undefined): ImageBitmap | null {
    if (!path) return null
    if (!this.done.has(path)) void this.load(path)
    return this.done.get(path) ?? null
  }
  /** Lowest used row, so sprites of any size stand on the ground. */
  baseline(path: string): number {
    const known = this.feet.get(path)
    if (known !== undefined) return known
    const img = this.get(path)
    if (!img) return 64
    // Sheets with a second frame underneath are measured by the first.
    const h = img.height === img.width * 2 ? img.width : img.height
    const c = new OffscreenCanvas(img.width, h).getContext('2d', { willReadFrequently: true })!
    c.drawImage(img, 0, 0)
    const d = c.getImageData(0, 0, img.width, h).data
    let y = h - 1
    for (; y > 0; y--) { let any = false; for (let x = 0; x < img.width; x++) if (d[(y * img.width + x) * 4 + 3] > 20) { any = true; break } if (any) break }
    this.feet.set(path, y + 1)
    return y + 1
  }
}

/** Which part of a character sheet to draw. `step`: 0 standing, 1 or 2 mid-stride. */
export function spriteFrame(s: CharacterSprite, dir: Dir, step: 0 | 1 | 2): { sx: number; sy: number; flip: boolean } {
  const at = (i: number, flip = false) => ({ sx: i * s.frameW, sy: 0, flip })
  const right = dir === 'right'
  const face = dir === 'down' ? 0 : dir === 'up' ? 1 : 2
  switch (s.layout) {
    case 'walk9': return at(step ? 3 + face * 2 + step - 1 : face, right)
    case 'pairs6': return at(face * 2 + (step ? 1 : 0), right)
    case 'grid4': return { sx: [0, 1, 3][step] * s.frameW, sy: { down: 0, left: 1, right: 2, up: 3 }[dir] * s.frameH, flip: false }
    case 'stand3': return at(face, right)
    case 'still': return at(s.still ?? 0)
  }
}
