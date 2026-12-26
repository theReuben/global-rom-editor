/** Projects as ordinary folders, so they can be copied, synced or kept in git. */
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { safeName } from './exporter'

interface Info { id: string; title: string; updated: number }
export class Projects {
  private dirs = new Map<string, string>()
  constructor(readonly root: string) {}

  async list(): Promise<(Info & { where: string })[]> {
    await mkdir(this.root, { recursive: true })
    this.dirs.clear()
    const out: (Info & { where: string })[] = []
    for (const d of await readdir(this.root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const where = join(this.root, d.name)
      try {
        const updated = (await stat(join(where, 'project.json'))).mtimeMs
        // studio.json is a small index; the project itself is the truth.
        const j = JSON.parse(await readFile(join(where, 'studio.json'), 'utf8').catch(() => readFile(join(where, 'project.json'), 'utf8')))
        if (typeof j.id !== 'string' || this.dirs.has(j.id)) continue
        this.dirs.set(j.id, where)
        out.push({ id: j.id, title: String(j.title), updated, where })
      } catch { /* not a project */ }
    }
    return out.sort((a, b) => b.updated - a.updated)
  }
  async dir(id: string): Promise<string> {
    if (!this.dirs.has(id)) await this.list()
    const d = this.dirs.get(id)
    if (!d) throw new Error('This project no longer exists.')
    return d
  }
  async load(id: string) {
    const dir = await this.dir(id), base = join(dir, 'assets')
    const assets: [string, Uint8Array][] = []
    const walk = async (d: string): Promise<void> => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const f = join(d, e.name)
        if (e.isDirectory()) await walk(f)
        else if (e.isFile() && !e.name.startsWith('.')) assets.push([relative(base, f).split(sep).join('/'), new Uint8Array(await readFile(f))])
      }
    }
    await walk(base)
    return { json: await readFile(join(dir, 'project.json'), 'utf8'), assets }
  }
  async save(id: string, title: string, json: string, changed: [string, Uint8Array | null][]) {
    let dir = await this.dir(id).catch(() => null)
    if (!dir) {
      const name = safeName(title)
      for (let n = 1; ; n++) { dir = join(this.root, n > 1 ? `${name} ${n}` : name); if (!existsSync(dir)) break }
      await mkdir(dir, { recursive: true })
      this.dirs.set(id, dir)
    }
    const base = resolve(dir, 'assets')
    for (const [k, v] of changed) {
      const f = resolve(base, k)
      if (!f.startsWith(base + sep)) throw new Error('A file in this project has an unsafe name.')
      if (!v) { await rm(f, { force: true }); continue }
      await mkdir(dirname(f), { recursive: true })
      await writeFile(f, v)
    }
    // Pictures first, then swap the project in, so it never points at missing files.
    await writeFile(join(dir, 'project.json.new'), json)
    await rename(join(dir, 'project.json.new'), join(dir, 'project.json'))
    await writeFile(join(dir, 'studio.json'), JSON.stringify({ id, title }))
  }
}
