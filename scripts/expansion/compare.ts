/** Judges a new emerald-expansion version against the approved one. */
import { readTape } from '../../src/engine/battle/clips'
import { SongPlayer, wavSamples } from '../../src/engine/song'
import { inflateSync } from 'node:zlib'
import { Dex } from '@pkmn/sim'
import { BattleSession } from '../../src/engine/battle/session'
import { GameDex } from '../../src/engine/battle/dex'
import { createMon } from '../../src/engine/battle/mon'
import { cellSlot, cellTile, checkProject, joins, LAYERS, STATS, walkBlocks, wildLists, type Block, type Project } from '../../src/engine/project'
import { addFromPack, everything, table, told, wants } from '../../src/import/library'
import type { Pack, PackFiles } from '../../src/import/pack'
import { pngInfo } from '../../src/import/png'
import { blankProject } from '../../src/starter'

export interface Loaded { pack: Pack; files: PackFiles }
export const LIMITS = {
  /** Share of existing Pokémon whose stats, types or abilities may change before a person looks. */
  changedShare: 0.02, changedMin: 10,
  /** Largest move in any one base stat. */
  statJump: 30,
  /** Share of existing Pokémon whose pictures may change. */
  artShare: 0.1, artMin: 30,
  /** Share of the pixels that must differ for a picture to count as redrawn. */
  redrawn: 0.05,
}
/** Far below any real release; catches an importer that silently read half the data. */
export const LEAST = { pokemon: 1000, characters: 80, trainers: 500, moves: 500, maps: 500, people: 2000, 'items on maps': 500, 'presents on maps': 20, songs: 100, sounds: 100, 'maps with music': 450, frames: 15, backgrounds: 15, fonts: 3, 'story steps': 20000, 'story battles': 200, 'story scenes': 200, 'move animations': 800 }

/** Pixels of an indexed, non-interlaced PNG as RGBA numbers (0 = see-through). */
export function pixels(b: Uint8Array): Uint32Array {
  const i = pngInfo(b)
  if (!i?.indexed || (i.depth !== 4 && i.depth !== 8) || b[28] !== 0) throw new Error('not a 16-colour picture')
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), data: Uint8Array[] = []
  let pal = new Uint8Array(), clear = new Uint8Array()
  for (let p = 8; p + 12 <= b.length;) { const n = v.getUint32(p), t = String.fromCharCode(...b.subarray(p + 4, p + 8)), d = b.subarray(p + 8, p + 8 + n); if (t === 'IDAT') data.push(d); if (t === 'PLTE') pal = Uint8Array.from(d); if (t === 'tRNS') clear = Uint8Array.from(d); p += 12 + n }
  const raw = inflateSync(Buffer.concat(data)), row = Math.ceil((i.w * i.depth) / 8), out = new Uint32Array(i.w * i.h)
  if (raw.length < (row + 1) * i.h) throw new Error('cut short')
  let up = new Uint8Array(row)
  for (let y = 0; y < i.h; y++) {
    const f = raw[y * (row + 1)], cur = Uint8Array.from(raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)))
    for (let x = 0; x < row; x++) {
      const a = x ? cur[x - 1] : 0, u = up[x], c = x ? up[x - 1] : 0
      if (f === 1) cur[x] += a
      else if (f === 2) cur[x] += u
      else if (f === 3) cur[x] += (a + u) >> 1
      else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); cur[x] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c }
    }
    up = cur
    for (let x = 0; x < i.w; x++) { const k = i.depth === 8 ? cur[x] : (cur[x >> 1] >> (x & 1 ? 0 : 4)) & 15; out[y * i.w + x] = (clear[k] ?? 255) === 0 ? 0 : ((255 << 24) | (pal[k * 3] << 16) | (pal[k * 3 + 1] << 8) | pal[k * 3 + 2]) >>> 0 }
  }
  return out
}

const label = (s: { name: string; form?: string }) => (s.form ? `${s.name} (${s.form})` : s.name)
export const counts = (p: Pack) => ({ pokemon: Object.keys(p.species).length, characters: Object.keys(p.characters).filter((c) => !c.startsWith('mon-')).length, trainers: Object.keys(p.trainers).length, maps: Object.keys(p.maps ?? {}).length })
export const movesUsed = (p: Pack) => new Set([...Object.values(p.species).flatMap((s) => s.learnset.map((l) => l.move)), ...Object.values(p.trainers).flatMap((t) => t.party.flatMap((m) => m.moves))])

