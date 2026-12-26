/**
 * The emerald-expansion version this studio offers. The weekly check edits
 * `community/emerald-expansion.json`; every copy of the app reads it from
 * GitHub, so a new version (or a rollback) needs no app release.
 */
export const EXPANSION_REPO = 'rh-hideout/pokeemerald-expansion'
export const APPROVED_URL = 'https://raw.githubusercontent.com/theReuben/global-rom-editor/main/community/emerald-expansion.json'

export interface Approved {
  version: string
  /** Exact commit, so a moved tag can't change what is downloaded. */
  commit: string
  /** Checksum and size in bytes of the ZIP GitHub serves for that commit. */
  sha256: string
  /** Checksum of the files inside, so a repacked but identical ZIP can be recognised. */
  content: string
  size: number
  approved: string
  counts: { pokemon: number; characters: number; trainers: number; maps?: number }
}
export interface ApprovedFile {
  /** Change this one line to `"previous"` to roll everyone back. */
  use: 'current' | 'previous'
  current: Approved
  previous: Approved | null
}
export const zipUrl = (a: Pick<Approved, 'commit'>) => `https://codeload.github.com/${EXPANSION_REPO}/zip/${a.commit}`
export const pageUrl = (a: Pick<Approved, 'version'>) => `https://github.com/${EXPANSION_REPO}/releases/tag/expansion%2F${a.version}`

function good(a: any): a is Approved {
  return !!a && /^\d+\.\d+\.\d+$/.test(a.version) && /^[0-9a-f]{40}$/.test(a.commit) && /^[0-9a-f]{64}$/.test(a.sha256) && /^[0-9a-f]{64}$/.test(a.content) && Number.isInteger(a.size) && a.size > 0 && a.size < 1e9 && ['pokemon', 'characters', 'trainers'].every((k) => Number.isInteger(a.counts?.[k]))
}
/** Checks the file before trusting it; null if anything is off. */
export function readApproved(raw: unknown): ApprovedFile | null {
  const f = raw as ApprovedFile
  if (!f || (f.use !== 'current' && f.use !== 'previous') || !good(f.current) || (f.previous !== null && !good(f.previous))) return null
  return f.use === 'previous' && !f.previous ? null : f
}
export const inUse = (f: ApprovedFile): Approved => (f.use === 'previous' && f.previous ? f.previous : f.current)
export const newer = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false }
