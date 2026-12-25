import { unzipSync } from 'fflate'
import { wanted } from './expansion'
import type { Source } from './pack'

/** Reads a downloaded ZIP, unpacking only the files the importer uses. */
export function zipSource(zip: Uint8Array): Source {
  let files: Record<string, Uint8Array>
  // GitHub's ZIPs wrap everything in one folder.
  try { files = unzipSync(zip, { filter: (f) => f.originalSize < 20e6 && (wanted(f.name) || wanted(f.name.slice(f.name.indexOf('/') + 1))) }) } catch { throw new Error("This ZIP couldn't be read. It may not have finished downloading.") }
  return { list: () => Object.keys(files), read: async (p) => files[p] ?? null }
}
