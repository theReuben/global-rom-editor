/** Event editor: a list of plain-language steps that can be dragged into order. */
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { DIRS, freshId, type Block, type BlockType, type Condition, type Dir, type Project } from '../../engine/project'
import { edit, studio, useProject } from '../store'
import { Button, Check, Icon, IconButton, NumberInput, Picker, Popover, Select } from '../ui'
import { itemChoices, mapChoices, musicChoices, soundChoices, speciesChoices, trainerChoices } from '../lists'

export const DIR_NAMES: { id: Dir; name: string }[] = [{ id: 'down', name: 'Down' }, { id: 'up', name: 'Up' }, { id: 'left', name: 'Left' }, { id: 'right', name: 'Right' }]
const first = (o: Record<string, unknown>) => Object.keys(o)[0] ?? ''

const KINDS: { t: BlockType; name: string; group: string; icon: string; make: (p: Project) => Block }[] = [
  { t: 'say', name: 'Say something', group: 'Talking', icon: 'sign', make: () => ({ t: 'say', text: '' }) },
  { t: 'ask', name: 'Ask yes or no', group: 'Talking', icon: 'sign', make: () => ({ t: 'ask', text: '', yes: [], no: [] }) },
  { t: 'giveItem', name: 'Give an item', group: 'Player', icon: 'gift', make: (p) => ({ t: 'giveItem', item: first(p.items), qty: 1 }) },
  { t: 'takeItem', name: 'Take an item', group: 'Player', icon: 'gift', make: (p) => ({ t: 'takeItem', item: first(p.items), qty: 1 }) },
  { t: 'givePokemon', name: 'Give a Pokémon', group: 'Player', icon: 'paw', make: (p) => ({ t: 'givePokemon', species: first(p.species), level: 5 }) },
  { t: 'money', name: 'Give or take money', group: 'Player', icon: 'gift', make: () => ({ t: 'money', amount: 500 }) },
  { t: 'heal', name: 'Heal the party', group: 'Player', icon: 'plus', make: () => ({ t: 'heal' }) },
  { t: 'shop', name: 'Open a shop', group: 'Player', icon: 'bag', make: () => ({ t: 'shop', items: [] }) },
  { t: 'storage', name: 'Open Pokémon storage', group: 'Player', icon: 'folder', make: () => ({ t: 'storage' }) },
  { t: 'trainerBattle', name: 'Battle a trainer', group: 'Battles', icon: 'zap', make: (p) => ({ t: 'trainerBattle', trainer: first(p.trainers) }) },
  { t: 'wildBattle', name: 'Battle a wild Pokémon', group: 'Battles', icon: 'zap', make: (p) => ({ t: 'wildBattle', species: first(p.species), level: 5 }) },
  { t: 'move', name: 'Walk someone', group: 'Movement', icon: 'walk', make: () => ({ t: 'move', who: 'self', steps: [] }) },
  { t: 'face', name: 'Turn someone', group: 'Movement', icon: 'walk', make: () => ({ t: 'face', who: 'self', dir: 'player' }) },
  { t: 'warp', name: 'Move the player to a map', group: 'Movement', icon: 'door', make: (p) => ({ t: 'warp', map: p.start.map, x: p.start.x, y: p.start.y, dir: 'down' }) },
  { t: 'if', name: 'Only if…', group: 'Story', icon: 'flag', make: () => ({ t: 'if', cond: { kind: 'switch', id: '', value: true }, then: [], else: [] }) },
  { t: 'switch', name: 'Set a story switch', group: 'Story', icon: 'flag', make: () => ({ t: 'switch', id: '', on: true }) },
  { t: 'var', name: 'Change a number', group: 'Story', icon: 'flag', make: () => ({ t: 'var', id: '', op: 'add', value: 1 }) },
  { t: 'end', name: 'Stop here', group: 'Story', icon: 'stop', make: () => ({ t: 'end' }) },
  { t: 'wait', name: 'Wait', group: 'Effects', icon: 'down', make: () => ({ t: 'wait', ms: 500 }) },
  { t: 'sound', name: 'Play a sound', group: 'Effects', icon: 'music', make: () => ({ t: 'sound', id: 'chip:item' }) },
  { t: 'music', name: 'Change the music', group: 'Effects', icon: 'music', make: () => ({ t: 'music', id: 'chip:town' }) },
]

/** Lets blocks move between nested lists: a drag knows how to remove itself. */
interface Ctx { root: Block[]; onChange: (b: Block[]) => void; people: { id: string; name: string }[] }
const Script = createContext<Ctx>(null!)
type Path = (string | number)[]
const at = (root: any, path: Path) => path.reduce((o, k) => o[k], root) as Block[]
let moving: { path: Path; index: number } | null = null

