/** The game's own look, and its types. */
import { useState } from 'react'
import { typeId, typesOf, type Look, type Project, type SceneKind } from '../engine/project'
import { baseDex } from '../engine/battle/dex'
import { TYPE_COLORS } from '../engine/ui'
import { ImageSlot } from './database/Database'
import { edit, useProject } from './store'
import { Button, Check, Dialog, IconButton, toast } from './ui'

const SCENES: [SceneKind, string][] = [['field', 'Fields'], ['water', 'Water'], ['cave', 'Caves'], ['indoor', 'Indoors']]
const STYLES: { name: string; look: Pick<Look, 'paper' | 'frame' | 'ink'> }[] = [
  { name: 'Classic', look: {} }, { name: 'Night', look: { paper: '#28283c', frame: '#8c7cd8', ink: '#f0f0fa' } }, { name: 'Leaf', look: { paper: '#f8fcf0', frame: '#58a058', ink: '#30482c' } }, { name: 'Parchment', look: { paper: '#f8ecd0', frame: '#a87848', ink: '#503820' } },
]
const COLOURS = [['paper', 'Inside', '#fcfcff'], ['frame', 'Frame', '#5c7cb8'], ['ink', 'Writing', '#403c50']] as const

export function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="colour"><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /><span>{label}</span></label>
}

export function LookSection() {
  const p = useProject(), look = p.look ?? {}
  const set = (label: string, fn: (l: Look) => void, key = '') => edit(label, (d) => { fn((d.look ??= {})) }, key && `look:${key}`)
  return <section><h2>Look</h2>
    <h3>Title screen</h3><div className="row"><ImageSlot label="Title picture" path={look.title} target="look/title.png" size={150} onSet={(v) => set('Change title picture', (l) => { l.title = v })} />
      {look.title ? <div><Check label="The picture already has the game's name on it" checked={!!look.titleHasName} onChange={(v) => set('Change title', (l) => { l.titleHasName = v || undefined })} /><Button small onClick={() => set('Remove title picture', (l) => { delete l.title; delete l.titleHasName })}>Use the drawn title screen</Button></div> : <p className="hint">Without one, the first three Pokémon stand under the game's name.</p>}</div>
    <h3>Text boxes and menus</h3><div className="row wrap">{STYLES.map((s) => <button key={s.name} type="button" className="boxstyle" aria-pressed={COLOURS.every(([k]) => look[k] === s.look[k])} onClick={() => set('Change text boxes', (l) => { for (const [k] of COLOURS) { if (s.look[k]) l[k] = s.look[k]; else delete l[k] } })} style={{ background: s.look.paper ?? '#fcfcff', borderColor: s.look.frame ?? '#5c7cb8', color: s.look.ink ?? '#403c50' }}>{s.name}</button>)}
      {COLOURS.map(([k, name, base]) => <Colour key={k} label={name} value={look[k] ?? base} onChange={(v) => set('Change colours', (l) => { l[k] = v }, k)} />)}</div>
    <h3>Behind battles</h3><p className="hint">A map can also have its own, under Map settings.</p>
    <div className="row wrap">{SCENES.map(([k, name]) => <div key={k}><ImageSlot label={name} path={look.scenes?.[k]} target={`scenes/${k}.png`} size={96} onSet={(v) => set('Change battle picture', (l) => { l.scenes = { ...l.scenes, [k]: v } })} />{look.scenes?.[k] && <Button small look="quiet" onClick={() => set('Remove battle picture', (l) => { delete l.scenes![k] })}>Use the drawn one</Button>}</div>)}</div>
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
