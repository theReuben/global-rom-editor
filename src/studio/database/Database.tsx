import { useMemo, useState, type ReactNode } from 'react'
import { builtinMoves } from '../../engine/battle/dex'
import { freshId, STATS, TYPES, walkBlocks, type CustomMove, type Item, type ItemEffect, type MoveCategory, type Project, type Species, type Trainer } from '../../engine/project'
import { edit, putAssets, setFocus, studio, useProject, useStudio } from '../store'
import { Button, Check, Empty, Field, FileButton, Icon, IconButton, NumberField, NumberInput, Pic, Picker, Select, SelectField, TextField, toast, useDrop } from '../ui'
import { abilityChoices, heldChoices, itemChoices, moveChoices, musicChoices, speciesChoices } from '../lists'
import { AddFromLibrary, KeepButton } from '../library/Library'
import { newItem, newMove, newSpecies, newTrainer } from './defaults'

const label = (t: { name: string; form?: string }) => (t.form ? `${t.name} (${t.form})` : t.name)
type Kind = 'species' | 'trainers' | 'items' | 'moves'
const TAB = { species: 'pokemon', trainers: 'trainers', items: 'items', moves: 'moves' } as const
const ROW = 44

function Database<T extends { id: string; name: string }>({ kind, noun, make, icon, note, sort, children }: { kind: Kind; noun: string; make: (p: Project) => T; icon: (t: T) => ReactNode; note?: (t: T) => string; sort?: (a: T, b: T) => number; children: (t: T, set: (label: string, fn: (t: T) => void, key?: string) => void) => ReactNode }) {
  const p = useProject()
  const focus = useStudio((s) => s.focus[TAB[kind]])
  const [q, setQ] = useState('')
  const [top, setTop] = useState(0)
  const [library, setLibrary] = useState(false)
  const table = p[kind] as unknown as Record<string, T>
  const all = useMemo(() => { const l = Object.values(table); return sort ? l.sort(sort) : l }, [table])
  const list = useMemo(() => { const n = q.trim().toLowerCase(); return n ? all.filter((t) => label(t).toLowerCase().includes(n)) : all }, [all, q])
  const cur = table[focus ?? ''] ?? all[0]
  const box = (el: HTMLDivElement | null) => { if (el && !el.dataset.ready) { el.dataset.ready = '1'; const i = list.findIndex((t) => t.id === cur?.id); if (i > 6) el.scrollTop = (i - 3) * ROW } }
  const put = (t: T) => { edit(`Add ${noun}`, (d) => { (d[kind] as any)[t.id] = t }); setQ(''); setFocus(TAB[kind], t.id) }
  const remove = () => {
    const uses = whereUsed(p, kind, cur.id)
    edit(`Delete ${cur.name}`, (d) => { delete (d[kind] as any)[cur.id] })
    toast(uses ? `${cur.name} deleted. It was used in ${uses} ${uses === 1 ? 'place' : 'places'}; see Problems.` : `${cur.name} deleted.`, { undo: true })
  }
  const from = Math.max(0, Math.floor(top / ROW) - 4)
  const go = (d: number) => { const i = list.findIndex((t) => t.id === cur?.id), n = list[Math.max(0, Math.min(list.length - 1, i + d))]; if (n) setFocus(TAB[kind], n.id) }
  return <div className="database">
    <aside aria-label={`${noun} list`}>
      <div className="searchbox"><Icon name="search" size={15} /><input type="search" aria-label={`Search ${noun} list`} placeholder={`Search ${all.length}`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Button icon="plus" onClick={() => put(make(p))}>New {noun}</Button>{kind !== 'moves' && kind !== 'items' && <Button small look="quiet" icon="import" onClick={() => setLibrary(true)}>Add from library</Button>}{library && <AddFromLibrary kind={kind === 'trainers' ? 'trainers' : 'species'} onClose={() => setLibrary(false)} />}
      <div className="rows" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} tabIndex={0} role="listbox" aria-label={noun} aria-activedescendant={cur ? `row-${cur.id}` : undefined} onKeyDown={(e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); go(d) } }}>
        <div style={{ height: list.length * ROW, position: 'relative' }}>{list.slice(from, from + 40).map((t, i) => <div key={t.id} id={`row-${t.id}`} role="option" aria-selected={t.id === cur?.id} className="dbrow" style={{ top: (from + i) * ROW }} onClick={() => setFocus(TAB[kind], t.id)}><span className="ico">{icon(t)}</span><span>{label(t)}</span>{note && <small>{note(t)}</small>}</div>)}</div>
        {!list.length && <p className="hint pad">{q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}</p>}
      </div>
    </aside>
    {cur ? <main className="entry" key={cur.id}>
      <header className="entryhead"><h1>{label(cur)}</h1><span className="spring" /><KeepButton kind={kind} id={cur.id} name={cur.name} /><Button small icon="copy" onClick={() => put({ ...structuredClone(cur), id: freshId(table, cur.name), name: `${cur.name} copy` })}>Duplicate</Button><Button small look="danger" icon="trash" onClick={remove}>Delete</Button></header>
      {children(cur, (label, fn, key) => edit(label, (d) => fn((d[kind] as any)[cur.id]), key && `${kind}:${cur.id}:${key}`))}
    </main> : <Empty title={`No ${noun} yet`} />}
  </div>
}

