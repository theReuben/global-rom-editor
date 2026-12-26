import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Sound } from '../../engine/audio'
import { NATURES } from '../../engine/battle/formulas'
import { EGG_GROUPS, eggGroups } from '../../engine/nursery'
import { builtinAbilities, builtinMoves } from '../../engine/battle/dex'
import { CONTESTS, freshId, FIELD_MOVES, STATS, typesOf, type AbilityPart, type BattleForm, type CustomAbility, type CustomMove, type Item, type ItemEffect, type MoveCategory, type Project, type Species, type Trainer } from '../../engine/project'
import { edit, putAssets, setFocus, studio, useProject, useStudio } from '../store'
import { Select, Button, Check, Empty, Field, FileButton, Icon, IconButton, NumberField, NumberInput, Pic, Picker, SelectField, TextField, toast, useDrop } from '../ui'
import { characterChoices, abilityChoices, heldChoices, itemChoices, moveChoices, musicChoices, speciesChoices } from '../lists'
import { AddFromLibrary, KeepButton } from '../library/Library'
import { UsesDialog } from '../UsesDialog'
import { entryUses } from '../uses'
import { EvolutionRow } from './EvolutionRow'
import { Animations } from '../Animations'
import { tell } from '../../engine/battle/abilities'
import { newAbility, newItem, newMove, newPart, newSpecies, newTrainer } from './defaults'

const label = (t: { name: string; form?: string }) => (t.form ? `${t.name} (${t.form})` : t.name)
type Kind = 'species' | 'trainers' | 'items' | 'moves' | 'abilities'
const TAB = { species: 'pokemon', trainers: 'trainers', items: 'items', moves: 'moves', abilities: 'moves' } as const
const ROW = 44, NONE = {}

function Database<T extends { id: string; name: string }>({ kind, noun, make, icon, note, sort, children }: { kind: Kind; noun: string; make: (p: Project) => T; icon: (t: T) => ReactNode; note?: (t: T) => string; sort?: (a: T, b: T) => number; children: (t: T, set: (label: string, fn: (t: T) => void, key?: string) => void) => ReactNode }) {
  const p = useProject()
  const focus = useStudio((s) => s.focus[TAB[kind]])
  const [q, setQ] = useState('')
  const [top, setTop] = useState(0)
  const [library, setLibrary] = useState(false), [uses, setUses] = useState(false)
  const table = (p[kind] ?? NONE) as unknown as Record<string, T>
  const all = useMemo(() => { const l = Object.values(table); return sort ? l.sort(sort) : l }, [table])
  const list = useMemo(() => { const n = q.trim().toLowerCase(); return n ? all.filter((t) => label(t).toLowerCase().includes(n)) : all }, [all, q])
  const cur = table[focus ?? ''] ?? all[0]
  const box = (el: HTMLDivElement | null) => { if (el && !el.dataset.ready) { el.dataset.ready = '1'; const i = list.findIndex((t) => t.id === cur?.id); if (i > 6) el.scrollTop = (i - 3) * ROW } }
  const put = (t: T) => { edit(`Add ${noun}`, (d) => { ((d as any)[kind] ??= {})[t.id] = t }); setQ(''); setFocus(TAB[kind], t.id) }
  const remove = () => {
    const uses = entryUses(p, kind, cur.id).length
    edit(`Delete ${cur.name}`, (d) => { delete (d[kind] as any)[cur.id]; if (kind === 'moves') delete d.anims?.[cur.id] })
    toast(uses ? `${cur.name} deleted. It was used in ${uses} ${uses === 1 ? 'place' : 'places'}; see Problems.` : `${cur.name} deleted.`, { undo: true })
  }
  const from = Math.max(0, Math.floor(top / ROW) - 4)
  const go = (d: number) => { const i = list.findIndex((t) => t.id === cur?.id), n = list[Math.max(0, Math.min(list.length - 1, i + d))]; if (n) setFocus(TAB[kind], n.id) }
  return <div className="database">
    <aside aria-label={`${noun} list`}>
      <div className="searchbox"><Icon name="search" size={15} /><input type="search" aria-label={`Search ${noun} list`} placeholder={`Search ${all.length}`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Button icon="plus" onClick={() => put(make(p))}>New {noun}</Button>{(kind === 'species' || kind === 'trainers') && <Button small look="quiet" icon="import" onClick={() => setLibrary(true)}>Add from library</Button>}{library && <AddFromLibrary kind={kind === 'trainers' ? 'trainers' : 'species'} onClose={() => setLibrary(false)} />}
      <div className="rows" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} tabIndex={0} role="listbox" aria-label={noun} aria-activedescendant={cur ? `row-${cur.id}` : undefined} onKeyDown={(e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); go(d) } }}>
        <div style={{ height: list.length * ROW, position: 'relative' }}>{list.slice(from, from + 40).map((t, i) => <div key={t.id} id={`row-${t.id}`} role="option" aria-selected={t.id === cur?.id} className="dbrow" style={{ top: (from + i) * ROW }} onClick={() => setFocus(TAB[kind], t.id)}><span className="ico">{icon(t)}</span><span>{label(t)}</span>{note && <small>{note(t)}</small>}</div>)}</div>
        {!list.length && <p className="hint pad">{q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}</p>}
      </div>
    </aside>
    {cur ? <main className="entry" key={cur.id}>
      <header className="entryhead"><h1>{label(cur)}</h1><span className="spring" /><Button small icon="search" onClick={() => setUses(true)}>Where it's used</Button><KeepButton kind={kind} id={cur.id} name={cur.name} /><Button small icon="copy" onClick={() => put({ ...structuredClone(cur), id: freshId(table, cur.name), name: `${cur.name} copy` })}>Duplicate</Button><Button small look="danger" icon="trash" onClick={remove}>Delete</Button></header>
      {children(cur, (label, fn, key) => edit(label, (d) => fn((d[kind] as any)[cur.id]), key && `${kind}:${cur.id}:${key}`))}
      {uses && <UsesDialog name={cur.name} list={entryUses(p, kind, cur.id)} onClose={() => setUses(false)} />}
    </main> : <Empty title={`No ${noun} yet`} />}
  </div>
}

/** Picture box: click to choose a file, or drop one on it. */
export function ImageSlot({ label, path, target, size = 96, onSet }: { label: string; path: string | undefined; target: string; size?: number; onSet: (path: string) => void }) {
  const take = (f: { name: string; bytes: Uint8Array }[]) => {
    if (!/\.(png|webp|gif|jpe?g|bmp)$/i.test(f[0].name)) return toast('Please choose a picture, such as a PNG.', { tone: 'error' })
    // A new name each time, so undo still has the old picture to go back to.
    let n = 1
    const name = () => target.replace(/(\.\w+)$/, n > 1 ? `-${n}$1` : '$1')
    while (studio().assets.has(name())) n++
    putAssets([[name(), f[0].bytes]])
    onSet(name())
  }
  const { over, props } = useDrop(take)
  return <div className={`imageslot ${over ? 'over' : ''}`} {...props}><div className="frame" style={{ width: size + 12, height: size + 12 }}>{path && studio().assets.has(path) ? <Pic path={path} size={size} alt={label} /> : <Icon name="image" size={26} />}</div><FileButton small look="quiet" label={label} accept="image/*" onFiles={take} aria-label={`Choose ${label}`} /></div>
}