export function ScriptEditor({ script, onChange, people }: { script: Block[]; onChange: (b: Block[], key?: string) => void; people: { id: string; name: string }[] }) {
  return <Script.Provider value={{ root: script, onChange, people }}><List path={[]} label="Steps" /></Script.Provider>
}

function List({ path, label }: { path: Path; label: string }) {
  const { root, onChange } = useContext(Script)
  const list = at(root, path)
  const [over, setOver] = useState<number | null>(null)
  const change = (fn: (l: Block[], root: Block[]) => void) => { const r = structuredClone(root); fn(at(r, path), r); onChange(r) }
  const drop = (index: number) => {
    setOver(null)
    const m = moving
    moving = null
    if (!m) return
    // A block can't be dropped inside itself.
    if (path.length > m.path.length && m.path.every((k, i) => k === path[i]) && path[m.path.length] === m.index) return
    const r = structuredClone(root)
    const target = at(r, path), source = at(r, m.path)
    const [b] = source.splice(m.index, 1)
    target.splice(target === source && m.index < index ? index - 1 : index, 0, b)
    onChange(r)
  }
  const slot = (i: number) => ({
    onDragOver: (e: React.DragEvent) => { if (!moving) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setOver(i + (e.clientY > r.top + r.height / 2 ? 1 : 0)) },
    onDrop: (e: React.DragEvent) => { if (!moving) return; e.preventDefault(); e.stopPropagation(); drop(over ?? i) },
  })
  return <div className="blocks" onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}>
    <ol aria-label={label}>
      {list.map((b, i) => <li key={i} {...slot(i)} className={over === i ? 'before' : over === i + 1 && i === list.length - 1 ? 'after' : ''}>
        <BlockCard block={b} path={path} index={i} count={list.length}
          set={(fn) => change((l) => fn(l[i]))} remove={() => change((l) => { l.splice(i, 1) })}
          shift={(d) => change((l) => { const [x] = l.splice(i, 1); l.splice(i + d, 0, x) })} duplicate={() => change((l) => { l.splice(i, 0, structuredClone(l[i])) })} />
      </li>)}
    </ol>
    <div onDragOver={(e) => { if (moving) { e.preventDefault(); e.stopPropagation(); setOver(list.length) } }} onDrop={(e) => { if (moving) { e.preventDefault(); e.stopPropagation(); drop(list.length) } }}>
      <AddStep onAdd={(make) => change((l) => { l.push(make(studio().project)) })} />
    </div>
  </div>
}