function whereUsed(p: Project, kind: Kind, id: string): number {
  let n = 0
  for (const m of Object.values(p.maps)) {
    if (kind === 'species') n += m.encounters.list.filter((e) => e.species === id).length
    for (const o of m.objects) {
      if (kind === 'items' && o.kind === 'item' && o.item === id) n++
      if (kind === 'trainers' && o.kind === 'character' && o.trainer?.id === id) n++
      if ('script' in o) for (const b of walkBlocks(o.script)) if ((kind === 'species' && 'species' in b && b.species === id) || (kind === 'items' && 'item' in b && b.item === id) || (kind === 'trainers' && 'trainer' in b && b.trainer === id)) n++
    }
  }
  if (kind === 'species') { for (const t of Object.values(p.trainers)) n += t.party.filter((m) => m.species === id).length; for (const s of Object.values(p.species)) n += s.evolutions.filter((e) => e.to === id).length }
  if (kind === 'moves') for (const s of Object.values(p.species)) n += s.learnset.filter((l) => l.move === id).length
  return n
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

const typeOptions = TYPES.map((t) => ({ id: t as string, name: t as string }))
const STAT_NAMES = { hp: 'HP', atk: 'Attack', def: 'Defence', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' }

export function PokemonTab() {
  const p = useProject()
  return <Database<Species> kind="species" noun="Pokémon" make={newSpecies} sort={(a, b) => a.num - b.num || a.name.localeCompare(b.name)} icon={(s) => <Pic path={s.sprites.icon || s.sprites.front} size={32} />} note={(s) => `#${s.num}`}>
    {(s, set) => <>
      <section className="grid2"><div className="slots">
        {([['front', 'Front'], ['back', 'Back'], ['shinyFront', 'Shiny front'], ['shinyBack', 'Shiny back'], ['icon', 'Icon']] as const).map(([k, l]) => <ImageSlot key={k} label={l} path={s.sprites[k]} target={`pokemon/${s.id}/${k}.png`} size={k === 'icon' ? 64 : 96} onSet={(v) => set('Change sprite', (d) => { d.sprites[k] = v })} />)}</div>
        <div><TextField label="Name" required value={s.name} max={16} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
          <div className="cols"><SelectField label="Type" value={s.types[0]} options={typeOptions} onChange={(v) => set('Change type', (d) => { d.types = d.types[1] && d.types[1] !== v ? [v, d.types[1]] : [v] })} />
            <SelectField label="Second type" value={s.types[1] ?? ''} options={[{ id: '', name: 'None' }, ...typeOptions.filter((t) => t.id !== s.types[0])]} onChange={(v) => set('Change type', (d) => { d.types = v ? [d.types[0], v] : [d.types[0]] })} /></div>
          <div className="cols"><NumberField label="Number" value={s.num} min={1} max={9999} onChange={(v) => set('Change number', (d) => { d.num = Math.round(v) }, 'num')} /><TextField label="Category" value={s.category} placeholder="e.g. Seed" onChange={(v) => set('Change category', (d) => { d.category = v }, 'cat')} /></div></div></section>
      <section><h2>Stats <small>Total {STATS.reduce((n, k) => n + s.stats[k], 0)}</small></h2><div className="stats">{STATS.map((k) => <div key={k}><label htmlFor={`stat-${k}`}>{STAT_NAMES[k]}</label><input type="range" aria-label={`${STAT_NAMES[k]} slider`} min={1} max={255} value={s.stats[k]} style={{ '--v': `${(s.stats[k] / 255) * 100}%` } as React.CSSProperties} onChange={(e) => set('Change stats', (d) => { d.stats[k] = Number(e.target.value) }, k)} /><NumberInput id={`stat-${k}`} value={s.stats[k]} min={1} max={255} onChange={(v) => set('Change stats', (d) => { d.stats[k] = Math.round(v) }, k)} /></div>)}</div></section>
      <section><h2>Abilities</h2><div className="cols three">{(['Ability', 'Second ability', 'Hidden ability'] as const).map((l, i) => <Field key={l} label={l}>{(id) => <Picker id={id} label={l} value={s.abilities[i]} none="None" choices={abilityChoices} onChange={(v) => set('Change ability', (d) => { d.abilities[i] = v })} />}</Field>)}</div></section>
      <section><h2>Moves learned</h2><LearnTable s={s} set={set} /></section>
      <section><h2>Evolves into</h2>{s.evolutions.map((e, i) => <div className="row" key={i}>
        <Picker label="Evolves into" value={e.to} choices={() => speciesChoices(p).filter((c) => c.id !== s.id)} onChange={(v) => set('Change evolution', (d) => { d.evolutions[i].to = v })} />
        <Select label="How" value={e.method} options={[{ id: 'level', name: 'at level' }, { id: 'item', name: 'using' }, { id: 'friendship', name: 'with friendship' }, { id: 'other', name: 'another way (not yet played)' }]} onChange={(m) => set('Change evolution', (d) => { const x = d.evolutions[i]; x.method = m; if (m === 'level') x.level ??= 20 })} />
        {e.method === 'level' && <NumberInput label="Level" value={e.level ?? 20} min={2} max={100} onChange={(v) => set('Change evolution', (d) => { d.evolutions[i].level = v }, 'evo')} />}
        {e.method === 'item' && <Picker label="Item" value={e.item ?? ''} choices={() => itemChoices(p)} onChange={(v) => set('Change evolution', (d) => { d.evolutions[i].item = v })} />}
        {e.method === 'other' && e.note && <span className="hint">{e.note}</span>}
        <IconButton icon="x" label="Remove evolution" onClick={() => set('Remove evolution', (d) => { d.evolutions.splice(i, 1) })} /></div>)}
        <Picker label="Add an evolution" value="" empty="Add an evolution…" choices={() => speciesChoices(p).filter((c) => c.id !== s.id)} onChange={(to) => set('Add evolution', (d) => { d.evolutions.push({ method: 'level', level: 20, to }) })} /></section>
      <section><h2>In the wild</h2><div className="cols three">
        <Field label="Easy to catch" hint={`${s.catchRate} of 255`}>{(id) => <input id={id} type="range" min={1} max={255} value={s.catchRate} onChange={(e) => set('Change catch rate', (d) => { d.catchRate = Number(e.target.value) }, 'rate')} />}</Field>
        <NumberField label="Experience given" value={s.expYield} min={1} max={999} onChange={(v) => set('Change experience', (d) => { d.expYield = v }, 'exp')} />
        <SelectField label="Levels up" value={s.growth} options={[{ id: 'fast', name: 'Fast' }, { id: 'mediumFast', name: 'Medium fast' }, { id: 'mediumSlow', name: 'Medium slow' }, { id: 'slow', name: 'Slow' }, { id: 'erratic', name: 'Erratic' }, { id: 'fluctuating', name: 'Fluctuating' }]} onChange={(v) => set('Change growth', (d) => { d.growth = v })} />
        <NumberField label="Height (m)" value={s.height} min={0.1} max={100} step={0.1} onChange={(v) => set('Change height', (d) => { d.height = v }, 'h')} /><NumberField label="Weight (kg)" value={s.weight} min={0.1} max={9999} step={0.1} onChange={(v) => set('Change weight', (d) => { d.weight = v }, 'w')} />
        <SelectField label="Gender" value={String(s.female)} options={[...new Set(['null', '0', '12.5', '25', '50', '75', '87.5', '100', String(s.female)])].map((v) => ({ id: v, name: v === 'null' ? 'None' : v === '0' ? 'Always male' : v === '100' ? 'Always female' : `${v}% female` }))} onChange={(v) => set('Change gender', (d) => { d.female = v === 'null' ? null : Number(v) })} /></div>
        <TextField label="Description" multiline wide value={s.dex} onChange={(v) => set('Change description', (d) => { d.dex = v }, 'dex')} /></section>
    </>}
  </Database>
}

function LearnTable({ s, set }: { s: Species; set: (label: string, fn: (s: Species) => void, key?: string) => void }) {
  const p = useProject()
  const sort = (d: Species) => { d.learnset.sort((a, b) => a.level - b.level) }
  return <div className="learn" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node) && s.learnset.some((l, i) => i && l.level < s.learnset[i - 1].level)) set('Sort moves', sort, 'learn') }}>
    {s.learnset.map((l, i) => <div className="row" key={i}><span>Lv</span><NumberInput label="Level" value={l.level} min={1} max={100} onChange={(v) => set('Change moves', (d) => { d.learnset[i].level = Math.round(v) }, 'learn')} /><Picker label="Move" value={l.move} choices={() => moveChoices(p)} onChange={(v) => set('Change moves', (d) => { d.learnset[i].move = v })} /><IconButton icon="x" label="Remove move" onClick={() => set('Remove move', (d) => { d.learnset.splice(i, 1) })} /></div>)}
    <Picker label="Add a move" value="" empty="Add a move…" choices={() => moveChoices(p)} onChange={(move) => set('Add move', (d) => { d.learnset.push({ level: d.learnset[d.learnset.length - 1]?.level ?? 1, move }) })} /></div>
}