/** Hear a Pokémon's cry, or give it one of your own. */
function CrySlot({ s, onSet }: { s: Species; onSet: (path: string) => void }) {
  const sound = useRef<Sound | null>(null)
  useEffect(() => () => sound.current?.dispose(), [])
  const take = (f: { name: string; bytes: Uint8Array }[]) => {
    if (!/\.(wav|mp3|ogg|m4a|flac)$/i.test(f[0].name)) return toast('Please choose a sound, such as a WAV or MP3.', { tone: 'error' })
    const end = f[0].name.replace(/^.*\./, '.').toLowerCase()
    let n = 1
    const name = () => `pokemon/${s.id}/cry${n > 1 ? `-${n}` : ''}${end}`
    while (studio().assets.has(name())) n++
    putAssets([[name(), f[0].bytes]])
    onSet(name())
  }
  const { over, props } = useDrop(take)
  const play = () => { sound.current?.dispose(); sound.current = new Sound(studio().project, studio().assets); sound.current.unlock(); sound.current.cry(s) }
  return <Field label="Cry" hint={s.cry ? undefined : 'Made up by the studio. Choose or drop a sound to use your own.'}>{(id) => <div className={`row dropline ${over ? 'over' : ''}`} {...props}>
    <Button id={id} icon="play" onClick={play}>Play</Button><FileButton look="quiet" label={s.cry ? 'Replace' : 'Choose a sound'} accept="audio/*" onFiles={take} />
    {s.cry && <Button look="quiet" onClick={() => onSet('')}>Remove</Button>}</div>}</Field>
}