/** What stands on the maps: a whole region can go quiet without a single broken reference. */
export function onMaps(p: Pack) {
  const all = Object.values(p.maps ?? {}).flatMap((m) => m.objects), heard = Object.values(p.audio ?? {})
  return { people: all.filter((o) => o.kind === 'character').length, 'items on maps': all.filter((o) => o.kind === 'item').length, 'presents on maps': all.filter((o) => 'script' in o && [...walkBlocks(o.script)].some((b) => b.t === 'giveItem')).length, songs: heard.filter((a) => a.kind === 'music').length, sounds: heard.filter((a) => a.kind === 'sound').length, 'maps with music': Object.values(p.maps ?? {}).filter((m) => p.audio?.[m.music]).length }
}

/** The original story: how much of it came across. */
const tale = (p: Pack) => {
  const all = Object.values(p.story?.objects ?? {}).flat().flatMap((o) => ('script' in o ? [...walkBlocks(o.script)] : []))
  return { 'story steps': all.length, 'story battles': all.filter((b) => b.t === 'trainerBattle').length, 'story scenes': Object.values(p.story?.objects ?? {}).flat().filter((o) => o.kind === 'trigger' && (o.when ?? 'step') !== 'before').length }
}
const screens = (p: Pack) => { const n = (u: string) => Object.values(p.art ?? {}).filter((a) => a.use === u).length; return { frames: n('frame'), backgrounds: n('scene'), fonts: n('font') } }