export function TrainersTab() {
  const p = useProject()
  return <Database<Trainer> kind="trainers" noun="trainer" make={(q) => newTrainer(q)} icon={(t) => <Pic path={t.sprite} size={36} />} note={(t) => t.title}>
    {(t, set) => <>
      <section className="grid2"><ImageSlot label="Battle picture" path={t.sprite} target={`trainers/${t.id}.png`} size={128} onSet={(v) => set('Change picture', (d) => { d.sprite = v })} />
        <div><div className="cols"><TextField label="Class" value={t.title} placeholder="e.g. Youngster" onChange={(v) => set('Change class', (d) => { d.title = v }, 'title')} /><TextField label="Name" required value={t.name} max={16} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} /></div>
          <div className="cols"><NumberField label="Prize money" value={t.money} max={999999} onChange={(v) => set('Change prize', (d) => { d.money = v }, 'money')} /><SelectField label="How well they battle" value={t.skill} options={[{ id: 'easy', name: 'Beginner' }, { id: 'normal', name: 'Normal' }, { id: 'smart', name: 'Clever' }]} onChange={(v) => set('Change skill', (d) => { d.skill = v })} /></div>
          <Field label="Battle music">{(id) => <Picker id={id} label="Battle music" value={t.music} none="No music" choices={() => musicChoices(p)} onChange={(v) => set('Change music', (d) => { d.music = v })} />}</Field></div></section>
      <section><h2>Team <small>{t.party.length} of 6</small></h2><div className="team">{t.party.map((m, i) => <div key={i} className="mon"><header><Pic path={p.species[m.species]?.sprites.front} size={64} /><Picker label={`Pokémon ${i + 1}`} value={m.species} choices={() => speciesChoices(p)} onChange={(v) => set('Change team', (d) => { d.party[i] = { ...d.party[i], species: v, moves: [] } })} /><IconButton icon="up" label="Move earlier" disabled={!i} onClick={() => set('Reorder team', (d) => { const [x] = d.party.splice(i, 1); d.party.splice(i - 1, 0, x) })} /><IconButton icon="x" label="Remove from team" onClick={() => set('Change team', (d) => { d.party.splice(i, 1) })} /></header>
        <div className="cols"><NumberField label="Level" value={m.level} min={1} max={100} onChange={(v) => set('Change level', (d) => { d.party[i].level = v }, `lv${i}`)} /><Field label="Holding">{(id) => <Picker id={id} label="Holding" value={m.item} none="Nothing" choices={() => itemChoices(p).filter((c) => p.items[c.id].effect.kind === 'held')} onChange={(v) => set('Change held item', (d) => { d.party[i].item = v })} />}</Field></div>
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
]
export function ItemsTab() {
  return <Database<Item> kind="items" noun="item" make={newItem} icon={(i) => <Pic path={i.icon} size={28} />} note={(i) => (i.price ? `$${i.price}` : '')}>
    {(i, set) => { const e = i.effect; const eff = (fn: (e: any) => void, key?: string) => set('Change effect', (d) => fn(d.effect), key); return <>
      <section className="grid2"><ImageSlot label="Picture" path={i.icon} target={`items/${i.id}.png`} size={64} onSet={(v) => set('Change picture', (d) => { d.icon = v })} /><div>
        <TextField label="Name" required value={i.name} max={20} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
        <div className="cols"><SelectField label="Bag pocket" value={i.pocket} options={[{ id: 'items', name: 'Items' }, { id: 'balls', name: 'Balls' }, { id: 'key', name: 'Key items' }]} onChange={(v) => set('Change pocket', (d) => { d.pocket = v })} /><NumberField label="Price" hint="0 means it can't be sold" value={i.price} max={999999} onChange={(v) => set('Change price', (d) => { d.price = v }, 'price')} /></div>
        <TextField label="Description" multiline value={i.desc} onChange={(v) => set('Change description', (d) => { d.desc = v }, 'desc')} /></div></section>
      <section><h2>What it does</h2><div className="cols"><SelectField label="Effect" value={e.kind} options={EFFECTS} onChange={(k) => set('Change effect', (d) => { d.effect = structuredClone(EFFECTS.find((x) => x.id === k)!.make); if (k === 'ball') d.pocket = 'balls' })} />
        {e.kind === 'heal' && <NumberField label="HP restored" value={e.hp} min={1} max={999} onChange={(v) => eff((x) => { x.hp = v }, 'hp')} />}
        {e.kind === 'ball' && <NumberField label="Catch strength" hint="1 is ordinary, 255 always works" value={e.bonus} min={0.1} max={255} step={0.1} onChange={(v) => eff((x) => { x.bonus = v }, 'bonus')} />}
        {e.kind === 'revive' && <NumberField label="HP afterwards (%)" value={e.percent} min={1} max={100} onChange={(v) => eff((x) => { x.percent = v }, 'pc')} />}
        {e.kind === 'cure' && <SelectField label="Cures" value={e.status} options={[{ id: 'all', name: 'Everything' }, { id: 'psn', name: 'Poison' }, { id: 'par', name: 'Paralysis' }, { id: 'slp', name: 'Sleep' }, { id: 'brn', name: 'Burn' }, { id: 'frz', name: 'Freezing' }]} onChange={(v) => eff((x) => { x.status = v })} />}
        {e.kind === 'held' && <Field label="Works like">{(id) => <Picker id={id} label="Works like" value={e.as} choices={heldChoices} onChange={(v) => eff((x) => { x.as = v })} />}</Field>}</div></section></> }}
  </Database>
}

export function MovesTab() {
  const p = useProject()
  const all = useMemo(() => builtinMoves(p.rules.mechanics), [p.rules.mechanics])
  const base = useMemo(() => all.map((m) => ({ id: m.id, name: m.name, note: m.desc })), [all])
  if (!Object.keys(p.moves).length) return <Empty title="Make your own moves" action={<Button look="primary" icon="plus" onClick={() => { const m = newMove(p); edit('Add move', (d) => { d.moves[m.id] = m }); setFocus('moves', m.id) }}>New move</Button>}>Your game already has {all.length} familiar moves with working effects. Here you can add ones of your own.</Empty>
  return <Database<CustomMove> kind="moves" noun="move" make={newMove} icon={(m) => <TypeTag type={m.type} />}>
    {(m, set) => <section className="narrow"><TextField label="Name" required value={m.name} max={20} onChange={(v) => set('Rename', (d) => { d.name = v }, 'name')} />
      <Field label="Extra effect" hint={`Does what ${all.find((b) => b.id === m.basedOn)?.name ?? 'this move'} does, with your numbers. ${all.find((b) => b.id === m.basedOn)?.desc ?? ''}`}>{(id) => <Picker id={id} label="Extra effect" value={m.basedOn} choices={base} onChange={(v) => set('Change effect', (d) => { d.basedOn = v })} />}</Field>
      <div className="cols"><SelectField label="Type" value={m.type} options={typeOptions} onChange={(v) => set('Change type', (d) => { d.type = v })} /><SelectField label="Kind" value={m.category} options={(['Physical', 'Special', 'Status'] as MoveCategory[]).map((c) => ({ id: c, name: c }))} onChange={(v) => set('Change kind', (d) => { d.category = v; if (v === 'Status') d.power = 0 })} /></div>
      <div className="cols three"><NumberField label="Power" value={m.power} max={250} onChange={(v) => set('Change power', (d) => { d.power = v }, 'pow')} /><NumberField label="Accuracy" hint="0 never misses" value={m.accuracy} max={100} onChange={(v) => set('Change accuracy', (d) => { d.accuracy = v }, 'acc')} /><NumberField label="PP" value={m.pp} min={1} max={64} onChange={(v) => set('Change PP', (d) => { d.pp = v }, 'pp')} /></div>
      <TextField label="Description" multiline value={m.desc} onChange={(v) => set('Change description', (d) => { d.desc = v }, 'desc')} /></section>}
  </Database>
}
const TypeTag = ({ type }: { type: string }) => <span className={`type t-${type.toLowerCase()}`}>{type.slice(0, 3)}</span>
