/** Pictures and letters the game's own screens are made of: box frames, places behind battles, fonts. */
import { useFont } from './font'
import type { Images } from './images'
import type { Art, Assets, Look, Project } from './project'
import { dress } from './ui'

/** A picture may be named by its place in the game's artwork, or be a file of its own. */
export const artOf = (p: Project, v: string | undefined): Art | undefined => (v ? p.art?.[v] : undefined)
export const artFile = (p: Project, v: string | undefined): string => artOf(p, v)?.file ?? v ?? ''

/** Gets the game's look ready; until then, and if something is missing, the built-in one is used. */
export async function wear(p: Project, images: Images, assets: Assets) {
  const look: Look = p.look ?? {}, box = await images.load(artFile(p, look.box))
  dress(look, box)
  const font = artOf(p, look.font), bytes = font && assets.get(font.file)
  try { await useFont(font && bytes ? { ...font, bytes } : null) } catch { await useFont(null) }
}