/** Things that must be right in any version. Empty means good. */
export function faults({ pack, files }: Loaded): string[] {
  const out: string[] = [], n = { ...counts(pack), moves: movesUsed(pack).size, ...onMaps(pack), ...screens(pack), ...tale(pack), 'move animations': Object.keys(pack.clips ?? {}).length }
  for (const [k, least] of Object.entries(LEAST)) if (n[k as keyof typeof n] < least) out.push(`Only ${n[k as keyof typeof n]} ${k} were read; at least ${least} were expected.`)
  const bad = new Map<string, string[]>(), say = (kind: string, what: string) => bad.set(kind, [...(bad.get(kind) ?? []), what])
  const look = (path: string | undefined, who: string, what: string, ok: (w: number, h: number) => boolean) => {
    const b = path ? files.get(path) : undefined, i = b && pngInfo(b)
    if (!b || !i) return say(`Missing ${what}`, who)
    if (!ok(i.w, i.h)) return say(`Wrong size for ${what}`, `${who} (${i.w}×${i.h})`)
    try { if (!pixels(b).some((c) => c)) say(`Empty ${what}`, who) } catch (e) { say(`Unreadable ${what}`, `${who}: ${(e as Error).message}`) }
  }
  for (const a of Object.values(pack.audio ?? {})) {
    if ([a.src, ...(a.samples ?? [])].some((f) => !files.get(f)?.length)) { say('Songs with a missing recording', a.name); continue }
    const p = new SongPlayer(JSON.parse(new TextDecoder().decode(files.get(a.src)!)), a.samples!.map((f) => wavSamples(files.get(f)!)), 8000), l = new Float32Array(8000), r = new Float32Array(8000)
    let loud = 0
    for (let s = 0; s < 6 && !loud; s++) { p.render(l, r); for (let i = 0; i < l.length; i++) loud = Math.max(loud, Math.abs(l[i]), Math.abs(r[i])) }
    if (!(loud > 0.001 && loud < 4)) say('Songs that are silent or broken', a.name)
  }
  const tunes = [...Object.values(pack.maps ?? {}), ...Object.values(pack.trainers)].filter((x) => x.music && !x.music.startsWith('chip:') && !pack.audio?.[x.music])
  for (const x of tunes) say('Music that isn’t there', x.name)
  for (const s of Object.values(pack.species)) if (s.cry && !wavSamples(files.get(s.cry) ?? new Uint8Array(12)).some((v) => v)) say('Cries that are missing or silent', s.name)
  const battle = (w: number, h: number) => w === 64 && (h === 64 || h === 128)
  for (const s of Object.values(pack.species)) {
    const who = label(s)
    look(s.sprites.front, who, 'front picture', battle); look(s.sprites.back, who, 'back picture', battle); look(s.sprites.icon, who, 'icon', (w, h) => w === 32 && h === 64)
    if (s.sprites.shinyFront) look(s.sprites.shinyFront, who, 'shiny picture', battle)
    if (STATS.some((k) => !(s.stats[k] >= 1 && s.stats[k] <= 255))) say('Impossible stats', who)
    if (!s.types.length || s.types.some((t) => !Dex.types.get(t).exists)) say('Unknown type', who)
    if (s.abilities.some((a) => a && !Dex.abilities.get(a).exists)) say('Unknown ability', who)
    for (const l of s.learnset) if (!Dex.moves.get(l.move).exists) say('Unknown move', `${who}: ${l.move}`)
    for (const f of s.forms ?? []) if (!pack.species[f.to] || (f.item && !pack.items[f.item])) say('A battle form is broken', who)
    for (const m of s.mega ?? []) if (!pack.species[m.to] || (m.item && pack.items[m.item]?.effect.kind !== 'mega')) say('Mega Evolution is broken', who)
    for (const e of s.evolutions) { if (!pack.species[e.to]) say('Evolution leads nowhere', who); if (e.item && !pack.items[e.item]) say('Evolution item missing', who)
      for (const n of e.needs ?? []) if (((n.k === 'hold' || n.k === 'bag') && !pack.items[n.item]) || (n.k === 'member' && !pack.species[n.species])) say('Evolution condition is broken', who) }
  }
  for (const c of Object.values(pack.characters)) look(c.image, c.name, 'character picture', (w, h) => h === c.frameH && w % c.frameW === 0)
  for (const t of Object.values(pack.trainers)) { look(t.sprite, `${t.title} ${t.name}`, 'trainer picture', (w, h) => w === 64 && h === 64); if (!t.party.length || t.party.some((m) => !pack.species[m.species] || (m.item && !pack.items[m.item]))) say('Trainer team is broken', t.name) }
  for (const a of Object.values(pack.art ?? {})) look(a.file, a.name, a.use === 'scene' ? 'background' : a.use, (w, h) => (a.use === 'frame' ? w === 24 && h === 24 : a.use === 'scene' ? w === 240 && h === 112 : w === 256 && h === 256))
  for (const v of Object.values(pack.look?.scenes ?? {})) if (!pack.art?.[v]) say('Background that isn’t there', v)
  for (const c of Object.values(pack.clips ?? {})) {
    for (const x of c.pics) look(x.file, `${c.name}: ${x.name}`, 'move picture', (w, h) => w === x.w && h % x.h === 0)
    for (const x of c.backs) if (!files.get(x)) say('Move background that isn’t there', c.name)
    if (c.sounds.some((x) => !pack.audio?.[x])) say('Move sound that isn’t there', c.name)
    const b = files.get(c.file), t = b && readTape(b)
    if (!t || [t.you, t.foe].some((k) => k.f < 2 || k.p.some((q) => q[0] >= c.pics.length) || !(k.p.length || k.b.length || k.l.length || k.s.length || [...k.u, ...k.t].some(Array.isArray)))) say('Move animation with nothing in it', c.name)
  }
  const maps = pack.maps ?? {}, sets = pack.tilesets ?? {}
  for (const t of Object.values(sets)) look(t.image, t.name, 'tile picture', (w, h) => w === t.columns * 16 && (w / 16) * (h / 16) >= Math.max(t.count, ...Object.values(t.moving ?? {}).flatMap((m) => m.frames.map((f) => f + 1))))
  for (const m of Object.values(maps)) {
    if (m.tilesets.some((t) => !sets[t])) { say('Map without its tiles', m.name); continue }
    for (const l of LAYERS) if (m.layers[l].length !== m.w * m.h || m.layers[l].some((v) => v && !(cellTile(v) < (sets[m.tilesets[cellSlot(v)]]?.count ?? 0)))) say('Map with broken tiles', m.name)
    for (const c of joins(m)) if (!maps[c.map]) say('Map joined to nothing', m.name)
    for (const o of m.objects) if (o.x < 0 || o.y < 0 || o.x >= m.w || o.y >= m.h ? false : (o.kind === 'door' && o.to && !maps[o.to.map]) || (o.kind === 'item' && !pack.items[o.item]) || (o.kind === 'character' && (!pack.characters[o.sprite] || (o.trainer && !pack.trainers[o.trainer.id])))) say('Broken thing on a map', `${m.name}: ${o.name}`)
    if (wildLists(m).some((l) => l.some((e) => !pack.species[e.species]))) say('Unknown wild Pokémon', m.name)
  }
  if (pack.story) {
    const whole = told(pack), scripts: [string, Block[]][] = [...Object.entries(pack.story.objects).flatMap(([m, l]) => l.flatMap((o): [string, Block[]][] => ('script' in o ? [[`${maps[m]?.name}: ${o.name}`, o.script]] : []))), ...Object.values(pack.story.events).map((e): [string, Block[]] => [e.name, e.script])]
    for (const [who, l] of scripts) for (const [k, id] of wants(l)) if (id && !id.startsWith('@') && !table(whole, k)[id] && !(k === 'moves' && Dex.moves.get(id).exists)) say('Story event with something missing', `${who} (${id})`)
    for (const [m, l] of Object.entries(pack.story.objects)) for (const o of l) if (o.kind === 'character' && (!pack.characters[o.sprite] || o.looks?.some((x) => !pack.characters[x.sprite]))) say('Nobody to show in the story', `${maps[m]?.name}: ${o.name}`)
    for (const b of pack.story.badges) look(b.icon, b.name, 'badge', (w, h) => w === 16 && h === 16)
  }
  for (const [k, l] of bad) out.push(`${k} (${l.length}): ${l.slice(0, 15).join(', ')}${l.length > 15 ? '…' : ''}`)
  if (!pack.credits.some((c) => /art/.test(c.what)) || !pack.credits.some((c) => /contributors/.test(c.what))) out.push('The credits could not be read.')
  return out
}

