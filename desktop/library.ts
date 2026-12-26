/** Asset packs shared by every project: one file each, plus a small index card. */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export class Library {
  constructor(readonly root: string) {}
  private file(id: string, ext: string) { if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('Unknown asset pack.'); return join(this.root, `${id}.${ext}`) }
  async list(): Promise<unknown[]> {
    const out: unknown[] = []
    for (const f of await readdir(this.root).catch(() => [] as string[])) if (f.endsWith('.json')) try { out.push(JSON.parse(await readFile(join(this.root, f), 'utf8'))) } catch { /* half-written: ignore */ }
    return out
  }
  async load(id: string) { return new Uint8Array(await readFile(this.file(id, 'gamepack'))) }
  async save(id: string, card: unknown, bytes: Uint8Array) {
    const to = this.file(id, 'gamepack')
    await mkdir(this.root, { recursive: true })
    await writeFile(`${to}.new`, bytes)
    await rename(`${to}.new`, to)
    await writeFile(this.file(id, 'json'), JSON.stringify(card))
  }
  async remove(id: string) { await rm(this.file(id, 'json'), { force: true }); await rm(this.file(id, 'gamepack'), { force: true }) }
}
