/** The game's own look, and its types. */
import { useEffect, useRef, useState } from 'react'
import { freshId, typeId, typesOf, type Art, type Look, type Project, type SceneKind } from '../engine/project'
import { artFile, artOf, wear } from '../engine/art'
import { baseDex } from '../engine/battle/dex'
import { drawText } from '../engine/font'
import { Images } from '../engine/images'
import { dress, DRESS, panel, TYPE_COLORS } from '../engine/ui'
import { ImageSlot } from './database/Database'
import { pathFor, sizeOf, titleOf, type Dropped } from './assets/import'
import { AddFromLibrary } from './library/Library'
import { edit, putAssets, studio, useProject, useStudio } from './store'
import { Button, Check, Dialog, FileButton, Icon, IconButton, NumberField, Pic, toast, useDrop } from './ui'

const SCENES: [SceneKind, string][] = [['field', 'Fields'], ['water', 'Water'], ['cave', 'Caves'], ['indoor', 'Indoors']]
const STYLES: { name: string; look: Pick<Look, 'paper' | 'frame' | 'ink'> }[] = [
  { name: 'Classic', look: {} }, { name: 'Night', look: { paper: '#28283c', frame: '#8c7cd8', ink: '#f0f0fa' } }, { name: 'Leaf', look: { paper: '#f8fcf0', frame: '#58a058', ink: '#30482c' } }, { name: 'Parchment', look: { paper: '#f8ecd0', frame: '#a87848', ink: '#503820' } },
]
const COLOURS = [['paper', 'Inside'], ['frame', 'Frame'], ['ink', 'Writing']] as const
const TIMES: { style: Look['style']; view: Project['view']; name: string; note: string }[] = [
  { style: undefined, view: 'classic', name: 'Game Boy Advance', note: 'Like Generation 3: framed boxes on a 3:2 screen.' }, { style: 'gen4', view: 'ds', name: 'DS', note: 'Like Generation 4: round boxes and soft shadows on a 4:3 screen.' }, { style: 'gen5', view: 'ds', name: 'Later DS', note: 'Like Generation 5: dark, see-through boxes, and Pokémon that keep moving in battle.' },
]

export function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="colour"><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /><span>{label}</span></label>
}

type Use = Art['use']
const SAYS_USE: Record<Use, { one: string; none: string; hint: string; accept: string }> = {
  frame: { one: 'frame', none: 'Plain, in your colours', hint: 'A frame is one small picture of 3 × 3 squares: corners, edges and middle. 24 × 24 is the Game Boy Advance size.', accept: 'image/*' },
  scene: { one: 'background', none: 'The built-in one', hint: 'Any picture works. It fills the space above the text box.', accept: 'image/*' },
  font: { one: 'font', none: 'The built-in font', hint: 'Pixel fonts look best. Use a font file (TTF, OTF or WOFF), or a picture of letters in computer order, 16 across.', accept: '.ttf,.otf,.woff,.woff2,image/png' },
  picture: { one: 'picture', none: 'None', hint: 'Any picture works.', accept: 'image/*' },
}
/** Adds a file as artwork; says what's wrong if it can't be used. */
export async function addArt(use: Use, f: Dropped): Promise<string> {
  const font = /\.(ttf|otf|woff2?)$/i.test(f.name)
  if (use !== 'font' && !/\.(png|webp|gif|jpe?g|bmp)$/i.test(f.name)) throw new Error('Please choose a picture, such as a PNG.')
  if (!font) {
    const { w, h } = await sizeOf(f.bytes).catch(() => { throw new Error("That picture couldn't be opened.") })
    if (use === 'frame' && (w % 3 || h % 3 || w > 48 || h > 48 || w < 9 || h < 9)) throw new Error('A frame needs 3 × 3 equal squares, and can be up to 48 × 48. 24 × 24 is usual.')
    if (use === 'font' && (w % 16 || ![6, 8, 16].some((n) => h % n === 0))) throw new Error('A letter sheet needs 16 letters across, and 6, 8 or 16 rows.')
  }
  const p = studio().project, name = titleOf(f.name), id = freshId(p.art ?? {}, name), file = pathFor('art', f.name)
  putAssets([[file, f.bytes]])
  edit(`Add ${name}`, (d) => { (d.art ??= {})[id] = { id, name, use, file, ...(font ? { size: 10 } : {}) } })
  return id
}

