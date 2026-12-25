/** Turns files people drop in into tilesets, characters, music and maps. */
import { cell, emptyMap, freshId, slug, type CharacterSprite, type GameMap, type LayerName, type Project, type SheetLayout, type Tileset } from '../../engine/project'
import { edit, putAssets, studio } from '../store'

export interface Dropped { name: string; bytes: Uint8Array }
const ext = (n: string) => n.split('.').pop()!.toLowerCase()
export const titleOf = (n: string) => { const s = n.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : 'New' }
export const isImage = (n: string) => /^(png|webp|gif|jpe?g|bmp)$/.test(ext(n))
export const isAudio = (n: string) => /^(ogg|mp3|wav|m4a|flac|opus)$/.test(ext(n))
export const isTiled = (n: string) => /^(tmj|json|tmx)$/.test(ext(n))
export const sizeOf = async (b: Uint8Array) => { const i = await createImageBitmap(new Blob([b as BlobPart])); return { w: i.width, h: i.height } }

/** Free path for a new file. */
export function pathFor(folder: string, name: string) {
  const base = slug(titleOf(name)), e = ext(name)
  let n = 1
  while (studio().assets.has(`${folder}/${base}${n > 1 ? n : ''}.${e}`)) n++
  return `${folder}/${base}${n > 1 ? n : ''}.${e}`
}

/** Best guess at how a character sheet is laid out, from its size alone. */
export function guessSheet(w: number, h: number): { layout: SheetLayout; frameW: number; frameH: number } {
  if (w % 9 === 0 && h >= w / 9 && h <= (w / 9) * 2) return { layout: 'walk9', frameW: w / 9, frameH: h }
  if (w === h * 6) return { layout: 'pairs6', frameW: h, frameH: h }
  if (w % 4 === 0 && h % 4 === 0 && w >= 64 && h >= 64) return { layout: 'grid4', frameW: w / 4, frameH: h / 4 }
  return { layout: 'still', frameW: w, frameH: h }
}
/** Frame size once somebody corrects the layout. */
export const frameFor = (layout: SheetLayout, w: number, h: number) => layout === 'walk9' ? { frameW: Math.floor(w / 9), frameH: h } : layout === 'pairs6' ? { frameW: Math.floor(w / 6), frameH: h } : layout === 'stand3' ? { frameW: Math.floor(w / 3), frameH: h } : layout === 'grid4' ? { frameW: Math.floor(w / 4), frameH: Math.floor(h / 4) } : { frameW: w, frameH: h }

export async function addCharacter(f: Dropped, layout?: SheetLayout): Promise<string> {
  const { w, h } = await sizeOf(f.bytes)
  const g = guessSheet(w, h), path = pathFor('characters', f.name), name = titleOf(f.name)
  const id = freshId(studio().project.characters, name)
  const c: CharacterSprite = { id, name, image: path, layout: layout ?? g.layout, ...(layout ? frameFor(layout, w, h) : { frameW: g.frameW, frameH: g.frameH }) }
  putAssets([[path, f.bytes]])
  edit(`Add ${name}`, (p) => { p.characters[id] = c })
  return id
}

/** Tiles are 16×16. Sheets drawn at 32 are shrunk by dropping every other pixel. */
export async function addTileset(f: Dropped, tileSize: 16 | 32): Promise<string> {
  let bytes = f.bytes
  const img = await createImageBitmap(new Blob([bytes as BlobPart]))
  const k = tileSize / 16
  const columns = Math.floor(img.width / tileSize), rows = Math.floor(img.height / tileSize)
  if (!columns || !rows) throw new Error('That picture is smaller than one tile.')
  if (columns * rows > 0xfffe) throw new Error('That picture has too many tiles. Split it into smaller sheets.')
  let name = f.name
  if (k !== 1 || ext(name) !== 'png') {
    const c = new OffscreenCanvas(columns * 16, rows * 16), g = c.getContext('2d')!
    g.imageSmoothingEnabled = false
    g.drawImage(img, 0, 0, columns * tileSize, rows * tileSize, 0, 0, columns * 16, rows * 16)
    bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    name = name.replace(/\.\w+$/, '.png')
  }
  const path = pathFor('tilesets', name), title = titleOf(f.name), id = freshId(studio().project.tilesets, title)
  const t: Tileset = { id, name: title, image: path, columns, count: columns * rows, kinds: {}, terrains: [], stamps: [] }
  putAssets([[path, bytes]])
  edit(`Add ${title}`, (p) => { p.tilesets[id] = t })
  return id
}

export function addAudio(f: Dropped, kind: 'music' | 'sound'): string {
  const path = pathFor('audio', f.name), name = titleOf(f.name), id = freshId(studio().project.audio, name)
  putAssets([[path, f.bytes]])
  edit(`Add ${name}`, (p) => { p.audio[id] = { name, src: path, kind } })
  return id
}

/* ------------------------------------------------------------- Tiled */

interface TiledSet { firstgid: number; source?: string; image?: string; name?: string; columns?: number; tilewidth?: number; tilecount?: number }
interface TiledMap { width: number; height: number; tilewidth: number; layers: any[]; tilesets: TiledSet[] }