const STAT_NAMES = { hp: 'HP', atk: 'Attack', def: 'Defence', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' }

export function PokemonTab() {
  const p = useProject()
  return <Database<Species> kind="species" noun="Pokémon" make={newSpecies} sort={(a, b) => a.num - b.num || a.name.localeCompare(b.name)} icon={(s) => <Pic path={s.sprites.icon || s.sprites.front} size={32} />} note={(s) => `#${s.num}`}>
    {(s, set) => <>
      <section className="grid2"><div className="slots">
        {([['front', 'Front'], ['back', 'Back'], ['shinyFront', 'Shiny front'], ['shinyBack', 'Shiny back'], ['icon', 'Icon']] as const).map(([k, l]) => <ImageSlot key={k} label={l} path={s.sprites[k]} target={`pokemon/${s.id}/${k}.png`} size={k === 'icon' ? 64 : 96} onSet={(v) => set('Change sprite', (d) => { d.sprites[k] = v })} />)}</div>
        <div><TextField label="Name" required value={s.name} max={16} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
          <div className="cols"><SelectField label="Type" value={s.types[0]} options={typesOf(p)} onChange={(v) => set('Change type', (d) => { d.types = d.types[1] && d.types[1] !== v ? [v, d.types[1]] : [v] })} />
            <SelectField label="Second type" value={s.types[1] ?? ''} options={[{ id: '', name: 'None' }, ...typesOf(p).filter((t) => t.id !== s.types[0])]} onChange={(v) => set('Change type', (d) => { d.types = v ? [d.types[0], v] : [d.types[0]] })} /></div>
          <div className="cols"><NumberField label="Number" value={s.num} min={1} max={9999} onChange={(v) => set('Change number', (d) => { d.num = Math.round(v) }, 'num')} /><TextField label="Category" value={s.category} placeholder="e.g. Seed" onChange={(v) => set('Change category', (d) => { d.category = v }, 'cat')} /></div>
          <CrySlot s={s} onSet={(v) => set('Change cry', (d) => { if (v) d.cry = v; else delete d.cry })} /></div></section>
      <section><h2>Stats <small>Total {STATS.reduce((n, k) => n + s.stats[k], 0)}</small></h2><div className="stats">{STATS.map((k) => <div key={k}><label htmlFor={`stat-${k}`}>{STAT_NAMES[k]}</label><input type="range" aria-label={`${STAT_NAMES[k]} slider`} min={1} max={255} value={s.stats[k]} style={{ '--v': `${(s.stats[k] / 255) * 100}%` } as React.CSSProperties} onChange={(e) => set('Change stats', (d) => { d.stats[k] = Number(e.target.value) }, k)} /><NumberInput id={`stat-${k}`} value={s.stats[k]} min={1} max={255} onChange={(v) => set('Change stats', (d) => { d.stats[k] = Math.round(v) }, k)} /></div>)}</div></section>
      <section><h2>Abilities</h2><div className="cols three">{(['Ability', 'Second ability', 'Hidden ability'] as const).map((l, i) => <Field key={l} label={l}>{(id) => <Picker id={id} label={l} value={s.abilities[i]} none="None" choices={() => abilityChoices(p)} onChange={(v) => set('Change ability', (d) => { d.abilities[i] = v })} />}</Field>)}</div></section>
      <section><h2>Moves learned</h2><LearnTable s={s} set={set} /></section>
      <Teachable s={s} set={set} />
      <section><h2>Evolves into</h2>{s.evolutions.map((e, i) => <EvolutionRow key={i} e={e} self={s.id} set={(fn, key) => set('Change evolution', (d) => fn(d.evolutions[i]), key && `${key}${i}`)} remove={() => set('Remove evolution', (d) => { d.evolutions.splice(i, 1) })} />)}
        <Picker label="Add an evolution" value="" empty="Add an evolution…" choices={() => speciesChoices(p).filter((c) => c.id !== s.id)} onChange={(to) => set('Add evolution', (d) => { d.evolutions.push({ method: 'level', level: 20, to }) })} /></section>
      <section><h2>Mega Evolution</h2><p className="hint">A stronger form for the length of one battle. The form is a Pokémon of its own, with its own stats and sprites.</p>
        {(s.mega ?? []).map((m, i) => <div className="row" key={i}><Picker label="Mega form" value={m.to} choices={() => speciesChoices(p).filter((c) => c.id !== s.id)} onChange={(v) => set('Change Mega Evolution', (d) => { d.mega![i].to = v })} />
          <select aria-label="How it Mega Evolves" value={m.move !== undefined ? 'move' : 'item'} onChange={(ev) => set('Change Mega Evolution', (d) => { d.mega![i] = ev.target.value === 'move' ? { to: m.to, move: s.learnset[0]?.move ?? 'tackle' } : { to: m.to, item: '' } })}><option value="item">holding</option><option value="move">knowing</option></select>
          {m.move !== undefined ? <Picker label="Move" value={m.move} choices={() => moveChoices(p)} onChange={(v) => set('Change Mega Evolution', (d) => { d.mega![i].move = v })} /> : <Picker label="Item" value={m.item ?? ''} empty="Choose an item…" choices={() => itemChoices(p).filter((c) => p.items[c.id].effect.kind === 'mega')} onChange={(v) => set('Change Mega Evolution', (d) => { d.mega![i].item = v })} />}
          <IconButton icon="x" label="Remove Mega Evolution" onClick={() => set('Remove Mega Evolution', (d) => { d.mega!.splice(i, 1); if (!d.mega!.length) delete d.mega })} /></div>)}
        <Picker label="Add a Mega Evolution" value="" empty="Add a Mega Evolution…" choices={() => speciesChoices(p).filter((c) => c.id !== s.id)} onChange={(to) => set('Add Mega Evolution', (d) => { (d.mega ??= []).push({ to, item: '' }) })} /></section>
      <BattleForms s={s} set={set} />
      <section><h2>In the wild</h2><div className="cols three">
        <Field label="Easy to catch" hint={`${s.catchRate} of 255`}>{(id) => <input id={id} type="range" min={1} max={255} value={s.catchRate} onChange={(e) => set('Change catch rate', (d) => { d.catchRate = Number(e.target.value) }, 'rate')} />}</Field>
        <NumberField label="Experience given" value={s.expYield} min={1} max={999} onChange={(v) => set('Change experience', (d) => { d.expYield = v }, 'exp')} />
        <SelectField label="Levels up" value={s.growth} options={[{ id: 'fast', name: 'Fast' }, { id: 'mediumFast', name: 'Medium fast' }, { id: 'mediumSlow', name: 'Medium slow' }, { id: 'slow', name: 'Slow' }, { id: 'erratic', name: 'Erratic' }, { id: 'fluctuating', name: 'Fluctuating' }]} onChange={(v) => set('Change growth', (d) => { d.growth = v })} />
        <NumberField label="Height (m)" value={s.height} min={0.1} max={100} step={0.1} onChange={(v) => set('Change height', (d) => { d.height = v }, 'h')} /><NumberField label="Weight (kg)" value={s.weight} min={0.1} max={9999} step={0.1} onChange={(v) => set('Change weight', (d) => { d.weight = v }, 'w')} />
        <SelectField label="Gender" value={String(s.female)} options={[...new Set(['null', '0', '12.5', '25', '50', '75', '87.5', '100', String(s.female)])].map((v) => ({ id: v, name: v === 'null' ? 'None' : v === '0' ? 'Always male' : v === '100' ? 'Always female' : `${v}% female` }))} onChange={(v) => set('Change gender', (d) => { d.female = v === 'null' ? null : Number(v) })} /></div>
        <div className="cols"><Field label="Walks around as" hint="When it follows the player">{(id) => <Picker id={id} label="Walks around as" value={s.walk ?? ''} none={p.characters[`mon-${s.id}`] ? 'Its own picture' : 'No picture'} choices={() => characterChoices(p)} onChange={(v) => set('Change walking picture', (d) => { d.walk = v || undefined })} />}</Field>
          <Field label="Egg groups" hint="Pokémon that share one can have eggs">{(id) => <div className="row wrap" id={id}>{[0, 1].map((k) => { const g = eggGroups(p, s.id); return <Select key={k} label={k ? 'Second egg group' : 'Egg group'} value={g[k] ?? ''} options={[...(k ? [{ id: '', name: 'None' }] : []), ...EGG_GROUPS.map((x) => ({ id: x as string, name: x === 'Undiscovered' ? 'No eggs' : x }))]} onChange={(v) => set('Change egg groups', (d) => { const n = [...g]; n[k] = v; d.eggGroups = [...new Set(n.filter(Boolean))] })} /> })}</div>}</Field></div>
        <TextField label="Description" multiline wide value={s.dex} onChange={(v) => set('Change description', (d) => { d.dex = v }, 'dex')} /></section>
    </>}
  </Database>
}

/** Which of the game's move-teaching items work on it. */
function Teachable({ s, set }: { s: Species; set: (label: string, fn: (s: Species) => void) => void }) {
  const p = useProject()
  const items = Object.values(p.items).flatMap((i) => (i.effect.kind === 'teach' ? [{ name: i.name, move: i.effect.move }] : []))
  if (!items.length) return null
  return <section><h2>Moves from items</h2><Check label="Can learn from any item" checked={!s.teach} onChange={(v) => set('Change taught moves', (d) => { if (v) delete d.teach; else d.teach = items.map((i) => i.move) })} />
    {s.teach && <div className="cols three">{items.map((i) => <Check key={i.name} label={i.name} checked={s.teach!.includes(i.move)} onChange={(v) => set('Change taught moves', (d) => { d.teach = v ? [...d.teach!, i.move] : d.teach!.filter((x) => x !== i.move) })} />)}</div>}</section>
}

function LearnTable({ s, set }: { s: Species; set: (label: string, fn: (s: Species) => void, key?: string) => void }) {
  const p = useProject()
  const sort = (d: Species) => { d.learnset.sort((a, b) => a.level - b.level) }
  return <div className="learn" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node) && s.learnset.some((l, i) => i && l.level < s.learnset[i - 1].level)) set('Sort moves', sort, 'learn') }}>
    {s.learnset.map((l, i) => <div className="row" key={i}><span>Lv</span><NumberInput label="Level" value={l.level} min={1} max={100} onChange={(v) => set('Change moves', (d) => { d.learnset[i].level = Math.round(v) }, 'learn')} /><Picker label="Move" value={l.move} choices={() => moveChoices(p)} onChange={(v) => set('Change moves', (d) => { d.learnset[i].move = v })} /><IconButton icon="x" label="Remove move" onClick={() => set('Remove move', (d) => { d.learnset.splice(i, 1) })} /></div>)}
    <Picker label="Add a move" value="" empty="Add a move…" choices={() => moveChoices(p)} onChange={(move) => set('Add move', (d) => { d.learnset.push({ level: d.learnset[d.learnset.length - 1]?.level ?? 1, move }) })} /></div>
}

const POTENTIAL = [{ id: '0', name: 'Poor' }, { id: '15', name: 'Average' }, { id: '31', name: 'Best' }]
/** The one value all its stats share, or ''. */
const iv = (m: Trainer['party'][number]) => { const v = new Set(Object.values(m.ivs ?? {})); return v.size === 1 ? String([...v][0]) : '' }