/** Differences a person should look at before everyone gets them. */
export function concerns(old: Loaded, now: Loaded): { hold: string[]; summary: string[] } {
  const hold: string[] = [], summary: string[] = []
  const list = (l: string[]) => l.slice(0, 40).join(', ') + (l.length > 40 ? `, and ${l.length - 40} more` : '')
  for (const [k, noun] of [['species', 'Pokémon'], ['characters', 'characters'], ['trainers', 'trainers'], ['maps', 'maps'], ['art', 'frames, backgrounds and fonts'], ['clips', 'move animations']] as const) {
    const a = (old.pack[k] ?? {}) as Record<string, { name: string }>, b = (now.pack[k] ?? {}) as Record<string, { name: string }>
    const gone = Object.keys(a).filter((i) => !b[i]), added = Object.keys(b).filter((i) => !a[i])
    if (gone.length) hold.push(`${gone.length} ${noun} removed: ${list(gone.map((i) => label(a[i])))}`)
    if (added.length) summary.push(`${added.length} ${noun} added: ${list(added.map((i) => label(b[i])))}`)
  }
  const [a, b] = [{ ...onMaps(old.pack), ...tale(old.pack) }, { ...onMaps(now.pack), ...tale(now.pack) }]
  for (const k of Object.keys(a) as (keyof typeof a)[]) if (b[k] < a[k] * 0.98) hold.push(`Fewer ${k}: ${a[k]} before, ${b[k]} now`)
  const both = Object.keys(old.pack.species).filter((i) => now.pack.species[i])
  const changed: string[] = [], jumps: string[] = [], lost: string[] = [], mute: string[] = [], redrawn: string[] = []
  for (const i of both) {
    const a = old.pack.species[i], b = now.pack.species[i], who = label(b)
    if (JSON.stringify([STATS.map((k) => a.stats[k]), a.types, a.abilities]) !== JSON.stringify([STATS.map((k) => b.stats[k]), b.types, b.abilities])) changed.push(who)
    for (const k of STATS) if (Math.abs(a.stats[k] - b.stats[k]) > LIMITS.statJump) jumps.push(`${who} ${k} ${a.stats[k]}→${b.stats[k]}`)
    let drawn = false
    for (const [k, path] of Object.entries(a.sprites)) {
      if (!path) continue
      const was = old.files.get(path), is = now.files.get((b.sprites as Record<string, string | undefined>)[k] ?? '')
      if (!is) { lost.push(`${who} ${k}`); continue }
      if (was && !Buffer.from(was).equals(is) && differs(was, is)) drawn = true
    }
    if (drawn) redrawn.push(who)
    if (a.cry && !b.cry) mute.push(who)
  }
  if (mute.length) hold.push(`${mute.length} cries removed: ${list(mute)}`)
  if (lost.length) hold.push(`${lost.length} pictures removed: ${list(lost)}`)
  if (jumps.length) hold.push(`Base stats that moved by more than ${LIMITS.statJump}: ${list(jumps)}`)
  const most = (share: number, least: number) => Math.max(least, both.length * share)
  if (changed.length) (changed.length > most(LIMITS.changedShare, LIMITS.changedMin) ? hold : summary).push(`${changed.length} Pokémon with changed stats, types or abilities: ${list(changed)}`)
  if (redrawn.length) (redrawn.length > most(LIMITS.artShare, LIMITS.artMin) ? hold : summary).push(`${redrawn.length} Pokémon with redrawn pictures: ${list(redrawn)}`)
  const fresh = now.pack.notes.filter((n) => !n.startsWith('Parts of the original story') && !old.pack.notes.includes(n))
  if (fresh.length) hold.push(`New things the importer had to leave out: ${fresh.join('; ')}`)
  return { hold, summary }
}
function differs(a: Uint8Array, b: Uint8Array): boolean {
  const [x, y] = [pixels(a), pixels(b)]
  if (x.length !== y.length) return true
  let n = 0, solid = 0
  for (let i = 0; i < x.length; i++) { if (x[i] || y[i]) solid++; if (x[i] !== y[i]) n++ }
  return n > solid * LIMITS.redrawn
}

