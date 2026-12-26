/** A set of imported assets: kept in the library and copied into projects. */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { StoryPack } from './maps'
import type { Art, CharacterSprite, Credit, CustomMove, GameMap, Item, Project, Species, Tileset, Trainer } from '../engine/project'

export interface Pack {
  format: 1
  id: string
  name: string
  version: string
  /** Fingerprint of the content, the same for a folder and a ZIP. */
  hash: string
  species: Record<string, Species>
  characters: Record<string, CharacterSprite>
  trainers: Record<string, Trainer>
  /** Items the Pokémon and trainers above refer to. */
  items: Record<string, Item>
  moves?: Record<string, CustomMove>
  abilities?: Project['abilities']
  tilesets?: Record<string, Tileset>
  /** Places, with links to each other that are kept only where both ends are in a game. */
  maps?: Record<string, GameMap>
  /** Shared events that maps run. */
  events?: Project['events']
  audio?: Project['audio']
  /** Frames, backgrounds and fonts. */
  art?: Record<string, Art>
  /** Recorded move animations. */
  clips?: Project['clips']
  /** What this game has behind battles. */
  look?: Pick<NonNullable<Project['look']>, 'scenes'>
  /** What this game plays for battles and the title. */
  music?: Project['music']
  /** The original story, for people who ask for it. */
  story?: StoryPack
  /** Names for the story switches the maps use. */
  switches?: Record<string, string>
  credits: Credit[]
  /** Things that were skipped or couldn't be matched, in plain words. */
  notes: string[]
}
export type PackFiles = Map<string, Uint8Array>

/** Anything files can be read from: a folder, a ZIP, or a test. */
export interface Source { list(): string[]; read(path: string): Promise<Uint8Array | null> }

export async function hashOf(files: Iterable<[string, Uint8Array]>): Promise<string> {
  const hex = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))].map((x) => x.toString(16).padStart(2, '0')).join('')
  const lines: string[] = []
  for (const [k, v] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) lines.push(`${await hex(v)}  ${k}`)
  return hex(new TextEncoder().encode(lines.join('\n')))
}

/* One file per pack: quick to load, and easy to copy to another computer. */
export function savePack(pack: Pack, files: PackFiles): Uint8Array {
  const z: Zippable = { 'pack.json': [strToU8(JSON.stringify(pack)), { level: 6 }] }
  for (const [k, v] of files) z[`files/${k}`] = [v, { level: k.endsWith('.song') ? 6 : 0 }]
  return zipSync(z)
}
export function openPack(b: Uint8Array): { pack: Pack; files: PackFiles } {
  const z = unzipSync(b)
  if (!z['pack.json']) throw new Error("This isn't an asset library file.")
  const pack = JSON.parse(strFromU8(z['pack.json'])) as Pack
  return { pack, files: new Map(Object.entries(z).filter(([k]) => k.startsWith('files/')).map(([k, v]) => [k.slice(6), v])) }
}