export function TrainersTab() {
  const p = useProject()
  return <Database<Trainer> kind="trainers" noun="trainer" make={(q) => newTrainer(q)} icon={(t) => <Pic path={t.sprite} size={36} />} note={(t) => t.title}>
    {(t, set) => <>
      <section className="grid2"><ImageSlot label="Battle picture" path={t.sprite} target={`trainers/${t.id}.png`} size={128} onSet={(v) => set('Change picture', (d) => { d.sprite = v })} />
        <div><div className="cols"><TextField label="Class" value={t.title} placeholder="e.g. Youngster" onChange={(v) => set('Change class', (d) => { d.title = v }, 'title')} /><TextField label="Name" required value={t.name} max={16} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} /></div>
          <div className="cols"><NumberField label="Prize money" value={t.money} max={999999} onChange={(v) => set('Change prize', (d) => { d.money = v }, 'money')} /><SelectField label="How well they battle" value={t.skill} options={[{ id: 'easy', name: 'Beginner' }, { id: 'normal', name: 'Normal' }, { id: 'smart', name: 'Clever' }]} onChange={(v) => set('Change skill', (d) => { d.skill = v })} /></div>
          <Field label="Walks around as" hint="Used in mazes, where people are placed for you">{(id) => <Picker id={id} label="Walks around as" value={t.walk ?? ''} none="Like the player" choices={() => characterChoices(p)} onChange={(v) => set('Change character', (d) => { d.walk = v || undefined })} />}</Field>
          <Field label="Battle music">{(id) => <Picker id={id} label="Battle music" value={t.music} none="No music" choices={() => musicChoices(p)} onChange={(v) => set('Change music', (d) => { d.music = v })} />}</Field>
          <Check label="Double battle" hint="Two Pokémon a side, if the player has two that can fight" checked={!!t.double} onChange={(v) => set('Change battle', (d) => { d.double = v || undefined })} />
          <Check label="Can be battled again" checked={!!t.rematch} onChange={(v) => set('Change battle', (d) => { d.rematch = v || undefined })} />
          <Field label="Medicine" hint="Used once each, when a Pokémon is nearly beaten">{(id) => <div className="row wrap">{(t.items ?? []).map((x, i) => <span key={i} className="chip">{p.items[x]?.name ?? x}<IconButton icon="x" label="Remove" onClick={() => set('Change medicine', (d) => { d.items!.splice(i, 1); if (!d.items!.length) delete d.items })} /></span>)}
            {(t.items?.length ?? 0) < 4 && <Picker id={id} label="Add medicine" value="" empty="Add medicine…" choices={() => itemChoices(p).filter((c) => p.items[c.id].effect.kind === 'heal')} onChange={(v) => set('Change medicine', (d) => { d.items = [...(d.items ?? []), v] })} />}</div>}</Field></div></section>
      <section><h2>Team <small>{t.party.length} of 6</small></h2><div className="team">{t.party.map((m, i) => <div key={i} className="mon"><header><Pic path={p.species[m.species]?.sprites.front} size={64} /><Picker label={`Pokémon ${i + 1}`} value={m.species} choices={() => speciesChoices(p)} onChange={(v) => set('Change team', (d) => { d.party[i] = { ...d.party[i], species: v, moves: [], ability: undefined } })} /><IconButton icon="up" label="Move earlier" disabled={!i} onClick={() => set('Reorder team', (d) => { const [x] = d.party.splice(i, 1); d.party.splice(i - 1, 0, x) })} /><IconButton icon="x" label="Remove from team" onClick={() => set('Change team', (d) => { d.party.splice(i, 1) })} /></header>
        <div className="cols"><NumberField label="Level" value={m.level} min={1} max={100} onChange={(v) => set('Change level', (d) => { d.party[i].level = v }, `lv${i}`)} /><Field label="Holding">{(id) => <Picker id={id} label="Holding" value={m.item} none="Nothing" choices={() => itemChoices(p).filter((c) => ['held', 'mega'].includes(p.items[c.id].effect.kind))} onChange={(v) => set('Change held item', (d) => { d.party[i].item = v })} />}</Field></div>
        <div className="cols"><Field label="Ability">{(id) => <Picker id={id} label="Ability" value={m.ability ?? ''} none="Either of its usual ones" choices={() => abilityChoices(p).filter((c) => p.species[m.species]?.abilities.includes(c.id) || c.id === m.ability)} onChange={(v) => set('Change ability', (d) => { d.party[i].ability = v || undefined })} />}</Field>
          <SelectField label="Nature" value={m.nature ?? ''} options={[{ id: '', name: 'Any' }, ...Object.keys(NATURES).map((n) => ({ id: n, name: n[0].toUpperCase() + n.slice(1) }))]} onChange={(v) => set('Change nature', (d) => { d.party[i].nature = v || undefined })} /></div>
        <SelectField label="Potential" value={!m.ivs ? '' : POTENTIAL.some((x) => x.id === iv(m)) ? iv(m) : 'own'} options={[{ id: '', name: 'As good as the trainer' }, ...POTENTIAL, ...(m.ivs && !POTENTIAL.some((x) => x.id === iv(m)) ? [{ id: 'own', name: 'As imported' }] : [])]} onChange={(v) => { if (v !== 'own') set('Change potential', (d) => { const n = Number(v); d.party[i].ivs = v ? { hp: n, atk: n, def: n, spa: n, spd: n, spe: n } : undefined }) }} />
        <div className="cols"><SelectField label="Terastallizes into" value={m.tera ?? ''} options={[{ id: '', name: "Doesn't" }, ...typesOf(p), ...(m.tera && !typesOf(p).some((t) => t.id === m.tera) ? [{ id: m.tera, name: m.tera }] : [])]} onChange={(v) => set('Change Tera type', (d) => { d.party[i].tera = v || undefined })} /><Check label="Dynamaxes" checked={!!m.huge} onChange={(v) => set('Change Dynamax', (d) => { d.party[i].huge = v || undefined })} /></div>
        <Check label="Shiny" checked={!!m.shiny} onChange={(v) => set('Change shiny', (d) => { d.party[i].shiny = v || undefined })} />
        <Check label="Choose its moves" hint="Otherwise it knows what it would have learned by now" checked={m.moves.length > 0} onChange={(v) => set('Change moves', (d) => { d.party[i].moves = v ? [...new Set((p.species[m.species]?.learnset ?? []).filter((l) => l.level <= m.level).map((l) => l.move))].slice(-4) : [] })} />
        {m.moves.length > 0 && [0, 1, 2, 3].slice(0, Math.min(4, m.moves.length + 1)).map((k) => <Picker key={k} label={`Move ${k + 1}`} value={m.moves[k] ?? ''} none="No move" choices={() => moveChoices(p)} onChange={(v) => set('Change moves', (d) => { const l = d.party[i].moves; if (v) l[k] = v; else l.splice(k, 1) })} />)}</div>)}</div>
        {t.party.length < 6 && <Picker label="Add a Pokémon" value="" empty="Add a Pokémon…" choices={() => speciesChoices(p)} onChange={(species) => set('Add to team', (d) => { d.party.push({ species, level: d.party[d.party.length - 1]?.level ?? 5, moves: [], item: '' }) })} />}</section>
      <section><h2>What they say</h2><TextField label="Before the battle" multiline wide value={t.before} onChange={(v) => set('Change speech', (d) => { d.before = v }, 'before')} /><TextField label="When they lose" multiline wide value={t.defeat} onChange={(v) => set('Change speech', (d) => { d.defeat = v }, 'defeat')} /><TextField label="If you talk to them later" multiline wide value={t.after} onChange={(v) => set('Change speech', (d) => { d.after = v }, 'after')} /></section>
    </>}
  </Database>
}