/** A game made only of the new assets. */
export function sampleGame({ pack, files }: Loaded): { project: Project; files: PackFiles } {
  const blank = { ...blankProject('Sample'), species: {}, trainers: {} }
  const r = addFromPack(blank, pack, files, { ...everything(pack), maps: Object.keys(pack.maps ?? {}) })
  const map = r.project.maps[r.project.mapOrder[0]]
  map.encounters.list = []; delete map.water; delete map.fishing
  return { project: r.project, files: new Map(r.files) }
}

/** Puts every Pokémon in a short battle, and every trainer's team into the simulator. */
export function battleAll(p: Project): string[] {
  const gd = new GameDex(p), out: string[] = [], all = Object.values(p.species)
  let seed = 1
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), seed / 2 ** 32)
  const fight = (who: string, foes: ReturnType<typeof createMon>[], you: string, trainer: Project['trainers'][string] | null, turns: number) => {
    try {
      const s = new BattleSession(p, gd, { party: [createMon(p, you, 50, gd.ppOf, { random })], foes, trainer, seed: [1, 2, 3, 4], random })
      s.start()
      for (let i = 0; i < turns && s.waiting === 'action'; i++) s.act({ kind: 'move', slot: Math.max(0, s.moves().findIndex((m) => !m.disabled)) })
    } catch (e) { out.push(`${who}: ${(e as Error).message}`) }
  }
  all.forEach((s, i) => fight(label(s), [createMon(p, all[(i * 7 + 13) % all.length].id, 50, gd.ppOf, { random })], s.id, null, 2))
  for (const t of Object.values(p.trainers)) fight(`Trainer ${t.name}`, t.party.map((m) => createMon(p, m.species, m.level, gd.ppOf, { random, ...(m.moves.length ? { moves: m.moves } : {}) })), all[0].id, t, 1)
  return out
}
export const problems = (p: Project, files: PackFiles) => checkProject(p, new Map(files)).filter((x) => x.severity === 'error' || /no front sprite|evolves into|has no sprite/.test(x.text)).map((x) => x.text)
