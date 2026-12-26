import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Source } from './pack'

export function folderSource(root: string): Source {
  const all = readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(root.replace(/\/$/, '').length + 1).replace(/\\/g, '/')).filter((p) => !p.startsWith('.git/'))
  return { list: () => all, read: async (p) => new Uint8Array(readFileSync(join(root, p))) }
}