const EFFECTS: { id: ItemEffect['kind']; name: string; make: ItemEffect }[] = [
  { id: 'none', name: 'Nothing', make: { kind: 'none' } }, { id: 'heal', name: 'Restores HP', make: { kind: 'heal', hp: 20 } }, { id: 'cure', name: 'Cures a status problem', make: { kind: 'cure', status: 'all' } }, { id: 'revive', name: 'Revives a fainted Pokémon', make: { kind: 'revive', percent: 50 } },
  { id: 'ball', name: 'Catches wild Pokémon', make: { kind: 'ball', bonus: 1 } }, { id: 'evolve', name: 'Makes a Pokémon evolve', make: { kind: 'evolve' } }, { id: 'held', name: 'Helps when held', make: { kind: 'held', as: 'leftovers' } },
  { id: 'mega', name: 'Mega Evolves its holder', make: { kind: 'mega' } }, { id: 'teach', name: 'Teaches a move', make: { kind: 'teach', move: 'cut' } }, { id: 'level', name: 'Raises a level', make: { kind: 'level' } }, { id: 'train', name: 'Trains a stat', make: { kind: 'train', stat: 'hp' } }, { id: 'tera', name: 'Changes a Tera type', make: { kind: 'tera', type: 'Normal' } },
  { id: 'pp', name: 'Restores PP', make: { kind: 'pp', amount: 10, all: false } }, { id: 'ppUp', name: 'Raises the PP of a move', make: { kind: 'ppUp', times: 1 } }, { id: 'boost', name: 'Raises a stat for one battle', make: { kind: 'boost', stat: 'atk', stages: 1 } }, { id: 'flee', name: 'Escapes a wild battle', make: { kind: 'flee' } },
  { id: 'repel', name: 'Keeps weak wild Pokémon away', make: { kind: 'repel', steps: 100 } }, { id: 'bike', name: 'Can be ridden', make: { kind: 'bike' } }, { id: 'escape', name: 'Leaves a cave', make: { kind: 'escape' } }, { id: 'decor', name: 'Furniture for decorating', make: { kind: 'decor', sprite: '' } }, { id: 'finder', name: 'Finds hidden items', make: { kind: 'finder' } }, { id: 'rod', name: 'Catches fish', make: { kind: 'rod', rod: 1 } }, { id: 'tool', name: 'Does what a field move does', make: { kind: 'tool', move: 'surf' } },
]
const FORM_WHEN: { id: BattleForm['when']; name: string }[] = [
  { id: 'start', name: 'as it comes in' }, { id: 'weather', name: 'while the weather is' }, { id: 'hpBelow', name: 'when its HP is low' }, { id: 'hpAbove', name: 'when its HP is high' }, { id: 'attack', name: 'as it attacks' },
  { id: 'move', name: 'as it uses a move' }, { id: 'after', name: 'after it used a move' }, { id: 'turn', name: 'at the end of each turn' }, { id: 'hit', name: 'when it gets hit' }, { id: 'out', name: 'after being called back' }, { id: 'win', name: 'after knocking out a foe' }, { id: 'tera', name: 'when it Terastallizes' }, { id: 'dynamax', name: 'when it Dynamaxes' },
]
function BattleForms({ s, set }: { s: Species; set: (label: string, fn: (d: Species) => void, key?: string) => void }) {
  const p = useProject(), others = () => speciesChoices(p).filter((c) => c.id !== s.id)
  return <section><h2>Battle forms</h2><p className="hint">Other forms it takes during a battle. Each is a Pokémon of its own. To let it change back, add the way back on the other form’s page.</p>
    <div className="team">{(s.forms ?? []).map((f, i) => { const edit = (fn: (x: BattleForm) => void, key?: string) => set('Change battle form', (d) => fn(d.forms![i]), key && `${key}${i}`); return <div className="mon" key={i}>
      <header><Pic path={p.species[f.to]?.sprites.front} size={64} /><Picker label="Turns into" value={f.to} choices={others} onChange={(v) => edit((x) => { x.to = v })} /><IconButton icon="x" label="Remove battle form" onClick={() => set('Remove battle form', (d) => { d.forms!.splice(i, 1); if (!d.forms!.length) delete d.forms })} /></header>
      <SelectField label="When" value={f.when} options={FORM_WHEN} onChange={(when) => edit((x) => {
        for (const k of ['percent', 'weather', 'move', 'type', 'hit', 'blocks'] as const) delete x[k]
        x.when = when
        if (when === 'weather') x.weather = 'rain'
        if (when === 'hpBelow' || when === 'hpAbove') x.percent = 50
        if (when === 'move' || when === 'after') x.move = s.learnset[0]?.move ?? 'tackle'
      })} />
      {f.when === 'weather' && <SelectField label="Weather" value={f.weather ?? 'rain'} options={[{ id: 'rain', name: 'Rain' }, { id: 'sun', name: 'Strong sunlight' }, { id: 'sand', name: 'A sandstorm' }, { id: 'snow', name: 'Hail or snow' }]} onChange={(v) => edit((x) => { x.weather = v as BattleForm['weather'] })} />}
      {(f.when === 'hpBelow' || f.when === 'hpAbove') && <NumberField label={f.when === 'hpBelow' ? 'At or below this much HP (%)' : 'Above this much HP (%)'} value={f.percent ?? 50} min={1} max={100} onChange={(v) => edit((x) => { x.percent = v }, 'percent')} />}
      {(f.when === 'move' || f.when === 'after') && <Field label="Move">{(id) => <Picker id={id} label="Move" value={f.move ?? ''} choices={() => moveChoices(p)} onChange={(v) => edit((x) => { x.move = v })} />}</Field>}
      {f.when === 'tera' && <SelectField label="Only into this type" value={f.type ?? ''} options={[{ id: '', name: 'Any type' }, ...typesOf(p), ...(f.type && !typesOf(p).some((t) => t.id === f.type) ? [{ id: f.type, name: f.type }] : [])]} onChange={(v) => edit((x) => { x.type = v || undefined })} />}
      {f.when === 'hit' && <><SelectField label="Hit by" value={f.hit ?? ''} options={[{ id: '', name: 'Any move' }, { id: 'physical', name: 'Physical moves' }, { id: 'special', name: 'Special moves' }]} onChange={(v) => edit((x) => { x.hit = (v || undefined) as BattleForm['hit'] })} /><Check label="That hit does no damage" checked={!!f.blocks} onChange={(v) => edit((x) => { x.blocks = v || undefined })} /></>}
      <div className="cols"><Field label="Only holding">{(id) => <Picker id={id} label="Only holding" value={f.item ?? ''} none="Anything" choices={() => itemChoices(p).filter((c) => p.items[c.id].effect.kind === 'held' || c.id === f.item)} onChange={(v) => edit((x) => { x.item = v || undefined })} />}</Field>
        <Field label="Only with the ability">{(id) => <Picker id={id} label="Only with the ability" value={f.ability ?? ''} none="Any" choices={() => abilityChoices(p).filter((c) => s.abilities.includes(c.id) || c.id === f.ability)} onChange={(v) => edit((x) => { x.ability = v || undefined })} />}</Field></div>
      <NumberField label="From level" value={f.level ?? 1} min={1} max={100} onChange={(v) => edit((x) => { x.level = v > 1 ? v : undefined }, 'level')} />
      {f.when !== 'dynamax' && <Check label="Lasts until the battle ends" hint="Otherwise it changes back when it’s called back" checked={!!f.keep} onChange={(v) => edit((x) => { x.keep = v || undefined })} />}</div> })}</div>
    <Picker label="Add a battle form" value="" empty="Add a battle form…" choices={others} onChange={(to) => set('Add battle form', (d) => { (d.forms ??= []).push({ to, when: 'start' }) })} /></section>
}
export function ItemsTab() {
  const p = useProject()
  return <Database<Item> kind="items" noun="item" make={newItem} icon={(i) => <Pic path={i.icon} size={28} />} note={(i) => (i.price ? `$${i.price}` : '')}>
    {(i, set) => { const e = i.effect; const eff = (fn: (e: any) => void, key?: string) => set('Change effect', (d) => fn(d.effect), key); return <>
      <section className="grid2"><ImageSlot label="Picture" path={i.icon} target={`items/${i.id}.png`} size={64} onSet={(v) => set('Change picture', (d) => { d.icon = v })} /><div>
        <TextField label="Name" required value={i.name} max={20} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
        <div className="cols"><SelectField label="Bag pocket" value={i.pocket} options={[{ id: 'items', name: 'Items' }, { id: 'balls', name: 'Balls' }, { id: 'key', name: 'Key items' }]} onChange={(v) => set('Change pocket', (d) => { d.pocket = v })} /><NumberField label="Price" hint="0 means it can't be sold" value={i.price} max={999999} onChange={(v) => set('Change price', (d) => { d.price = v }, 'price')} /></div>
        <TextField label="Description" multiline value={i.desc} onChange={(v) => set('Change description', (d) => { d.desc = v }, 'desc')} /></div></section>
      <section><h2>What it does</h2><div className="cols"><SelectField label="Effect" value={e.kind} options={EFFECTS} onChange={(k) => set('Change effect', (d) => { d.effect = structuredClone(EFFECTS.find((x) => x.id === k)!.make); if (k === 'ball') d.pocket = 'balls'; if (k === 'rod' || k === 'tool') d.pocket = 'key' })} />
        {e.kind === 'heal' && <NumberField label="HP restored" value={e.hp} min={1} max={999} onChange={(v) => eff((x) => { x.hp = v }, 'hp')} />}
        {e.kind === 'decor' && <Field label="Looks like">{(id) => <Picker id={id} label="Looks like" value={e.sprite} choices={() => characterChoices(p)} onChange={(v) => eff((x) => { x.sprite = v })} />}</Field>}
        {e.kind === 'decor' && <SelectField label="Goes" value={e.on ?? 'stands'} options={[{ id: 'stands', name: 'On the floor, in the way' }, { id: 'flat', name: 'Flat on the floor' }, { id: 'wall', name: 'On a wall' }]} onChange={(v) => eff((x) => { if (v === 'stands') delete x.on; else x.on = v as 'flat' })} />}
        {e.kind === 'decor' && <NumberField label="Squares across" value={e.wide ?? 1} min={1} max={8} onChange={(v) => eff((x) => { x.wide = v }, 'wide')} />}
        {e.kind === 'decor' && <NumberField label="Squares deep" value={e.deep ?? 1} min={1} max={8} onChange={(v) => eff((x) => { x.deep = v }, 'deep')} />}
        {e.kind === 'teach' && <Field label="Move">{(id) => <Picker id={id} label="Move" value={e.move} choices={() => moveChoices(p)} onChange={(v) => eff((x) => { x.move = v })} />}</Field>}
        {e.kind === 'train' && <SelectField label="Stat" value={e.stat} options={STATS.map((k) => ({ id: k, name: STAT_NAMES[k] }))} onChange={(v) => eff((x) => { x.stat = v })} />}
        {e.kind === 'tera' && <SelectField label="New type" value={e.type} options={typesOf(p)} onChange={(v) => eff((x) => { x.type = v })} />}
        {e.kind === 'pp' && <><NumberField label="PP restored" value={e.amount} min={1} max={99} onChange={(v) => eff((x) => { x.amount = v }, 'pp')} /><SelectField label="Works on" value={e.all ? 'all' : 'one'} options={[{ id: 'one', name: 'One move' }, { id: 'all', name: 'Every move' }]} onChange={(v) => eff((x) => { x.all = v === 'all' })} /></>}
        {e.kind === 'ppUp' && <NumberField label="Steps" hint="A move can go up 3 steps in all" value={e.times} min={1} max={3} onChange={(v) => eff((x) => { x.times = v }, 'times')} />}
        {e.kind === 'boost' && <><SelectField label="Stat" value={e.stat} options={[...STATS.filter((k) => k !== 'hp').map((k) => ({ id: k as typeof e.stat, name: STAT_NAMES[k] })), { id: 'accuracy', name: 'Accuracy' }, { id: 'crit', name: 'Critical hits' }]} onChange={(v) => eff((x) => { x.stat = v })} />{e.stat !== 'crit' && <NumberField label="Steps" hint="Stats go up 6 steps at most" value={e.stages} min={1} max={6} onChange={(v) => eff((x) => { x.stages = v }, 'stages')} />}</>}
        {e.kind === 'repel' && <NumberField label="Lasts this many steps" value={e.steps} min={1} max={9999} onChange={(v) => eff((x) => { x.steps = v }, 'steps')} />}
        {e.kind === 'rod' && <SelectField label="Kind of rod" hint="Each map has its own catches for each" value={String(e.rod)} options={[{ id: '1', name: 'Old rod' }, { id: '2', name: 'Good rod' }, { id: '3', name: 'Super rod' }]} onChange={(v) => eff((x) => { x.rod = Number(v) })} />}
        {e.kind === 'tool' && <SelectField label="Works like" value={e.move} options={FIELD_MOVES.map((m) => ({ ...m }))} onChange={(v) => eff((x) => { x.move = v })} />}
        {e.kind === 'ball' && <NumberField label="Catch strength" hint="1 is ordinary, 255 always works" value={e.bonus} min={0.1} max={255} step={0.1} onChange={(v) => eff((x) => { x.bonus = v }, 'bonus')} />}
        {e.kind === 'revive' && <NumberField label="HP afterwards (%)" value={e.percent} min={1} max={100} onChange={(v) => eff((x) => { x.percent = v }, 'pc')} />}
        {e.kind === 'cure' && <SelectField label="Cures" value={e.status} options={[{ id: 'all', name: 'Everything' }, { id: 'psn', name: 'Poison' }, { id: 'par', name: 'Paralysis' }, { id: 'slp', name: 'Sleep' }, { id: 'brn', name: 'Burn' }, { id: 'frz', name: 'Freezing' }]} onChange={(v) => eff((x) => { x.status = v })} />}
        {e.kind === 'held' && <Field label="Works like">{(id) => <Picker id={id} label="Works like" value={e.as} choices={heldChoices} onChange={(v) => eff((x) => { x.as = v })} />}</Field>}</div>
        {e.kind === 'heal' && <Check label="Also cures status problems" checked={!!e.cure} onChange={(v) => eff((x) => { if (v) x.cure = true; else delete x.cure })} />}
        {e.kind === 'mega' && <p className="hint">{Object.values(p.species).filter((s) => s.mega?.some((m) => m.item === i.id)).map((s) => s.name).join(', ') || 'No Pokémon uses this yet. Choose it on a Pokémon’s page, under Mega Evolution.'}</p>}</section>
      <section><h2>Berries</h2><Check label="Can be planted" hint="In soft soil, which you place on a map" checked={!!i.grows} onChange={(v) => set('Change planting', (d) => { if (v) d.grows = { hours: 12, crop: 2 }; else delete d.grows })} />
        {i.grows && <div className="cols"><NumberField label="Hours until ripe" value={i.grows.hours} min={0.1} max={720} step={0.1} onChange={(v) => set('Change planting', (d) => { d.grows!.hours = v }, 'hours')} /><NumberField label="How many it gives" hint="Watering gives up to 2 more" value={i.grows.crop} min={1} max={50} onChange={(v) => set('Change planting', (d) => { d.grows!.crop = v }, 'crop')} /><Field label="Ripe plant">{(id) => <Picker id={id} label="Ripe plant" value={i.grows!.sprite ?? ''} none="Drawn for you" choices={() => characterChoices(p)} onChange={(v) => set('Change planting', (d) => { if (v) d.grows!.sprite = v; else delete d.grows!.sprite })} />}</Field></div>}
        <Check label="Can be blended for contests" checked={!!i.flavour} onChange={(v) => set('Change flavour', (d) => { if (v) d.flavour = { cool: 10 }; else delete d.flavour })} />
        {i.flavour && <div className="cols">{CONTESTS.map((c) => <NumberField key={c.id} label={c.name} value={i.flavour![c.id] ?? 0} min={-40} max={40} onChange={(v) => set('Change flavour', (d) => { d.flavour![c.id] = v }, c.id)} />)}</div>}</section></> }}
  </Database>
}

