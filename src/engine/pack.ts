/** One-file form of a project: used for backups, sharing and exported games. */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { PROJECT_FORMAT, type Assets, type Project } from './project'

export function packProject(p: Project, assets: Assets): Uint8Array {
  const files: Zippable = { 'project.json': [strToU8(JSON.stringify(p)), { level: 6 }] }
  // Pictures and audio are compressed already.
  for (const [k, v] of assets) files[`assets/${k}`] = [v, { level: k.endsWith('.song') ? 6 : 0 }]
  return zipSync(files)
}

export function unpackProject(bytes: Uint8Array): { project: Project; assets: Assets } {
  let files: Record<string, Uint8Array>
  try { files = unzipSync(bytes) } catch { throw new Error("This file isn't a game project, or it is damaged.") }
  const json = files['project.json']
  if (!json) throw new Error("This file isn't a game project.")
  const assets: Assets = new Map()
  for (const [k, v] of Object.entries(files)) if (k.startsWith('assets/') && !k.endsWith('/')) assets.set(k.slice(7), v)
  return { project: upgradeProject(JSON.parse(strFromU8(json))), assets }
}

/** Brings projects from older versions up to date; refuses ones from newer versions. */
export function upgradeProject(raw: unknown): Project {
  const p = raw as Project
  if (!p || typeof p !== 'object' || typeof p.format !== 'number' || !p.maps) throw new Error("This file isn't a game project.")
  if (p.format > PROJECT_FORMAT) throw new Error('This project was made with a newer version of the studio. Update the studio to open it.')
  return p
}

/** Only the files a game uses, so unused imports don't bloat the export. */
export function usedAssets(p: Project, assets: Assets): Assets {
  const said = new Set<string>()
  JSON.stringify(p, (_, v) => { if (typeof v === 'string') said.add(v); return v })
  return new Map([...assets].filter(([k]) => said.has(k)))
}