function AddStep({ onAdd }: { onAdd: (make: (p: Project) => Block) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const groups = [...new Set(KINDS.map((k) => k.group))]
  return <>
    <button ref={ref} type="button" className="addstep" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="plus" size={15} />Add a step</button>
    {open && <Popover anchor={ref} width={400} onClose={() => setOpen(false)}><div className="stepmenu" role="menu">
      {groups.map((g) => <div key={g} role="group" aria-label={g}><h4>{g}</h4>{KINDS.filter((k) => k.group === g).map((k, i) => <button key={k.t} type="button" role="menuitem" autoFocus={g === 'Talking' && i === 0} onClick={() => { setOpen(false); onAdd(k.make) }}>{k.name}</button>)}</div>)}
    </div></Popover>}
  </>
}

function BlockCard({ block: b, path, index, count, set, remove, shift, duplicate }: { block: Block; path: Path; index: number; count: number; set: (fn: (b: any) => void) => void; remove: () => void; shift: (d: number) => void; duplicate: () => void }) {
  const p = useProject()
  const { people } = useContext(Script)
  const [grab, setGrab] = useState(false)
  const kind = KINDS.find((k) => k.t === b.t)!
  const num = (label: string, key: string, min: number, max: number) => <NumberInput label={label} value={(b as any)[key]} min={min} max={max} onChange={(v) => set((d) => { d[key] = v })} />
  const pick = (label: string, key: string, choices: () => ReturnType<typeof itemChoices>) => <Picker label={label} value={(b as any)[key]} choices={choices} onChange={(v) => set((d) => { d[key] = v })} />
  const who = (key = 'who') => <Select label="Who" value={(b as any)[key]} options={[{ id: 'self', name: 'This one' }, { id: 'player', name: 'The player' }, ...people]} onChange={(v) => set((d) => { d[key] = v })} />
  const nest = (key: string) => [...path, index, key]
  let body: ReactNode = null
  switch (b.t) {
    case 'say': body = <><textarea aria-label="What is said" rows={2} value={b.text} placeholder="What do they say?" onChange={(e) => set((d) => { d.text = e.target.value })} />
      <input type="text" aria-label="Speaker's name" placeholder="Speaker's name (optional)" value={b.name ?? ''} onChange={(e) => set((d) => { if (e.target.value) d.name = e.target.value; else delete d.name })} /></>; break
    case 'ask': body = <><textarea aria-label="Question" rows={2} value={b.text} placeholder="What do they ask?" onChange={(e) => set((d) => { d.text = e.target.value })} />
      <h5>If yes</h5><List path={nest('yes')} label="If yes" /><h5>If no</h5><List path={nest('no')} label="If no" /></>; break
    case 'if': body = <><ConditionEditor value={b.cond} onChange={(c) => set((d) => { d.cond = c })} /><h5>Then</h5><List path={nest('then')} label="Then" /><h5>Otherwise</h5><List path={nest('else')} label="Otherwise" /></>; break
    case 'switch': body = <div className="row"><SwitchPicker value={b.id} onChange={(id) => set((d) => { d.id = id })} /><Select label="Set to" value={b.on ? 'on' : 'off'} options={[{ id: 'on', name: 'On' }, { id: 'off', name: 'Off' }]} onChange={(v) => set((d) => { d.on = v === 'on' })} /></div>; break
    case 'var': body = <div className="row"><SwitchPicker variables value={b.id} onChange={(id) => set((d) => { d.id = id })} /><Select label="How" value={b.op} options={[{ id: 'add', name: 'Add' }, { id: 'set', name: 'Set to' }]} onChange={(v) => set((d) => { d.op = v })} />{num('Amount', 'value', -99999, 99999)}</div>; break
    case 'giveItem': case 'takeItem': body = <div className="row">{pick('Item', 'item', () => itemChoices(p))}{num('How many', 'qty', 1, 99)}</div>; break
    case 'givePokemon': case 'wildBattle': body = <div className="row">{pick('Pokémon', 'species', () => speciesChoices(p))}<span>Lv</span>{num('Level', 'level', 1, 100)}</div>; break
    case 'money': body = <>{num('Amount', 'amount', -999999, 999999)}<p className="hint">Use a minus to take money.</p></>; break
    case 'trainerBattle': body = pick('Trainer', 'trainer', () => trainerChoices(p)); break
    case 'shop': body = <ItemSet value={b.items} onChange={(v) => set((d) => { d.items = v })} />; break
    case 'warp': body = <><div className="row">{pick('Map', 'map', () => mapChoices(p))}</div><div className="row"><span>X</span>{num('Across', 'x', 0, 999)}<span>Y</span>{num('Down', 'y', 0, 999)}<Select label="Facing" value={b.dir} options={DIR_NAMES} onChange={(v) => set((d) => { d.dir = v })} /></div></>; break
    case 'face': body = <div className="row">{who()}<Select label="Direction" value={b.dir} options={[{ id: 'player', name: 'Towards the player' }, ...DIR_NAMES]} onChange={(v) => set((d) => { d.dir = v })} /></div>; break
    case 'move': body = <><div className="row">{who()}</div><div className="steps" aria-label={`Steps: ${b.steps.join(', ') || 'none'}`}>
      {b.steps.map((s, i) => <button key={i} type="button" className="chip" aria-label={`Remove step ${i + 1}, ${s}`} title="Remove" onClick={() => set((d) => { d.steps.splice(i, 1) })}><Icon name={s} size={14} /></button>)}{!b.steps.length && <span className="hint">Press the arrows to add steps.</span>}</div>
      <div className="row">{DIRS.map((d2) => <IconButton key={d2} icon={d2} label={`Add a step ${d2}`} onClick={() => set((d) => { d.steps.push(d2) })} />)}</div></>; break
    case 'wait': body = <div className="row"><NumberInput label="Seconds" value={b.ms / 1000} min={0.1} max={30} step={0.1} onChange={(v) => set((d) => { d.ms = Math.round(v * 1000) })} /><span>seconds</span></div>; break
    case 'sound': body = pick('Sound', 'id', () => soundChoices(p)); break
    case 'music': body = <Picker label="Music" value={b.id} none="No music" choices={() => musicChoices(p)} onChange={(v) => set((d) => { d.id = v })} />; break
  }
  return <div className={`block g-${kind.group.toLowerCase()}`} draggable={grab}
    onDragStart={(e) => { e.stopPropagation(); moving = { path, index }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', kind.name) }} onDragEnd={() => { moving = null; setGrab(false) }}>
    <header><span className="grip" onPointerDown={() => setGrab(true)} onPointerUp={() => setGrab(false)} title="Drag to reorder"><Icon name="grip" size={15} /></span><strong>{kind.name}</strong>
      <IconButton icon="up" label={`Move ${kind.name} up`} disabled={index === 0} onClick={() => shift(-1)} /><IconButton icon="down" label={`Move ${kind.name} down`} disabled={index === count - 1} onClick={() => shift(1)} />
      <IconButton icon="copy" label={`Duplicate ${kind.name}`} onClick={duplicate} /><IconButton icon="trash" label={`Delete ${kind.name}`} onClick={remove} /></header>
    {body && <div className="blockbody">{body}</div>}
  </div>
}

export function ItemSet({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const p = useProject()
  return <div className="chips">
    {value.map((id) => <span key={id} className="chip">{p.items[id]?.name ?? id}<button type="button" aria-label={`Remove ${p.items[id]?.name ?? id}`} onClick={() => onChange(value.filter((v) => v !== id))}><Icon name="x" size={12} /></button></span>)}
    <Picker label="Add an item for sale" value="" empty="Add an item…" choices={() => itemChoices(p).filter((c) => !value.includes(c.id))} onChange={(v) => onChange([...value, v])} />
  </div>
}

/** Picks a story switch or number by name, or creates one on the spot. */
export function SwitchPicker({ value, onChange, variables }: { value: string; onChange: (id: string) => void; variables?: boolean }) {
  const p = useProject()
  const key = variables ? 'variables' : 'switches', noun = variables ? 'number' : 'switch'
  const [naming, setNaming] = useState<string | null>(null)
  const add = () => {
    const name = naming!.trim()
    if (!name) return setNaming(null)
    const id = freshId(p[key], name)
    edit(`New ${noun}`, (d) => { d[key][id] = name })
    onChange(id)
    setNaming(null)
  }
  if (naming !== null) return <span className="row"><input autoFocus type="text" aria-label={`Name of the new ${noun}`} placeholder={variables ? 'e.g. Badges' : 'e.g. Met the professor'} value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }} /><Button small look="primary" onClick={add}>Add</Button></span>
  return <Picker label={variables ? 'Number' : 'Switch'} value={value} empty={`Choose a ${noun}…`} choices={[...Object.entries(p[key]).map(([id, name]) => ({ id, name })), { id: '+new', name: `New ${noun}…` }]} onChange={(v) => (v === '+new' ? setNaming('') : onChange(v))} />
}

export function ConditionEditor({ value: c, onChange }: { value: Condition; onChange: (c: Condition) => void }) {
  const p = useProject()
  const yes = c.value !== false
  const bool = (a: string, b: string) => <Select label="Test" value={yes ? 'y' : 'n'} options={[{ id: 'y', name: a }, { id: 'n', name: b }]} onChange={(v) => onChange({ ...c, value: v === 'y' })} />
  return <div className="cond">
    <Select label="What to check" value={c.kind} options={[{ id: 'switch', name: 'Story switch' }, { id: 'var', name: 'Number' }, { id: 'item', name: 'Item in the bag' }, { id: 'party', name: 'Has any Pokémon' }]}
      onChange={(k) => onChange(k === 'var' ? { kind: k, id: '', op: '>=', value: 1 } : { kind: k, id: '', value: true })} />
    {c.kind === 'switch' && <><SwitchPicker value={c.id} onChange={(id) => onChange({ ...c, id })} />{bool('is on', 'is off')}</>}
    {c.kind === 'var' && <><SwitchPicker variables value={c.id} onChange={(id) => onChange({ ...c, id })} /><Select label="Compare" value={c.op ?? '>='} options={[{ id: '>=', name: 'is at least' }, { id: '<=', name: 'is at most' }, { id: '=', name: 'is exactly' }]} onChange={(op) => onChange({ ...c, op })} /><NumberInput label="Value" value={Number(c.value ?? 0)} min={-99999} max={99999} onChange={(v) => onChange({ ...c, value: v })} /></>}
    {c.kind === 'item' && <><Picker label="Item" value={c.id} choices={() => itemChoices(p)} onChange={(id) => onChange({ ...c, id })} />{bool('is there', 'is not there')}</>}
    {c.kind === 'party' && bool('yes', 'no')}
  </div>
}
export function ShowIf({ value, onChange }: { value: Condition | null | undefined; onChange: (c: Condition | null) => void }) {
  return <><Check label="Only appears sometimes" hint="For example, after a story switch is on" checked={!!value} onChange={(v) => onChange(v ? { kind: 'switch', id: '', value: true } : null)} />{value && <ConditionEditor value={value} onChange={onChange} />}</>
}