export function MovesTab() {
  const at = useStudio((s) => s.focus.moves) ?? '', view = at.startsWith('look:') ? 'look' : at === 'abilities:' || at.startsWith('custom') ? 'abilities' : 'moves'
  const tab = (id: string, focus: string, name: string) => <button type="button" aria-pressed={view === id} onClick={() => setFocus('moves', focus)}>{name}</button>
  return <div className="twoviews"><div className="switcher" role="group" aria-label="Show">{tab('moves', '', 'Your own moves')}{tab('abilities', 'abilities:', 'Your own abilities')}{tab('look', 'look:', 'Animations')}</div>{view === 'look' ? <Animations key={at} first={at.slice(5)} /> : view === 'abilities' ? <OwnAbilities /> : <OwnMoves />}</div>
}
const PARTS: { id: AbilityPart['do']; name: string }[] = [{ id: 'power', name: 'Stronger moves' }, { id: 'shield', name: 'Protection from a type' }, { id: 'stat', name: 'A better stat' }, { id: 'enter', name: 'Change stats on coming in' }, { id: 'weather', name: 'Bring weather' }, { id: 'touch', name: 'Hurt whoever touches it' }, { id: 'safe', name: 'Protection from status problems' }, { id: 'turn', name: 'HP every turn' }, { id: 'rise', name: 'Stats that climb' }]
const SIDE = (['atk', 'def', 'spa', 'spd', 'spe'] as const).map((k) => ({ id: k, name: STAT_NAMES[k] }))
const ILLS = [{ id: 'par', name: 'Paralysis' }, { id: 'brn', name: 'Burn' }, { id: 'psn', name: 'Poison' }, { id: 'slp', name: 'Sleep' }] as const
function OwnAbilities() {
  const p = useProject(), base = useMemo(() => builtinAbilities(true).map((a) => ({ id: a.id, name: a.name, note: a.desc })), [])
  const types = [{ id: '', name: 'Every type' }, ...typesOf(p)]
  if (!Object.keys(p.abilities ?? {}).length) return <Empty title="Make your own abilities" action={<Button look="primary" icon="plus" onClick={() => { const a = newAbility(p); edit('Add ability', (d) => { (d.abilities ??= {})[a.id] = a }); setFocus('moves', a.id) }}>New ability</Button>}>All the familiar abilities are already in your game. Make one here to give a Pokémon something new, then choose it on the Pokémon's page.</Empty>
  return <Database<CustomAbility> kind="abilities" noun="ability" make={newAbility} icon={() => <Icon name="zap" size={18} />}>
    {(a, set) => {
      const part = (i: number, label: string, fn: (x: any) => void, key?: string) => set(label, (d) => fn(d.parts[i]), key && `${key}${i}`)
      return <section className="narrow"><TextField label="Name" required value={a.name} max={20} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
        {a.parts.map((x, i) => <fieldset key={i} className="group"><legend>{PARTS.find((q) => q.id === x.do)!.name}</legend>
          <div className="cols three">
            {(x.do === 'power' || x.do === 'shield') && <SelectField label="Move type" value={x.type} options={x.do === 'shield' && !x.times ? types.slice(1) : types} onChange={(v) => part(i, 'Change type', (d) => { d.type = v })} />}
            {x.do === 'power' && <SelectField label="When" value={x.when} options={[{ id: 'always', name: 'Always' }, { id: 'low', name: 'HP is a third or less' }, { id: 'full', name: 'HP is full' }, { id: 'contact', name: 'The move touches the target' }]} onChange={(v) => part(i, 'Change ability', (d) => { d.when = v })} />}
            {x.do === 'shield' && <SelectField label="Damage taken" value={String(x.times)} options={[...(x.type ? [{ id: '0', name: 'None' }] : []), { id: '0.25', name: 'A quarter' }, { id: '0.5', name: 'Half' }, { id: '0.75', name: 'Three quarters' }, { id: '1.5', name: 'Half as much again' }, { id: '2', name: 'Double' }]} onChange={(v) => part(i, 'Change ability', (d) => { d.times = Number(v) })} />}
            {x.do === 'enter' && <SelectField label="Whose" value={x.who} options={[{ id: 'self', name: 'Its own' }, { id: 'foes', name: "The foes'" }]} onChange={(v) => part(i, 'Change ability', (d) => { d.who = v })} />}
            {'stat' in x && <SelectField label="Stat" value={x.stat} options={SIDE} onChange={(v) => part(i, 'Change stat', (d) => { d.stat = v })} />}
            {(x.do === 'power' || x.do === 'stat') && <NumberField label="Times" value={x.times} min={0.1} max={4} step={0.1} onChange={(v) => part(i, 'Change strength', (d) => { d.times = v }, 'times')} />}
            {x.do === 'rise' && <SelectField label="When" value={x.on} options={[{ id: 'turn', name: 'Each turn' }, { id: 'win', name: 'It knocks out a foe' }]} onChange={(v) => part(i, 'Change ability', (d) => { d.on = v })} />}
            {(x.do === 'enter' || x.do === 'rise') && <SelectField label="Change" value={String(x.by)} options={[3, 2, 1, -1, -2, -3].map((n) => ({ id: String(n), name: `${n > 0 ? 'Up' : 'Down'} ${Math.abs(n)}` }))} onChange={(v) => part(i, 'Change ability', (d) => { d.by = Number(v) })} />}
            {x.do === 'weather' && <SelectField label="Weather" value={x.kind} options={[{ id: 'raindance', name: 'Rain' }, { id: 'sunnyday', name: 'Strong sun' }, { id: 'sandstorm', name: 'Sandstorm' }, { id: 'hail', name: 'Hail' }]} onChange={(v) => part(i, 'Change weather', (d) => { d.kind = v })} />}
            {x.do === 'touch' && <><SelectField label="Causes" value={x.status} options={[...ILLS]} onChange={(v) => part(i, 'Change ability', (d) => { d.status = v })} /><NumberField label="Chance (%)" value={x.chance} min={1} max={100} onChange={(v) => part(i, 'Change chance', (d) => { d.chance = v }, 'chance')} /></>}
            {x.do === 'safe' && <SelectField label="Safe from" value={x.status} options={[{ id: 'all', name: 'Everything' }, ...ILLS, { id: 'frz', name: 'Freezing' }]} onChange={(v) => part(i, 'Change ability', (d) => { d.status = v })} />}
            {x.do === 'turn' && <NumberField label="HP (%)" hint="Below 0 takes HP away" value={x.percent} min={-50} max={50} onChange={(v) => part(i, 'Change HP', (d) => { d.percent = v }, 'percent')} />}
          </div>
          <Button small look="quiet" icon="trash" onClick={() => set('Remove from ability', (d) => { d.parts.splice(i, 1) })}>Remove</Button></fieldset>)}
        <Picker label="Add something it does" value="" empty="Add something it does…" choices={() => PARTS} onChange={(v) => set('Add to ability', (d) => { d.parts.push(newPart(v as AbilityPart['do'])) })} />
        <Field label="Also works like" hint={base.find((b) => b.id === a.basedOn)?.note}>{(id) => <Picker id={id} label="Also works like" value={a.basedOn} none="Nothing else" choices={base} onChange={(v) => set('Change ability', (d) => { d.basedOn = v })} />}</Field>
        <TextField label="Description" multiline value={a.desc} placeholder={a.parts.map(tell).join(' ')} onChange={(v) => set('Change description', (d) => { d.desc = v }, 'desc')} /></section>
    }}
  </Database>
}
function OwnMoves() {
  const p = useProject()
  const all = useMemo(() => builtinMoves(p.rules.mechanics), [p.rules.mechanics])
  const base = useMemo(() => all.map((m) => ({ id: m.id, name: m.name, note: m.desc })), [all])
  if (!Object.keys(p.moves).length) return <Empty title="Make your own moves" action={<Button look="primary" icon="plus" onClick={() => { const m = newMove(p); edit('Add move', (d) => { d.moves[m.id] = m }); setFocus('moves', m.id) }}>New move</Button>}>Your game already has {all.length} familiar moves with working effects. Here you can add ones of your own.</Empty>
  return <Database<CustomMove> kind="moves" noun="move" make={newMove} icon={(m) => <TypeTag type={m.type} />}>
    {(m, set) => <section className="narrow"><TextField label="Name" required value={m.name} max={20} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
      <Field label="Extra effect" hint={`Does what ${all.find((b) => b.id === m.basedOn)?.name ?? 'this move'} does, with your numbers. ${all.find((b) => b.id === m.basedOn)?.desc ?? ''}`}>{(id) => <Picker id={id} label="Extra effect" value={m.basedOn} choices={base} onChange={(v) => set('Change effect', (d) => { d.basedOn = v })} />}</Field>
      <div className="cols"><SelectField label="Type" value={m.type} options={typesOf(p)} onChange={(v) => set('Change type', (d) => { d.type = v })} /><SelectField label="Kind" value={m.category} options={(['Physical', 'Special', 'Status'] as MoveCategory[]).map((c) => ({ id: c, name: c }))} onChange={(v) => set('Change kind', (d) => { d.category = v; if (v === 'Status') d.power = 0 })} /></div>
      <div className="cols three"><NumberField label="Power" value={m.power} max={250} onChange={(v) => set('Change power', (d) => { d.power = v }, 'pow')} /><NumberField label="Accuracy" hint="0 never misses" value={m.accuracy} max={100} onChange={(v) => set('Change accuracy', (d) => { d.accuracy = v }, 'acc')} /><NumberField label="PP" value={m.pp} min={1} max={64} onChange={(v) => set('Change PP', (d) => { d.pp = v }, 'pp')} /></div>
      <TextField label="Description" multiline value={m.desc} onChange={(v) => set('Change description', (d) => { d.desc = v }, 'desc')} />
      <div><h2>Animation</h2><p className="hint">{p.anims?.[m.id] ? 'It has its own.' : 'Looks like the move it’s based on, or its type.'} Build one from other moves’ animations, in any colours.</p><Button small icon="play" onClick={() => setFocus('moves', `look:${m.id}`)}>{p.anims?.[m.id] ? 'Change its animation' : 'Give it an animation'}</Button></div></section>}
  </Database>
}
const TypeTag = ({ type }: { type: string }) => <span className={`type t-${type.toLowerCase()}`}>{type.slice(0, 3)}</span>