/** A button that shows what's chosen and opens all the choices. */
export function ArtSlot({ use, label, value, size = 96, none = SAYS_USE[use].none, onSet }: { use: Use; label: string; value: string | undefined; size?: number; none?: string; onSet: (v: string | undefined) => void }) {
  const p = useProject(), [open, setOpen] = useState(false), [library, setLibrary] = useState(false), says = SAYS_USE[use]
  const all = Object.values(p.art ?? {}).filter((a) => a.use === use), file = artFile(p, value)
  const take = (f: Dropped[]) => void addArt(use, f[0]).then((id) => { onSet(id); setOpen(false) }, (e) => toast((e as Error).message, { tone: 'error' }))
  const { over, props } = useDrop(take)
  const pick = (v: string | undefined) => { onSet(v); setOpen(false) }
  const own = value && !artOf(p, value)
  return <div className={`imageslot ${over ? 'over' : ''}`} {...props}>
    <button type="button" className="frame" style={{ width: size + 12, height: size + 12 }} aria-label={`${label}: ${artOf(p, value)?.name ?? (own ? 'your picture' : none)}. Change`} onClick={() => setOpen(true)}>{use === 'font' ? <span className="bigletter">Aa</span> : file && studio().assets.has(file) ? <Pic path={file} size={size} /> : <Icon name="image" size={26} />}</button>
    <strong>{label}</strong><small>{artOf(p, value)?.name ?? (own ? 'Your picture' : none)}</small>
    {open && !library && <Dialog title={`Choose a ${says.one}`} size="large" onClose={() => setOpen(false)} actions={<><FileButton icon="import" label="Use your own file" accept={says.accept} onFiles={take} /><Button icon="folder" onClick={() => setLibrary(true)}>Add from library</Button>{artOf(p, value) && <Button icon="trash" onClick={() => { const name = artOf(p, value)!.name; edit(`Remove ${name}`, (d) => { delete d.art![value!] }); onSet(undefined); setOpen(false); toast(`${name} removed from this game.`, { undo: true }) }}>Remove from game</Button>}<span className="spring" /><Button onClick={() => setOpen(false)}>Close</Button></>}>
      <p className="hint">{says.hint}</p>
      <div className="cards small artcards"><button type="button" className="card" aria-pressed={!value} onClick={() => pick(undefined)}><Icon name="x" size={24} /><strong>{none}</strong></button>
        {own && <button type="button" className="card" aria-pressed="true" onClick={() => setOpen(false)}><Pic path={value} size={72} /><strong>Your picture</strong></button>}
        {all.map((a) => <button key={a.id} type="button" className="card" aria-pressed={a.id === value} onClick={() => pick(a.id)}>{use === 'font' ? <FontSample a={a} /> : <Pic path={a.file} size={72} />}<strong>{a.name}</strong></button>)}</div>
      {!all.length && <p>There are no other {says.one}s in this game yet. Emerald Expansion has some, or use your own file.</p>}
    </Dialog>}
    {library && <AddFromLibrary kind="art" onClose={() => setLibrary(false)} />}
  </div>
}
/** The first letters of a sheet, straight from the picture. */
function FontSample({ a }: { a: Art }) {
  if (!a.letters || !a.cell) return <span className="bigletter">Aa</span>
  const per = 16, [w, h] = a.cell
  return <span className="fontsample">{[...'Pika'].map((c, i) => { const [n, wide] = a.letters![c] ?? [0, 0]; return wide ? <Pic key={i} path={a.file} sx={(n % per) * w} sy={Math.floor(n / per) * h} sw={wide} sh={h} size={32} /> : null })}</span>
}

