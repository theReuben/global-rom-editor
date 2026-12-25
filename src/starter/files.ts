/** The starter art itself; separate so scripts can use the projects without a bundler. */
import type { Assets } from '../engine/project'

const urls = import.meta.glob('./assets/**/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>

/** The pictures a new project starts with. */
export async function starterAssets(): Promise<Assets> {
  const out: Assets = new Map()
  await Promise.all(Object.entries(urls).map(async ([k, url]) => out.set(k.replace('./assets/', ''), new Uint8Array(await (await fetch(url)).arrayBuffer()))))
  return out
}
export const starterAssetPaths = Object.keys(urls).map((k) => k.replace('./assets/', ''))