export function parseTiled(text: string, xml: (s: string) => Document): TiledMap {
  if (!text.trim().startsWith('<')) {
    const j = JSON.parse(text)
    if (!Array.isArray(j.layers) || !Array.isArray(j.tilesets)) throw new Error("This isn't a Tiled map.")
    return j
  }
  const root = xml(text).documentElement
  if (root.tagName !== 'map') throw new Error("This isn't a Tiled map.")
  const n = (e: Element, a: string) => Number(e.getAttribute(a) ?? 0)
  const layers = (parent: Element): any[] => [...parent.children].flatMap((l): any[] => {
    if (l.tagName === 'group') return [{ type: 'group', layers: layers(l), visible: l.getAttribute('visible') !== '0' }]
    if (l.tagName !== 'layer') return []
    const d = l.querySelector('data')!
    return [{ type: 'tilelayer', name: l.getAttribute('name') ?? '', visible: l.getAttribute('visible') !== '0', width: n(l, 'width'), height: n(l, 'height'), encoding: d.getAttribute('encoding') ?? '', compression: d.getAttribute('compression') ?? '', data: d.getAttribute('encoding') === 'csv' ? d.textContent!.split(',').map(Number) : d.textContent!.trim() }]
  })
  return { width: n(root, 'width'), height: n(root, 'height'), tilewidth: n(root, 'tilewidth'), layers: layers(root),
    tilesets: [...root.children].filter((e) => e.tagName === 'tileset').map((t) => ({ firstgid: n(t, 'firstgid'), source: t.getAttribute('source') ?? undefined, image: t.querySelector('image')?.getAttribute('source') ?? undefined, name: t.getAttribute('name') ?? undefined })) }
}

/** Our layer for each Tiled tile layer: bottom one is ground, "above" ones cover people. */
export function layerFor(name: string, index: number): LayerName {
  if (/above|over|roof|top|fringe/i.test(name)) return 'over'
  return index === 0 ? 'ground' : 'detail'
}

export function tiledToMap(t: TiledMap, id: string, name: string, slots: { firstgid: number; tileset: Tileset }[]): GameMap {
  const m = emptyMap(id, name, t.width, t.height, slots[0].tileset.id)
  m.tilesets = slots.map((s) => s.tileset.id)
  const flat = (ls: any[]): any[] => ls.flatMap((l) => l.visible === false ? [] : l.type === 'group' ? flat(l.layers) : l.type === 'tilelayer' ? [l] : [])
  flat(t.layers).forEach((l, i) => {
    let data: number[] = l.data
    if (!l.data) throw new Error('This map is endless. In Tiled, turn off "Infinite" in the map properties and save again.')
    if (l.encoding === 'base64' && typeof l.data === 'string') {
      if (l.compression) throw new Error('This map is compressed. In Tiled, set "Tile Layer Format" to CSV and save again.')
      const b = Uint8Array.from(atob(l.data), (c) => c.charCodeAt(0))
      data = [...new Uint32Array(b.buffer)]
    }
    const layer = layerFor(l.name ?? '', i)
    data.forEach((raw, k) => {
      const gid = (raw >>> 0) & 0x1fffffff // top bits are flips, which tiles here don't have
      if (!gid) return
      let slot = -1
      slots.forEach((s, j) => { if (gid >= s.firstgid) slot = j })
      const tile = slot < 0 ? -1 : gid - slots[slot].firstgid
      if (tile >= 0 && tile < slots[slot].tileset.count) m.layers[layer][k] = cell(slot, tile)
    })
  })
  return m
}

/** Tiled map plus its tile pictures, dropped together. */
export async function addTiled(file: Dropped, others: Dropped[]): Promise<string> {
  const xml = (s: string) => new DOMParser().parseFromString(s, 'text/xml')
  const t = parseTiled(new TextDecoder().decode(file.bytes), xml)
  if (t.width > 400 || t.height > 400) throw new Error('This map is too big. The largest size is 400 × 400 tiles.')
  if (t.tilewidth !== 16 && t.tilewidth !== 32) throw new Error('Maps need 16 × 16 or 32 × 32 tiles.')
  const base = (s: string) => s.replace(/^.*[\\/]/, '')
  const find = (s: string) => others.find((o) => o.name === base(s))
  const slots: { firstgid: number; tileset: Tileset }[] = []
  for (const s of t.tilesets.sort((a, b) => a.firstgid - b.firstgid)) {
    let img = s.image
    if (s.source) {
      const f = find(s.source)
      if (!f) throw new Error(`Add ${base(s.source)} as well, and drop all the files together.`)
      const text = new TextDecoder().decode(f.bytes)
      img = text.trim().startsWith('<') ? xml(text).querySelector('image')?.getAttribute('source') ?? undefined : JSON.parse(text).image
    }
    if (!img) throw new Error('A tileset in this map has no single picture, which isn’t supported.')
    const known = Object.values(studio().project.tilesets).find((q) => q.name === titleOf(base(img!)))
    const f = find(img)
    if (!known && !f) throw new Error(`Add ${base(img)} as well, and drop all the files together.`)
    const id = known?.id ?? (await addTileset(f!, t.tilewidth as 16 | 32))
    slots.push({ firstgid: s.firstgid, tileset: studio().project.tilesets[id] })
  }
  if (!slots.length) throw new Error('This map has no tilesets.')
  const name = titleOf(file.name), id = freshId(studio().project.maps, name)
  const m = tiledToMap(t, id, name, slots)
  edit(`Add ${name}`, (p: Project) => { p.maps[id] = m; p.mapOrder.push(id) })
  return id
}