/** The text box as players will see it. */
function BoxPreview() {
  const p = useProject(), ref = useRef<HTMLCanvasElement>(null), rev = useStudio((s) => s.assetRev)
  useEffect(() => {
    let on = true
    const { assets } = studio()
    void wear(p, new Images(assets), assets).then(() => {
      const c = ref.current?.getContext('2d')
      if (!on || !c) return
      c.imageSmoothingEnabled = false
      c.fillStyle = '#88c070'; c.fillRect(0, 0, 240, 92)
      panel(c, 176, 4, 58, 40); drawText(c, 'Yes', 194, 13); drawText(c, 'No', 194, 27)
      panel(c, 4, 46, 232, 42); drawText(c, 'This is how your game will look.', 16, 56); drawText(c, 'Pokémon, Lv 25, $1,480!', 16, 70)
    })
    return () => { on = false; dress(p.look) }
  }, [p.look, p.art, rev])
  return <canvas ref={ref} className="boxpreview" width={240} height={92} role="img" aria-label="Preview of a text box and a menu" />
}

export function LookSection() {
  const p = useProject(), look = p.look ?? {}, font = artOf(p, look.font)
  const set = (label: string, fn: (l: Look) => void, key = '') => edit(label, (d) => { fn((d.look ??= {})) }, key && `look:${key}`)
  const base = DRESS[look.style ?? 'gen3']
  return <section><h2>Look</h2>
    <h3>Style</h3><p className="hint">Changes the screen's shape, the boxes and the way things are drawn. Your maps and pictures stay as they are.</p>
    <div className="cards">{TIMES.map((t) => { const on = look.style === t.style; return <button key={t.name} type="button" className={`card ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => edit(`Use the ${t.name} style`, (d) => { const l = (d.look ??= {}); if (t.style) l.style = t.style; else delete l.style; d.view = t.view; delete l.paper; delete l.frame; delete l.ink })}><strong>{t.name}</strong><small>{t.note}</small></button> })}</div>
    <h3>Title screen</h3><div className="row"><ImageSlot label="Title picture" path={look.title} target="look/title.png" size={150} onSet={(v) => set('Change title picture', (l) => { l.title = v })} />
      {look.title ? <div><Check label="The picture already has the game's name on it" checked={!!look.titleHasName} onChange={(v) => set('Change title', (l) => { l.titleHasName = v || undefined })} /><Button small onClick={() => set('Remove title picture', (l) => { delete l.title; delete l.titleHasName })}>Use the drawn title screen</Button></div> : <p className="hint">Without one, the first three Pokémon stand under the game's name.</p>}</div>
    <h3>Text boxes and menus</h3><div className="row wrap lookrow"><BoxPreview />
      <ArtSlot use="frame" label="Frame" value={look.box} size={48} onSet={(v) => set('Change frame', (l) => { l.box = v })} />
      <ArtSlot use="font" label="Font" value={look.font} size={48} onSet={(v) => set('Change font', (l) => { l.font = v })} />
      {font?.size !== undefined && <NumberField label="Font size" value={font.size} min={6} max={20} onChange={(v) => edit('Change font size', (d) => { d.art![font.id].size = v }, `font:${font.id}`)} />}</div>
    {look.box && <p className="hint">This frame brings its own inside and border. “Writing” still changes the text.</p>}<div className="row wrap">{STYLES.map((s) => <button key={s.name} type="button" className="boxstyle" aria-pressed={COLOURS.every(([k]) => look[k] === s.look[k])} onClick={() => set('Change text boxes', (l) => { for (const [k] of COLOURS) { if (s.look[k]) l[k] = s.look[k]; else delete l[k] } })} style={{ background: s.look.paper ?? '#fcfcff', borderColor: s.look.frame ?? '#5c7cb8', color: s.look.ink ?? '#403c50' }}>{s.name}</button>)}
      {COLOURS.map(([k, name]) => <Colour key={k} label={name} value={look[k] ?? base[k]} onChange={(v) => set('Change colours', (l) => { l[k] = v }, k)} />)}</div>
    <h3>Behind battles</h3><p className="hint">A map can also have its own, under Map settings.</p>
    <div className="row wrap">{SCENES.map(([k, name]) => <ArtSlot key={k} use="scene" label={name} value={look.scenes?.[k]} onSet={(v) => set('Change battle picture', (l) => { l.scenes = { ...l.scenes }; if (v) l.scenes[k] = v; else delete l.scenes[k] })} />)}</div>
  </section>
}

/** How well one type hits another, before and after the game's own changes. */
export function matchup(p: Project, from: string, to: string): number {
  const own = p.matchups?.[from]?.[to]
  if (own !== undefined) return own
  // Older rules differ in places; newer types keep their newest match-ups there.
  const old = baseDex(p.rules.mechanics).types.get(to), v = (old.exists && !old.isNonstandard ? old.damageTaken?.[from] : undefined) ?? baseDex(9).types.get(to).damageTaken?.[from]
  return v === 1 ? 2 : v === 2 ? 0.5 : v === 3 ? 0 : 1
}
const NEXT: Record<string, number> = { 1: 2, 2: 0.5, 0.5: 0, 0: 1 }, MARK: Record<string, string> = { 1: '', 2: '2', 0.5: '½', 0: '0' }, SAYS: Record<string, string> = { 1: 'normal damage', 2: 'double damage', 0.5: 'half damage', 0: 'no damage' }

export function TypesSection() {
  const p = useProject(), [chart, setChart] = useState(false), all = typesOf(p)
  const remove = (id: string) => {
    const uses = Object.values(p.species).filter((s) => s.types.includes(id)).length + Object.values(p.moves).filter((m) => m.type === id).length
    if (uses) return toast(`${uses} Pokémon or moves still have this type. Change those first.`, { tone: 'error' })
    edit('Delete type', (d) => { d.types = d.types!.filter((t) => t.id !== id); if (d.matchups) { delete d.matchups[id]; for (const r of Object.values(d.matchups)) delete r[id] } })
  }
  const colour = (id: string) => p.types?.find((t) => t.id === id)?.color ?? TYPE_COLORS[id] ?? '#888888'
  return <section><h2>Types</h2><p className="hint">Add types of your own, and change what beats what.</p>
    {(p.types ?? []).map((t, i) => <div className="row typerow" key={t.id}><input type="color" aria-label={`Colour of ${t.name}`} value={t.color} onChange={(e) => edit('Change colour', (d) => { d.types![i].color = e.target.value }, `type:${t.id}`)} /><input type="text" aria-label="Type name" maxLength={8} value={t.name} onChange={(e) => edit('Rename type', (d) => { d.types![i].name = e.target.value }, `typename:${t.id}`)} /><IconButton icon="trash" label={`Delete ${t.name}`} onClick={() => remove(t.id)} /></div>)}
    <div className="row"><Button small icon="plus" onClick={() => edit('New type', (d) => { const name = 'Cosmic'; d.types = [...(d.types ?? []), { id: typeId(d, name), name, color: '#5848a8' }] })}>New type</Button><Button small onClick={() => setChart(true)}>What beats what…</Button></div>
    {chart && <Dialog title="What beats what" size="full" onClose={() => setChart(false)} actions={<>{p.matchups && Object.keys(p.matchups).length > 0 && <Button onClick={() => edit('Reset match-ups', (d) => { delete d.matchups })}>Reset all</Button>}<span className="spring" /><Button look="primary" onClick={() => setChart(false)}>Done</Button></>}>
      <p className="hint">Rows attack, columns defend. Click a square to change it: 2 is double damage, ½ is half and 0 is none.</p>
      <div className="chartbox"><table className="typechart"><thead><tr><td />{all.map((t) => <th key={t.id} scope="col" title={t.name} style={{ background: colour(t.id) }}><span>{t.name}</span></th>)}</tr></thead>
        <tbody>{all.map((a) => <tr key={a.id}><th scope="row" style={{ background: colour(a.id) }}>{a.name}</th>{all.map((b) => { const k = matchup(p, a.id, b.id), own = p.matchups?.[a.id]?.[b.id] !== undefined; return <td key={b.id}><button type="button" className={`k${String(k).replace('.', '')} ${own ? 'own' : ''}`} aria-label={`${a.name} against ${b.name}: ${SAYS[k]}`} onClick={() => edit('Change match-up', (d) => { ((d.matchups ??= {})[a.id] ??= {})[b.id] = NEXT[k] })}>{MARK[k]}</button></td> })}</tr>)}</tbody></table></div>
    </Dialog>}
  </section>
}
