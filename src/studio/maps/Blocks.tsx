/** Event editor: a list of plain-language steps that can be dragged into order. */
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { AMOUNTS as COUNTED, TALLIES, CONTESTS, mapNested, DIRS, EMOTES, freshId, MAP_MUSIC, typesOf, WEATHERS, type Block, type BlockType, type Condition, type ConditionKind, type Dir, type MoveStep, type Project } from '../../engine/project'
import { edit, go, studio, useProject } from '../store'
import { MapPoint } from './MapPoint'
import { Button, Check, Icon, IconButton, NumberInput, Picker, Popover, Select, TextField, toast } from '../ui'
import { characterChoices, itemChoices, mapChoices, moveChoices, musicChoices, soundChoices, speciesChoices, trainerChoices } from '../lists'
import { NATURES } from '../../engine/battle/formulas'

export const DIR_NAMES: { id: Dir; name: string }[] = [{ id: 'down', name: 'Down' }, { id: 'up', name: 'Up' }, { id: 'left', name: 'Left' }, { id: 'right', name: 'Right' }]
const first = (o: Record<string, unknown>) => Object.keys(o)[0] ?? ''

const KINDS: { t: BlockType; name: string; group: string; icon: string; make: (p: Project) => Block }[] = [
  { t: 'say', name: 'Say something', group: 'Talking', icon: 'sign', make: () => ({ t: 'say', text: '' }) },
  { t: 'ask', name: 'Ask yes or no', group: 'Talking', icon: 'sign', make: () => ({ t: 'ask', text: '', yes: [], no: [] }) },
  { t: 'choose', name: 'Offer choices', group: 'Talking', icon: 'sign', make: () => ({ t: 'choose', text: '', options: [{ label: '', then: [] }, { label: '', then: [] }] }) },
  { t: 'typeText', name: 'Ask for a name or word', group: 'Talking', icon: 'sign', make: () => ({ t: 'typeText', id: '', text: '', suggest: '' }) },
  { t: 'giveItem', name: 'Give an item', group: 'Player', icon: 'gift', make: (p) => ({ t: 'giveItem', item: first(p.items), qty: 1 }) },
  { t: 'takeItem', name: 'Take an item', group: 'Player', icon: 'gift', make: (p) => ({ t: 'takeItem', item: first(p.items), qty: 1 }) },
  { t: 'givePokemon', name: 'Give a Pokémon', group: 'Player', icon: 'paw', make: (p) => ({ t: 'givePokemon', species: first(p.species), level: 5 }) },
  { t: 'befriend', name: 'Change friendship', group: 'Player', icon: 'heart', make: () => ({ t: 'befriend', amount: 20 }) },
  { t: 'pick', name: 'Choose a Pokémon', group: 'Player', icon: 'paw', make: () => ({ t: 'pick', text: '', then: [], else: [] }) },
  { t: 'offer', name: 'Ask for an item', group: 'Player', icon: 'gift', make: () => ({ t: 'offer', text: '', likes: [], then: [], other: [], else: [] }) },
  { t: 'ribbon', name: 'Give a ribbon', group: 'Player', icon: 'flag', make: () => ({ t: 'ribbon', name: 'Effort Ribbon' }) },
  { t: 'ride', name: 'Get on or off the bike', group: 'Player', icon: 'arrows', make: () => ({ t: 'ride', on: true }) },
  { t: 'seen', name: 'Show in the Pokédex', group: 'Player', icon: 'paw', make: (p) => ({ t: 'seen', species: first(p.species) }) },
  { t: 'lottery', name: 'Draw a lottery number', group: 'Player', icon: 'gift', make: () => ({ t: 'lottery', ticket: '', id: '' }) },
  { t: 'clock', name: 'Time a challenge', group: 'Story', icon: 'flag', make: () => ({ t: 'clock', go: true, id: '' }) },
  { t: 'money', name: 'Give or take money', group: 'Player', icon: 'gift', make: () => ({ t: 'money', amount: 500 }) },
  { t: 'heal', name: 'Heal the party', group: 'Player', icon: 'plus', make: () => ({ t: 'heal' }) },
  { t: 'rest', name: 'Set where the player wakes up', group: 'Player', icon: 'flag', make: (p) => ({ t: 'rest', map: p.start.map, x: p.start.x, y: p.start.y, dir: 'down' }) },
  { t: 'shop', name: 'Open a shop', group: 'Player', icon: 'bag', make: () => ({ t: 'shop', items: [] }) },
  { t: 'nursery', name: 'Look after Pokémon and eggs', group: 'Player', icon: 'paw', make: () => ({ t: 'nursery' }) },
  { t: 'call', name: 'Get a phone call', group: 'Talking', icon: 'sign', make: () => ({ t: 'call', name: '', text: '' }) },
  { t: 'tv', name: 'Watch television', group: 'Talking', icon: 'sign', make: () => ({ t: 'tv' }) },
  { t: 'storage', name: 'Open Pokémon storage', group: 'Player', icon: 'folder', make: () => ({ t: 'storage' }) },
  { t: 'takePokemon', name: 'Take a Pokémon', group: 'Player', icon: 'paw', make: (p) => ({ t: 'takePokemon', species: first(p.species) }) },
  { t: 'friends', name: 'Play with a friend', group: 'Player', icon: 'paw', make: () => ({ t: 'friends' }) },
  { t: 'trade', name: 'Trade Pokémon', group: 'Player', icon: 'paw', make: (p) => ({ t: 'trade', want: first(p.species), species: first(p.species), nickname: '', then: [], else: [] }) },
  { t: 'teach', name: 'Teach a move', group: 'Player', icon: 'zap', make: () => ({ t: 'teach', move: 'tackle' }) },
  { t: 'moves', name: 'Help with moves and names', group: 'Player', icon: 'paw', make: () => ({ t: 'moves', how: 'remember' }) },
  { t: 'coins', name: 'Give or take coins', group: 'Games', icon: 'gift', make: () => ({ t: 'coins', amount: 50 }) },
  { t: 'arcade', name: 'Play for coins', group: 'Games', icon: 'gift', make: () => ({ t: 'arcade', game: 'slots', luck: 2 }) },
  { t: 'contest', name: 'Hold a contest', group: 'Games', icon: 'flag', make: () => ({ t: 'contest', kind: '', rank: 1, then: [], else: [] }) },
  { t: 'crush', name: 'Crush berries', group: 'Games', icon: 'gift', make: () => ({ t: 'crush', id: '' }) },
  { t: 'painting', name: 'Show a contest painting', group: 'Games', icon: 'flag', make: () => ({ t: 'painting', of: 1 }) },
  { t: 'light', name: 'Change the light', group: 'Effects', icon: 'zap', make: () => ({ t: 'light', percent: 25 }) },
  { t: 'blend', name: 'Blend berries', group: 'Games', icon: 'gift', make: () => ({ t: 'blend' }) },
  { t: 'decorate', name: 'Decorate this room', group: 'Games', icon: 'map', make: () => ({ t: 'decorate' }) },
  { t: 'badge', name: 'Give a badge', group: 'Player', icon: 'flag', make: (p) => ({ t: 'badge', id: p.badges?.[0]?.id ?? '', on: true }) },
  { t: 'look', name: "Change the player's look", group: 'Player', icon: 'users', make: (p) => ({ t: 'look', sprite: p.start.sprite }) },
  { t: 'trainerBattle', name: 'Battle a trainer', group: 'Battles', icon: 'zap', make: (p) => ({ t: 'trainerBattle', trainer: first(p.trainers) }) },
  { t: 'wildBattle', name: 'Battle a wild Pokémon', group: 'Battles', icon: 'zap', make: (p) => ({ t: 'wildBattle', species: first(p.species), level: 5 }) },
  { t: 'series', name: 'Battle several trainers in a row', group: 'Battles', icon: 'zap', make: (p) => ({ t: 'series', battles: 7, team: 3, level: 50, trainers: Object.keys(p.trainers).slice(0, 7), then: [], else: [] }) },
  { t: 'safari', name: 'Start a safari', group: 'Battles', icon: 'paw', make: (p) => ({ t: 'safari', balls: 30, steps: 500, then: [{ t: 'warp', map: p.start.map, x: p.start.x, y: p.start.y, dir: 'down' }] }) },
  { t: 'roam', name: 'Let a Pokémon roam the land', group: 'Battles', icon: 'paw', make: (p) => ({ t: 'roam', species: first(p.species), level: 40, on: true }) },
  { t: 'move', name: 'Walk someone', group: 'Movement', icon: 'walk', make: () => ({ t: 'move', who: 'self', steps: [] }) },
  { t: 'settle', name: 'Wait until everyone has arrived', group: 'Movement', icon: 'walk', make: () => ({ t: 'settle' }) },
  { t: 'face', name: 'Turn someone', group: 'Movement', icon: 'walk', make: () => ({ t: 'face', who: 'self', dir: 'player' }) },
  { t: 'warp', name: 'Move the player to a map', group: 'Movement', icon: 'door', make: (p) => ({ t: 'warp', map: p.start.map, x: p.start.x, y: p.start.y, dir: 'down' }) },
  { t: 'place', name: 'Put someone somewhere', group: 'Movement', icon: 'walk', make: () => ({ t: 'place', who: 'self', x: 0, y: 0, dir: 'down' }) },
  { t: 'vanish', name: 'Make someone leave or return', group: 'Movement', icon: 'walk', make: () => ({ t: 'vanish', who: 'self', gone: true }) },
  { t: 'emote', name: 'Show a feeling', group: 'Movement', icon: 'sign', make: () => ({ t: 'emote', who: 'self', emote: '!' }) },
  { t: 'if', name: 'Only if…', group: 'Story', icon: 'flag', make: () => ({ t: 'if', cond: { kind: 'switch', id: '', value: true }, then: [], else: [] }) },
  { t: 'switch', name: 'Set a story switch', group: 'Story', icon: 'flag', make: () => ({ t: 'switch', id: '', on: true }) },
  { t: 'var', name: 'Change a number', group: 'Story', icon: 'flag', make: () => ({ t: 'var', id: '', op: 'add', value: 1 }) },
  { t: 'every', name: 'Every so often', group: 'Story', icon: 'flag', make: (p) => ({ t: 'every', hours: 24, key: Math.random().toString(36).slice(2, 8), then: [{ t: 'giveItem', item: first(p.items), qty: 1 }], else: [{ t: 'say', text: "There's nothing here yet." }] }) },
  { t: 'random', name: 'By chance', group: 'Story', icon: 'flag', make: () => ({ t: 'random', percent: 50, then: [], else: [] }) },
  { t: 'shared', name: 'Run a shared event', group: 'Story', icon: 'flag', make: (p) => ({ t: 'shared', id: first(p.events ?? {}) }) },
  { t: 'word', name: 'Fill in a word', group: 'Story', icon: 'sign', make: (p) => ({ t: 'word', id: first(p.texts ?? {}), text: '' }) },
  { t: 'beat', name: 'Mark a trainer as beaten', group: 'Story', icon: 'flag', make: (p) => ({ t: 'beat', trainer: first(p.trainers), on: true }) },
  { t: 'swap', name: 'Swap tiles', group: 'Story', icon: 'map', make: () => ({ t: 'swap', cells: [] }) },
  { t: 'shift', name: 'Move the floor', group: 'Story', icon: 'arrows', make: () => ({ t: 'shift', tiles: [], turn: true }) },
  { t: 'form', name: 'Change how this place looks', group: 'Story', icon: 'map', make: () => ({ t: 'form', id: '' }) },
  { t: 'tile', name: 'Change a tile', group: 'Story', icon: 'map', make: () => ({ t: 'tile', x: 0, y: 0, cells: [0, 0, 0, 0] }) },
  { t: 'fame', name: 'Enter the Hall of Fame', group: 'Story', icon: 'flag', make: () => ({ t: 'fame' }) },
  { t: 'credits', name: 'End the game with credits', group: 'Story', icon: 'stop', make: () => ({ t: 'credits' }) },
  { t: 'end', name: 'Stop here', group: 'Story', icon: 'stop', make: () => ({ t: 'end' }) },
  { t: 'wait', name: 'Wait', group: 'Effects', icon: 'down', make: () => ({ t: 'wait', ms: 500 }) },
  { t: 'sound', name: 'Play a sound', group: 'Effects', icon: 'music', make: () => ({ t: 'sound', id: 'chip:item' }) },
  { t: 'music', name: 'Change the music', group: 'Effects', icon: 'music', make: () => ({ t: 'music', id: 'chip:town' }) },
  { t: 'fade', name: 'Fade the screen', group: 'Effects', icon: 'image', make: () => ({ t: 'fade', to: 'black', ms: 500 }) },
  { t: 'shake', name: 'Shake the screen', group: 'Effects', icon: 'image', make: () => ({ t: 'shake', ms: 700 }) },
  { t: 'flash', name: 'Flash the screen', group: 'Effects', icon: 'image', make: () => ({ t: 'flash' }) },
  { t: 'camera', name: 'Move the view', group: 'Effects', icon: 'image', make: () => ({ t: 'camera', dx: 0, dy: -4, ms: 1000 }) },
  { t: 'weather', name: 'Change the weather', group: 'Effects', icon: 'image', make: () => ({ t: 'weather', kind: 'rain' }) },
  { t: 'cry', name: "Play a Pokémon's cry", group: 'Effects', icon: 'music', make: (p) => ({ t: 'cry', species: first(p.species) }) },
  { t: 'picture', name: 'Show a Pokémon', group: 'Effects', icon: 'paw', make: (p) => ({ t: 'picture', species: first(p.species) }) },
]

/** Lets blocks move between nested lists: a drag knows how to remove itself. */
interface Ctx { root: Block[]; onChange: (b: Block[]) => void; people: { id: string; name: string }[] }
const Script = createContext<Ctx>(null!)
type Path = (string | number)[]
const at = (root: any, path: Path) => path.reduce((o, k) => o[k], root) as Block[]
/** A copy whose timed steps keep their own time. */
const afresh = (list: Block[]): Block[] => list.map((b) => ({ ...mapNested(structuredClone(b), afresh), ...(b.t === 'every' ? { key: Math.random().toString(36).slice(2, 8) } : {}) }) as Block)
let clip: Block[] | null = null
let moving: { path: Path; index: number } | null = null

export function ScriptEditor({ script, onChange, people }: { script: Block[]; onChange: (b: Block[], key?: string) => void; people: { id: string; name: string }[] }) {
  return <Script.Provider value={{ root: script, onChange, people }}><List path={[]} label="Steps" /></Script.Provider>
}

function List({ path, label }: { path: Path; label: string }) {
  const { root, onChange } = useContext(Script)
  const list = at(root, path)
  const [over, setOver] = useState<number | null>(null), [, poke] = useState(0)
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
          shift={(d) => change((l) => { const [x] = l.splice(i, 1); l.splice(i + d, 0, x) })} duplicate={() => change((l) => { l.splice(i, 0, afresh([l[i]])[0]) })} />
      </li>)}
    </ol>
    <div onDragOver={(e) => { if (moving) { e.preventDefault(); e.stopPropagation(); setOver(list.length) } }} onDrop={(e) => { if (moving) { e.preventDefault(); e.stopPropagation(); drop(list.length) } }}>
      <div className="addrow"><AddStep onAdd={(make) => change((l) => { l.push(make(studio().project)) })} />
        {list.length > 0 && !path.length && <Button small look="quiet" icon="copy" onClick={() => { clip = structuredClone(list); toast('Steps copied. Paste them into any event.'); poke((n) => n + 1) }}>Copy steps</Button>}
        {clip && <Button small look="quiet" onClick={() => change((l) => { l.push(...afresh(clip!)) })}>Paste steps</Button>}</div>
    </div>
  </div>
}

function AddStep({ onAdd }: { onAdd: (make: (p: Project) => Block) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const [q, setQ] = useState('')
  const found = KINDS.filter((k) => `${k.name} ${k.group}`.toLowerCase().includes(q.trim().toLowerCase()))
  const groups = [...new Set(found.map((k) => k.group))]
  const add = (k: (typeof KINDS)[0]) => { setOpen(false); setQ(''); onAdd(k.make) }
  return <>
    <button ref={ref} type="button" className="addstep" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="plus" size={15} />Add a step</button>
    {open && <Popover anchor={ref} width={440} onClose={() => { setOpen(false); setQ('') }}><div className="stepfind"><input type="search" autoFocus aria-label="Search steps" placeholder="Search steps" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); add(found[0]) } }} /></div>{!found.length && <p className="hint pad">No step like that.</p>}<div className="stepmenu" role="menu">
      {groups.map((g) => <div key={g} role="group" aria-label={g}><h4>{g}</h4>{found.filter((k) => k.group === g).map((k) => <button key={k.t} type="button" role="menuitem" onClick={() => add(k)}>{k.name}</button>)}</div>)}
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
  const nest = (...key: (string | number)[]) => [...path, index, ...key]
  const [spot, setSpot] = useState(false)
  const words = (label: string, key: string, hint: string) => <WordBox label={label} value={(b as any)[key]} placeholder={hint} onChange={(v) => set((d) => { d[key] = v })} />
  const secs = <div className="row"><NumberInput label="Seconds" value={(b as any).ms / 1000} min={0.1} max={30} step={0.1} onChange={(v) => set((d) => { d.ms = Math.round(v * 1000) })} /><span>seconds</span></div>
  const facing = <Select label="Facing" value={(b as any).dir} options={DIR_NAMES} onChange={(v) => set((d) => { d.dir = v })} />
  let body: ReactNode = null
  switch (b.t) {
    case 'call': body = <><TextField label="Who is calling" value={b.name} onChange={(v) => set((d) => { d.name = v })} />{words('What they say', 'text', 'What do they say?')}</>; break
    case 'tv': body = <p className="hint">Shows one of the television shows made in Story, or something about the player when there are none.</p>; break
    case 'say': body = <>{words('What is said', 'text', 'What do they say?')}
      <input type="text" aria-label="Speaker's name" placeholder="Speaker's name (optional)" value={b.name ?? ''} onChange={(e) => set((d) => { if (e.target.value) d.name = e.target.value; else delete d.name })} /></>; break
    case 'ask': body = <>{words('Question', 'text', 'What do they ask?')}
      <h5>If yes</h5><List path={nest('yes')} label="If yes" /><h5>If no</h5><List path={nest('no')} label="If no" /></>; break
    case 'if': body = <><ConditionEditor value={b.cond} onChange={(c) => set((d) => { d.cond = c })} /><h5>Then</h5><List path={nest('then')} label="Then" /><h5>Otherwise</h5><List path={nest('else')} label="Otherwise" /></>; break
    case 'switch': body = <div className="row"><SwitchPicker value={b.id} onChange={(id) => set((d) => { d.id = id })} /><Select label="Set to" value={b.on ? 'on' : 'off'} options={[{ id: 'on', name: 'On' }, { id: 'off', name: 'Off' }]} onChange={(v) => set((d) => { d.on = v === 'on' })} /></div>; break
    case 'var': body = <div className="row"><SwitchPicker variables value={b.id} onChange={(id) => set((d) => { d.id = id })} /><Select label="How" value={b.op} options={[{ id: 'add', name: 'Add' }, { id: 'set', name: 'Set to' }, { id: 'random', name: 'Pick at random, below' }]} onChange={(v) => set((d) => { d.op = v })} /><Select label="Amount from" value={b.of ?? (b.from !== undefined ? 'from' : '')} options={[{ id: '', name: 'this amount' }, { id: 'from', name: 'another number' }, ...CHECKS.filter((k) => AMOUNTS.includes(k.id) && k.id !== 'var' && k.id !== 'flair')]} onChange={(v) => set((d) => { delete d.from; delete d.of; if (v === 'from') d.from = ''; else if (v) d.of = v })} />{b.of ? null : b.from !== undefined ? <SwitchPicker variables value={b.from} onChange={(id) => set((d) => { d.from = id })} /> : num('Amount', 'value', -99999, 99999)}</div>; break
    case 'choose': body = <>{words('Question', 'text', 'What do they ask?')}{b.options.map((o, i) => <div key={i} className="choiceopt"><div className="row"><input type="text" aria-label={`Choice ${i + 1}`} placeholder={`Choice ${i + 1}`} value={o.label} onChange={(e) => set((d) => { d.options[i].label = e.target.value })} /><IconButton icon="x" label={`Remove choice ${i + 1}`} disabled={b.options.length < 2} onClick={() => set((d) => { d.options.splice(i, 1) })} /></div><List path={nest('options', i, 'then')} label={`After choice ${i + 1}`} /></div>)}
      <Button small icon="plus" disabled={b.options.length >= 12} onClick={() => set((d) => { d.options.push({ label: '', then: [] }) })}>Add a choice</Button></>; break
    case 'typeText': body = <>{words('Question', 'text', 'e.g. What is your rival called?')}<div className="row"><span>Save as</span><Select label="Save as" value={b.id ? 'word' : ''} options={[{ id: '', name: "The player's name" }, { id: 'word', name: 'A word' }]} onChange={(v) => set((d) => { d.id = v ? (first(p.texts ?? {}) || '?') : '' })} />{b.id && <SwitchPicker kind="texts" value={b.id} onChange={(id) => set((d) => { d.id = id })} />}</div>
      {b.id && <input type="text" aria-label="Suggested answer" placeholder="Suggested answer" value={b.suggest} onChange={(e) => set((d) => { d.suggest = e.target.value })} />}
      {b.id && <Check label="Room for a whole sentence" checked={!!b.long} onChange={(v) => set((d) => { d.long = v || undefined })} />}</>; break
    case 'word': body = <><SwitchPicker kind="texts" value={b.id} onChange={(id) => set((d) => { d.id = id })} />{words('Becomes', 'text', 'e.g. the red team')}</>; break
    case 'every': body = <><div className="row">{num('Hours', 'hours', 1, 720)}<span>hours apart, by the player's clock. Good for berries, daily gifts and visitors.</span></div><h5>When it's time</h5><List path={nest('then')} label="When it's time" /><h5>Until then</h5><List path={nest('else')} label="Until then" /></>; break
    case 'safari': body = <><Select label="What to do" value={b.balls ? 'start' : 'end'} options={[{ id: 'start', name: 'Start a visit' }, { id: 'end', name: 'End the visit early' }]} onChange={(v) => set((d) => { d.balls = v === 'start' ? 30 : 0 })} />
      {b.balls > 0 && <><div className="row">{num('Balls', 'balls', 1, 99)}<span>balls and</span>{num('Steps', 'steps', 10, 9999)}<span>steps. Wild Pokémon are met with balls, bait and rocks instead of a battle.</span></div><h5>When it's over</h5><List path={nest('then')} label="When it's over" /></>}</>; break
    case 'roam': body = <><div className="row">{pick('Pokémon', 'species', () => speciesChoices(p))}<Select label="What to do" value={b.on ? 'on' : 'off'} options={[{ id: 'on', name: 'starts roaming' }, { id: 'off', name: 'stops roaming' }]} onChange={(v) => set((d) => { d.on = v === 'on' })} />{b.on && <><span>at level</span>{num('Level', 'level', 1, 100)}</>}</div>{b.on && <p className="hint">It moves between outdoor maps with wild Pokémon, flees after one turn, and stays hurt between meetings.</p>}</>; break
    case 'fame': body = <p className="hint">Shows the party one by one and remembers it. Players can look back from their trainer card.</p>; break
    case 'series': body = <><Select label="How it goes" value={b.shape ?? ''} options={[{ id: '', name: 'One battle after another' }, { id: 'bracket', name: 'A knockout tournament' }, { id: 'doors', name: 'Rooms with three doors each' }, { id: 'maze', name: 'Floors of a dark maze' }]} onChange={(v) => set((d) => {
        delete d.shape; delete d.bring; delete d.pieces
        if (v) d.shape = v
        if (v === 'bracket') { d.battles = 3; d.team = 2; d.bring = 3 }
        if (v === 'doors') d.battles = 14
        if (v === 'maze') { d.battles = 5; d.pieces = [] }
        if (v) { delete d.borrow; delete d.rule }
      })} />
      <p className="hint">{b.shape === 'bracket' ? 'Players can look at each opponent first. The other matches play out by themselves.' : b.shape === 'doors' ? 'Behind each door is a trainer, a wild Pokémon, a rest, a trap or nothing. Nobody is healed on the way.' : b.shape === 'maze' ? 'Each floor is put together from your maps, with trainers and items to find. Players start with an empty bag. Steps after this one are skipped, so put what comes next in the lists below.' : 'The party is healed before each battle.'}</p>
      {b.shape === 'maze' && <><h5>Maps to build floors from</h5><p className="hint">Use maps of the same size and tiles, open on the same sides.</p>{(b.pieces ?? []).map((m, i) => <div className="row" key={i}><Picker label={`Piece ${i + 1}`} value={m} choices={() => mapChoices(p)} onChange={(v) => set((d) => { d.pieces![i] = v })} /><IconButton icon="trash" label={`Remove piece ${i + 1}`} onClick={() => set((d) => { d.pieces!.splice(i, 1) })} /></div>)}
        <Picker label="Add a map" value="" empty="Add a map…" choices={() => mapChoices(p)} onChange={(v) => set((d) => { (d.pieces ??= []).push(v) })} /></>}
      {b.shape === 'bracket' && <div className="row"><span>Players enter</span><NumberInput label="Pokémon to enter" value={b.bring ?? b.team} min={b.team} max={6} onChange={(v) => set((d) => { d.bring = v })} /><span>Pokémon and pick from them each time</span></div>}
      <div className="row">{num(b.shape === 'maze' ? 'Floors' : b.shape === 'doors' ? 'Rooms' : b.shape === 'bracket' ? 'Rounds' : 'Battles', 'battles', b.shape === 'bracket' ? 2 : 1, b.shape === 'bracket' ? 4 : 100)}<span>{b.shape === 'maze' ? 'floors' : b.shape === 'doors' ? 'rooms' : b.shape === 'bracket' ? 'rounds' : 'battles'} with</span>{num('Pokémon', 'team', 1, 6)}<span>Pokémon each</span></div>
      <Check label="Everyone at the same level" checked={b.level > 0} onChange={(v) => set((d) => { d.level = v ? 50 : 0 })} />{b.level > 0 && <div className="row"><span>Level</span>{num('Level', 'level', 1, 100)}</div>}
      <h5>Opponents, in any order</h5>{b.trainers.map((t, i) => <div className="row" key={i}><Picker label={`Opponent ${i + 1}`} value={t} choices={() => trainerChoices(p)} onChange={(v) => set((d) => { d.trainers[i] = v })} /><IconButton icon="trash" label={`Remove opponent ${i + 1}`} onClick={() => set((d) => { d.trainers.splice(i, 1) })} /></div>)}
      <Button small icon="plus" onClick={() => set((d) => { d.trainers.push(first(p.trainers)) })}>Add an opponent</Button><p className="hint">The party earns no experience, and gets back what it had afterwards.</p>
      <Check label="Two at a time" checked={!!b.double} onChange={(v) => set((d) => { if (v) d.double = true; else delete d.double })} />
      <Check label="Opponents get harder as wins add up" hint="List them from weakest to strongest, and count wins below" checked={!!b.climb} onChange={(v) => set((d) => { if (v) d.climb = true; else delete d.climb })} />
      {(b.bosses ?? []).map((x, i) => <div className="row" key={`b${i}`}><Picker label={`Special opponent ${i + 1}`} value={x.trainer} choices={() => trainerChoices(p)} onChange={(v) => set((d) => { d.bosses![i].trainer = v })} /><span>waits at win number</span><NumberInput label="Win number" value={x.at} min={1} max={9999} onChange={(v) => set((d) => { d.bosses![i].at = v })} /><IconButton icon="trash" label={`Remove special opponent ${i + 1}`} onClick={() => set((d) => { d.bosses!.splice(i, 1); if (!d.bosses!.length) delete d.bosses })} /></div>)}
      <Button small icon="plus" onClick={() => set((d) => { (d.bosses ??= []).push({ trainer: first(p.trainers), at: 21 }) })}>Add a special opponent</Button>
      {!b.shape && <><Check label="Everyone borrows Pokémon" hint="Chosen from the opponents' teams, and swapped after each win" checked={!!b.borrow} onChange={(v) => set((d) => { if (v) d.borrow = true; else delete d.borrow })} />
      <Select label="Special rule" value={b.rule ?? ''} options={[{ id: '', name: 'Ordinary battles' }, { id: 'judged', name: 'Judged after three turns' }, { id: 'instinct', name: 'Pokémon choose their own moves' }]} onChange={(v) => set((d) => { if (v) d.rule = v; else delete d.rule })} /></>}
      <div className="row"><span>Count wins in</span><SwitchPicker variables value={b.wins ?? ''} onChange={(v) => set((d) => { d.wins = v })} /></div>
      <h5>If every battle is won</h5><List path={nest('then')} label="If every battle is won" /><h5>Otherwise</h5><List path={nest('else')} label="Otherwise" /></>; break
    case 'random': body = <><div className="row">{num('Chance', 'percent', 1, 99)}<span>times in 100</span></div><h5>Then</h5><List path={nest('then')} label="Then" /><h5>Otherwise</h5><List path={nest('else')} label="Otherwise" /></>; break
    case 'shared': body = <div className="row"><Picker label="Shared event" value={b.id} empty="Choose an event…" choices={Object.values(p.events ?? {}).map((e) => ({ id: e.id, name: e.name }))} onChange={(v) => set((d) => { d.id = v })} /><Button small look="quiet" onClick={() => go('story', b.id)}>Edit</Button></div>; break
    case 'badge': body = <div className="row">{p.badges?.length ? <><Picker label="Badge" value={b.id} choices={p.badges.map((x) => ({ id: x.id, name: x.name }))} onChange={(v) => set((d) => { d.id = v })} /><Select label="What to do" value={b.on ? 'on' : 'off'} options={[{ id: 'on', name: 'Give' }, { id: 'off', name: 'Take away' }]} onChange={(v) => set((d) => { d.on = v === 'on' })} />{b.on && <Check label="Say nothing" checked={!!b.quiet} onChange={(v) => set((d) => { d.quiet = v || undefined })} />}</> : <><span className="hint">There are no badges yet.</span><Button small onClick={() => go('story')}>Make badges</Button></>}</div>; break
    case 'teach': body = <>{pick('Move', 'move', () => moveChoices(p))}<p className="hint">The player picks who learns it.</p><Check label="Do something once it's learned" checked={!!b.then} onChange={(v) => set((d) => { if (v) { d.then = []; d.else = [] } else { delete d.then; delete d.else } })} />{b.then && <List path={nest('then')} label="Once it's learned" />}{b.else && <List path={nest('else')} label="If it isn't" />}</>; break
    case 'moves': body = <><Select label="What to do" value={b.how} options={[{ id: 'remember', name: 'Remember a move from an earlier level' }, { id: 'forget', name: 'Forget a move' }, { id: 'rename', name: 'Change a nickname' }]} onChange={(v) => set((d) => { d.how = v })} /><div className="row"><span>Costs</span><Picker label="Costs" value={b.cost ?? ''} none="Nothing" choices={() => itemChoices(p)} onChange={(v) => set((d) => { if (v) d.cost = v; else delete d.cost })} /></div><p className="hint">The player picks who. Nothing is paid if they change their mind.</p></>; break
    case 'coins': body = <>{num('Amount', 'amount', -99999, 99999)}<p className="hint">Use a minus to take coins. Check how many there are with “Only if…”.</p></>; break
    case 'arcade': body = <><Select label="Game" value={b.game} options={[{ id: 'slots', name: 'Slot machine' }, { id: 'roulette', name: 'Roulette' }]} onChange={(v) => set((d) => { d.game = v })} /><Select label="How kind it is" value={String(b.luck)} options={b.game === 'slots' ? [{ id: '1', name: 'Stingy' }, { id: '2', name: 'Fair' }, { id: '3', name: 'Generous' }] : [{ id: '1', name: 'Costs 5 coins a game' }, { id: '2', name: 'Costs 3 coins a game' }, { id: '3', name: 'Costs 1 coin a game' }]} onChange={(v) => set((d) => { d.luck = Number(v) })} /></>; break
    case 'contest': body = <><Select label="Kind" value={b.kind} options={[{ id: '', name: 'The player chooses' }, ...CONTESTS]} onChange={(v) => set((d) => { d.kind = v })} /><Select label="Rank" value={String(b.rank)} options={['Normal', 'Super', 'Hyper', 'Master'].map((name, i) => ({ id: String(i + 1), name }))} onChange={(v) => set((d) => { d.rank = Number(v) })} /><p className="hint">Winning gives a ribbon. Ranks above Normal need the ribbon before it.</p><h5>After winning</h5><List path={nest('then')} label="After winning" /><h5>Otherwise</h5><List path={nest('else')} label="Otherwise" /></>; break
    case 'crush': body = <><h5>Powder goes in</h5><SwitchPicker variables value={b.id} onChange={(v) => set((d) => { d.id = v })} /><p className="hint">The player picks berries, and they become powder. Dearer berries make more.</p></>; break
    case 'painting': body = <><Select label="Which" value={String(b.of)} options={[...CONTESTS.map((k) => ({ id: k.id as string, name: `The best ${k.name} winner` })), ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), name: n === 1 ? 'The latest winner' : `${n - 1} before the latest` }))]} onChange={(v) => set((d) => { d.of = /^\d$/.test(v) ? Number(v) : (v as (typeof CONTESTS)[number]['id']) })} /><p className="hint">Pokémon that win a contest are painted by themselves. Until one is, the frame is empty.</p></>; break
    case 'light': body = <>{num('How far the player sees (%)', 'percent', 0, 100)}<Check label="At once" checked={!!b.now} onChange={(v) => set((d) => { if (v) d.now = true; else delete d.now })} /><p className="hint">100 is broad daylight, 10 is just the player. It lasts until they leave the map.</p></>; break
    case 'blend': body = <p className="hint">The player picks a berry and a Pokémon, then stirs to the beat. Berries with contest flavours make it do better in contests.</p>; break
    case 'decorate': body = <p className="hint">The player puts down things from the bag that are furniture, or picks them up again. Everything stays where it was put.</p>; break
    case 'friends': body = <p className="hint">The player finds someone on the same network, then they trade or battle. It works in the finished game, not while testing.</p>; break
    case 'takePokemon': body = pick('Pokémon', 'species', () => speciesChoices(p)); break
    case 'trade': body = <><div className="row"><span>Wants</span>{pick('Pokémon wanted', 'want', () => speciesChoices(p))}</div><div className="row"><span>Gives</span>{pick('Pokémon given', 'species', () => speciesChoices(p))}<input type="text" aria-label="Its nickname" placeholder="Nickname" maxLength={12} value={b.nickname} onChange={(e) => set((d) => { d.nickname = e.target.value })} /></div><h5>After trading</h5><List path={nest('then')} label="After trading" /><h5>If they don't trade</h5><List path={nest('else')} label="If they don't trade" /></>; break
    case 'look': body = pick('Character', 'sprite', () => characterChoices(p)); break
    case 'emote': body = <div className="row">{who()}<Select label="Feeling" value={b.emote} options={EMOTES.map((e) => ({ id: e, name: { '!': '! Surprise', '?': '? Puzzled', '…': '… Thinking', '♥': '♥ Love', '♪': '♪ Happy', Zz: 'Zz Asleep' }[e] }))} onChange={(v) => set((d) => { d.emote = v })} /></div>; break
    case 'vanish': body = <div className="row"><Select label="Who" value={b.who} options={[{ id: 'self', name: 'This one' }, ...people]} onChange={(v) => set((d) => { d.who = v })} /><Select label="What happens" value={b.gone ? 'gone' : 'back'} options={[{ id: 'gone', name: 'Leaves' }, { id: 'back', name: 'Comes back' }]} onChange={(v) => set((d) => { d.gone = v === 'gone' })} /><Check label="Only until the player leaves" checked={!!b.brief} onChange={(v) => set((d) => { d.brief = v || undefined })} /></div>; break
    case 'place': body = <><div className="row">{who()}{facing}</div><div className="row"><span className="hint">At {b.x}, {b.y}</span><Button small onClick={() => setSpot(true)}>Choose the spot…</Button></div>
      {spot && <MapPoint plain stay title="Where to?" value={{ map: studio().mapId, x: b.x, y: b.y }} onClose={() => setSpot(false)} onPick={(to) => { set((d) => { d.x = to.x; d.y = to.y }); setSpot(false) }} />}</>; break
    case 'fade': body = <><Select label="To" value={b.to} options={[{ id: 'black', name: 'To black' }, { id: 'white', name: 'To white' }, { id: 'clear', name: 'Back to the game' }]} onChange={(v) => set((d) => { d.to = v })} />{secs}</>; break
    case 'shake': body = secs; break
    case 'weather': body = <><Select label="Weather" value={b.kind} options={[{ id: '', name: 'Clear' }, ...WEATHERS]} onChange={(v) => set((d) => { d.kind = v })} /><p className="hint">Until the player leaves the map.</p></>; break
    case 'camera': body = <><div className="row"><span>Right</span>{num('Tiles to the right', 'dx', -100, 100)}<span>Down</span>{num('Tiles down', 'dy', -100, 100)}</div>{secs}<p className="hint">Counted in tiles from the player; use a minus for left or up. 0 and 0 returns.</p></>; break
    case 'picture': body = <Picker label="Pokémon" value={b.species} none="Nothing (put it away)" choices={() => speciesChoices(p)} onChange={(v) => set((d) => { d.species = v })} />; break
    case 'giveItem': case 'takeItem': body = <><div className="row">{!(b.t === 'giveItem' && b.any) && pick('Item', 'item', () => itemChoices(p))}{num('How many', 'qty', 1, 99)}</div>
      {b.t === 'giveItem' && <Check label="One of several, by chance" checked={!!b.any} onChange={(v) => set((d) => { d.any = v ? [d.item].filter(Boolean) : undefined })} />}
      {b.t === 'giveItem' && b.any && <ItemSet value={b.any} onChange={(v) => set((d) => { d.any = v })} />}</>; break
    case 'befriend': body = <>{num('Amount', 'amount', -255, 255)}<p className="hint">How much the Pokémon in front likes the player, from 0 to 255. Use a minus to upset it.</p></>; break
    case 'pick': body = <>{words('Title', 'text', 'e.g. Show which Pokémon?')}<p className="hint">Until the event ends, checks about the first Pokémon and {'{lead}'} mean the one chosen.</p><h5>Once chosen</h5><List path={nest('then')} label="Once chosen" /><h5>If they choose none</h5><List path={nest('else')} label="If they choose none" /></>; break
    case 'offer': body = <>{words('What is said', 'text', 'e.g. I love shiny things. Do you have one?')}<h5>What they'd like</h5><ItemSet value={b.likes} onChange={(v) => set((d) => { d.likes = v })} /><Check label="The player only shows it" hint="Otherwise it's given away" checked={!!b.keep} onChange={(v) => set((d) => { d.keep = v || undefined })} /><h5>If it's one of those</h5><List path={nest('then')} label="If it's one of those" /><h5>If it's something else</h5><List path={nest('other')} label="If it's something else" /><h5>If they offer nothing</h5><List path={nest('else')} label="If they offer nothing" /></>; break
    case 'ribbon': body = <><TextField label="Ribbon" value={b.name} onChange={(v) => set((d) => { d.name = v })} /><p className="hint">For the Pokémon just chosen, or the one in front.</p></>; break
    case 'ride': body = <Select label="What to do" value={b.on ? 'on' : 'off'} options={[{ id: 'on', name: 'Get on' }, { id: 'off', name: 'Get off' }]} onChange={(v) => set((d) => { d.on = v === 'on' })} />; break
    case 'seen': body = pick('Pokémon', 'species', () => speciesChoices(p)); break
    case 'clock': body = <><Select label="What to do" value={b.go ? 'go' : 'stop'} options={[{ id: 'go', name: 'Start the clock' }, { id: 'stop', name: 'Stop it and write down the time' }]} onChange={(v) => set((d) => { d.go = v === 'go' })} />
      {!b.go && <><h5>Seconds go in</h5><SwitchPicker variables value={b.id} onChange={(v) => set((d) => { d.id = v })} /><h5>Bumps on a bike go in (optional)</h5><SwitchPicker variables value={b.bumps ?? ''} onChange={(v) => set((d) => { d.bumps = v || undefined })} /></>}</>; break
    case 'lottery': body = <><h5>How many digits match goes in</h5><SwitchPicker variables value={b.id} onChange={(v) => set((d) => { d.id = v })} /><p className="hint">Every Pokémon has a five-digit number. This draws one and counts how many of the last digits match the best of the player's, from 0 to 5. Check the number afterwards to give a prize.</p>
      <Picker label="The number drawn goes in" value={b.ticket} none="Don't keep the number drawn" choices={() => Object.entries(p.texts ?? {}).map(([id, name]) => ({ id, name: name || id }))} onChange={(v) => set((d) => { d.ticket = v })} /></>; break
    case 'givePokemon': case 'wildBattle': body = <><div className="row">{pick('Pokémon', 'species', () => speciesChoices(p))}<span>Lv</span>{num('Level', 'level', 1, 100)}</div>
      {b.t === 'givePokemon' && <div className="row"><input type="text" aria-label="Its nickname" placeholder="Nickname (optional)" maxLength={12} value={b.nickname ?? ''} onChange={(e) => set((d) => { d.nickname = e.target.value })} /><Picker label="Holding" value={b.item ?? ''} none="Holding nothing" choices={() => itemChoices(p)} onChange={(v) => set((d) => { d.item = v })} /></div>}
      {b.t === 'givePokemon' && <Check label="As an egg" checked={!!b.egg} onChange={(v) => set((d) => { d.egg = v || undefined })} />}<Check label="Shiny" checked={!!b.shiny} onChange={(v) => set((d) => { d.shiny = v })} />{b.t === 'wildBattle' && <Picker label="Together with" value={b.second ?? ''} none="On its own" choices={() => speciesChoices(p)} onChange={(v) => set((d) => { d.second = v || undefined })} />}{b.t === 'wildBattle' && !b.demo && loseBox(!!b.canLose, set)}
      {b.t === 'wildBattle' && <Check label="Someone shows how to catch it" hint="The player only watches" checked={!!b.demo} onChange={(v) => set((d) => { d.demo = v ? { name: 'The old man', species: first(p.species), level: d.level + 2 } : undefined })} />}
      {b.t === 'wildBattle' && b.demo && <div className="row"><input type="text" aria-label="Who shows it" maxLength={16} value={b.demo.name} onChange={(e) => set((d) => { d.demo!.name = e.target.value })} /><Picker label="With" value={b.demo.species} choices={() => speciesChoices(p)} onChange={(v) => set((d) => { d.demo!.species = v })} /><NumberInput label="Level" value={b.demo.level} min={1} max={100} onChange={(v) => set((d) => { d.demo!.level = v })} /></div>}</>; break
    case 'money': body = <>{num('Amount', 'amount', -999999, 999999)}<p className="hint">Use a minus to take money.</p></>; break
    case 'trainerBattle': body = <>{pick('Trainer', 'trainer', () => trainerChoices(p))}
      <Picker label="Second opponent" value={b.second ?? ''} none="No second opponent" choices={() => trainerChoices(p)} onChange={(v) => set((d) => { d.second = v || undefined })} />
      <Picker label="Partner" value={b.partner ?? ''} none="No partner at your side" choices={() => trainerChoices(p)} onChange={(v) => set((d) => { d.partner = v || undefined })} />
      {(b.second || b.partner) && <p className="hint">A double battle. A partner picks their own moves.</p>}{loseBox(!!b.canLose, set)}</>; break
    case 'shop': body = <><ItemSet value={b.items} onChange={(v) => set((d) => { d.items = v })} />
      <Check label="Takes points instead of money" checked={!!b.points} onChange={(v) => set((d) => { if (v) d.points = { id: '', cost: {} }; else delete d.points })} />
      {b.points && <><div className="row"><span>Points are kept in</span><SwitchPicker variables value={b.points.id} onChange={(v) => set((d) => { d.points!.id = v })} /></div>
        {b.items.filter((i) => p.items[i]).map((i) => <div className="row" key={i}><NumberInput label={`Points for ${p.items[i].name}`} value={b.points!.cost[i] ?? p.items[i].price} min={1} max={9999} onChange={(v) => set((d) => { d.points!.cost[i] = v })} /><span>points for {p.items[i].name}</span></div>)}</>}</>; break
    case 'heal': body = <Check label="The player wakes up here after losing" checked={!b.stay} onChange={(v) => set((d) => { d.stay = v ? undefined : true })} />; break
    case 'rest': case 'warp': body = <><div className="row"><span>{p.maps[b.map]?.name ?? 'Nowhere'}, {b.x}, {b.y}</span><Button small onClick={() => setSpot(true)}>Choose the spot…</Button>{facing}</div>
      {spot && <MapPoint plain title={b.t === 'rest' ? 'Where does the player wake up?' : 'Where does the player go?'} value={b} onClose={() => setSpot(false)} onPick={(to) => { set((d) => { Object.assign(d, to) }); setSpot(false) }} />}</>; break
    case 'face': body = <div className="row">{who()}<Select label="Direction" value={b.dir} options={[{ id: 'player', name: 'Towards the player' }, ...DIR_NAMES]} onChange={(v) => set((d) => { d.dir = v })} /></div>; break
    case 'move': body = <Moves b={b} set={set} who={who()} />; break
    case 'settle': body = <p className="hint">Use it after “Don't wait” to let several people walk at the same time.</p>; break
    case 'beat': body = <div className="row">{pick('Trainer', 'trainer', () => trainerChoices(p))}<Select label="What to do" value={b.on ? 'on' : 'off'} options={[{ id: 'on', name: 'Is beaten' }, { id: 'off', name: 'Can be fought again' }]} onChange={(v) => set((d) => { d.on = v === 'on' })} /></div>; break
    case 'cry': body = pick('Pokémon', 'species', () => speciesChoices(p)); break
    case 'swap': body = <SwapStep b={b} set={set} />; break
    case 'shift': body = <ShiftStep b={b} set={set} />; break
    case 'form': body = <FormPick label="Look" value={b.id} onChange={(v) => set((d) => { d.id = v })} />; break
    case 'tile': body = <TileStep b={b} set={set} />; break
    case 'wait': body = secs; break
    case 'sound': body = pick('Sound', 'id', () => soundChoices(p)); break
    case 'music': body = <Picker label="Music" value={b.id} none="No music" choices={() => [{ id: MAP_MUSIC, name: "This place's own music" }, ...musicChoices(p)]} onChange={(v) => set((d) => { d.id = v })} />; break
  }
  return <div className={`block g-${kind.group.toLowerCase()}`} draggable={grab}
    onDragStart={(e) => { e.stopPropagation(); moving = { path, index }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', kind.name) }} onDragEnd={() => { moving = null; setGrab(false) }}>
    <header><span className="grip" onPointerDown={() => setGrab(true)} onPointerUp={() => setGrab(false)} title="Drag to reorder"><Icon name="grip" size={15} /></span><strong>{kind.name}</strong>
      <IconButton icon="up" label={`Move ${kind.name} up`} disabled={index === 0} onClick={() => shift(-1)} /><IconButton icon="down" label={`Move ${kind.name} down`} disabled={index === count - 1} onClick={() => shift(1)} />
      <IconButton icon="copy" label={`Duplicate ${kind.name}`} onClick={duplicate} /><IconButton icon="trash" label={`Delete ${kind.name}`} onClick={remove} /></header>
    {body && <div className="blockbody">{body}</div>}
  </div>
}

const PACES = [{ id: '', name: 'Walk' }, { id: 'fast', name: 'Run' }, { id: 'slow', name: 'Slowly' }, { id: 'look', name: 'Turn' }, { id: 'jump', name: 'Jump' }]
const OTHER: { id: MoveStep; name: string }[] = [{ id: 'wait', name: 'Pause' }, { id: 'hop', name: 'Hop' }, { id: 'hide', name: 'Hide' }, { id: 'show', name: 'Show' }]
function Moves({ b, set, who }: { b: Extract<Block, { t: 'move' }>; set: (fn: (b: any) => void) => void; who: ReactNode }) {
  const [pace, setPace] = useState('')
  const nameOf = (s: MoveStep) => { const [a, d] = s.split(' '); return OTHER.find((o) => o.id === s)?.name ?? (d ? `${PACES.find((x) => x.id === a)!.name} ${d}` : `Walk ${a}`) }
  return <><div className="row">{who}</div><div className="steps" aria-label={`Steps: ${b.steps.map(nameOf).join(', ') || 'none'}`}>
    {b.steps.map((s, i) => { const [a, d] = s.split(' '), dir = (d ?? a) as Dir; return <button key={i} type="button" className="chip" aria-label={`Remove step ${i + 1}, ${nameOf(s)}`} title={`${nameOf(s)} (click to remove)`} onClick={() => set((x) => { x.steps.splice(i, 1) })}>{DIRS.includes(dir) ? <>{d && <small>{PACES.find((x) => x.id === a)!.name}</small>}<Icon name={dir} size={14} /></> : nameOf(s)}</button> })}{!b.steps.length && <span className="hint">Press the arrows to add steps.</span>}</div>
    <div className="row wrap"><Select label="How" value={pace} options={PACES} onChange={setPace} />{DIRS.map((d) => <IconButton key={d} icon={d} label={`Add: ${PACES.find((x) => x.id === pace)!.name.toLowerCase()} ${d}`} onClick={() => set((x) => { x.steps.push(pace ? `${pace} ${d}` : d) })} />)}{OTHER.map((o) => <Button key={o.id} small look="quiet" onClick={() => set((x) => { x.steps.push(o.id) })}>{o.name}</Button>)}</div>
    <Check label="Don't wait for this" hint="The next step starts at once" checked={!!b.meanwhile} onChange={(v) => set((d) => { d.meanwhile = v || undefined })} />
    <Check label="Go through walls and people" checked={!!b.through} onChange={(v) => set((d) => { d.through = v || undefined })} /></>
}
/** The looks of the place being edited, or every place's where that isn't clear. */
function FormPick({ label, value, onChange }: { label: string; value: string; onChange: (id: string) => void }) {
  const p = useProject(), here = p.maps[studio().mapId]?.forms ?? [], all = here.some((f) => f.id === value) || !value ? here : Object.values(p.maps).flatMap((m) => m.forms ?? [])
  return <><Select label={label} value={value} options={[{ id: '', name: 'Its usual look' }, ...all.map((f) => ({ id: f.id, name: f.name }))]} onChange={onChange} />{!here.length && <p className="hint">Give this map other looks first, in its settings.</p>}</>
}
/** Doors and barriers a switch opens and shuts. */
function SwapStep({ b, set }: { b: Extract<Block, { t: 'swap' }>; set: (fn: (b: any) => void) => void }) {
  const p = useProject(), [ask, setAsk] = useState<{ what: 'where' | 'like'; i: number } | null>(null), id = studio().mapId, m = p.maps[id], at = ask && b.cells[ask.i]
  const cellsAt = (x: number, y: number) => { const i = y * m.w + x; return [m.layers.ground[i], m.layers.detail[i], m.layers.over[i], m.solid[i]] }
  return <><p className="hint">Each tile changes between how it looks now and a second look, so one switch can shut some barriers and open others.</p>
    {b.cells.length > 0 && <ul className="steplist" aria-label="Tiles that change">{b.cells.map((q, i) => <li key={i} className="row"><span>{q.x}, {q.y}</span><Button small onClick={() => setAsk({ what: 'like', i })}>{q.a.join() === q.b.join() ? 'Choose the second look…' : 'Change the second look…'}</Button><IconButton icon="x" label={`Remove tile ${q.x}, ${q.y}`} onClick={() => set((d) => { d.cells.splice(i, 1) })} /></li>)}</ul>}
    <Button small icon="plus" onClick={() => setAsk({ what: 'where', i: -1 })}>Add a tile…</Button>
    <Select label="Change them" value={b.to ?? ''} options={[{ id: '', name: 'each to its other look' }, { id: 'a', name: 'all to the first look' }, { id: 'b', name: 'all to the second look' }]} onChange={(v) => set((d) => { d.to = v || undefined })} />
    <Check label="Stays like that" hint="Otherwise it goes back when the player leaves" checked={!!b.keep} onChange={(v) => set((d) => { d.keep = v || undefined })} />
    {ask && <MapPoint plain stay title={ask.what === 'where' ? 'Which tile changes?' : 'Click a tile that has the second look'} value={{ map: id, x: at?.x ?? 0, y: at?.y ?? 0 }} onClose={() => setAsk(null)} onPick={(to) => { const c = cellsAt(to.x, to.y); set((d) => { if (ask.what === 'like') d.cells[ask.i].b = c; else if (!d.cells.some((q: any) => q.x === to.x && q.y === to.y)) d.cells.push({ x: to.x, y: to.y, a: c, b: c }) }); setAsk(null) }} />}</>
}
/** A floor that carries people and things along, a tile at a time. */
function ShiftStep({ b, set }: { b: Extract<Block, { t: 'shift' }>; set: (fn: (b: any) => void) => void }) {
  const [ask, setAsk] = useState(false), id = studio().mapId, last = b.tiles[b.tiles.length - 1]
  return <><p className="hint">Everyone standing on these tiles slides one tile the way it points. The player stays put.</p>
    {b.tiles.length > 0 && <ul className="steplist" aria-label="Moving tiles">{b.tiles.map((q, i) => <li key={i} className="row"><span>{q.x}, {q.y}</span><Select label={`Way tile ${q.x}, ${q.y} moves`} value={q.dir} options={DIR_NAMES} onChange={(v) => set((d) => { d.tiles[i].dir = v })} /><IconButton icon="x" label={`Remove tile ${q.x}, ${q.y}`} onClick={() => set((d) => { d.tiles.splice(i, 1) })} /></li>)}</ul>}
    <Button small icon="plus" onClick={() => setAsk(true)}>Add a tile…</Button>
    <Check label="Turn people with the arrows" checked={!!b.turn} onChange={(v) => set((d) => { d.turn = v || undefined })} />
    {ask && <MapPoint plain stay title="Which tile moves?" value={{ map: id, x: last?.x ?? 0, y: last?.y ?? 0 }} onClose={() => setAsk(false)} onPick={(to) => { set((d) => { if (!d.tiles.some((q: any) => q.x === to.x && q.y === to.y)) d.tiles.push({ x: to.x, y: to.y, dir: last?.dir ?? 'right' }) }); setAsk(false) }} />}</>
}
/** Tiles are picked by pointing at one that already looks right. */
function TileStep({ b, set }: { b: Extract<Block, { t: 'tile' }>; set: (fn: (b: any) => void) => void }) {
  const p = useProject(), [ask, setAsk] = useState<'where' | 'like' | null>(null), id = studio().mapId, m = p.maps[id]
  return <><div className="row"><span className="hint">At {b.x}, {b.y}</span><Button small onClick={() => setAsk('where')}>Choose the tile…</Button></div>
    <div className="row"><span className="hint">{b.cells[0] ? 'New look chosen' : 'No new look yet'}</span><Button small onClick={() => setAsk('like')}>Make it look like…</Button></div>
    <Select label="People can" value={String(b.cells[3])} options={[{ id: '0', name: 'do what the new tile allows' }, { id: '1', name: 'not go there' }, { id: '2', name: 'walk there' }]} onChange={(v) => set((d) => { d.cells[3] = Number(v) })} />
    <Check label="Stays like that" hint="Otherwise it goes back when the player leaves" checked={!!b.keep} onChange={(v) => set((d) => { d.keep = v || undefined })} />
    {ask && <MapPoint plain stay title={ask === 'where' ? 'Which tile changes?' : 'Click a tile that looks the way it should'} value={{ map: id, x: b.x, y: b.y }} onClose={() => setAsk(null)} onPick={(to) => { const i = to.y * m.w + to.x; set((d) => { if (ask === 'where') { d.x = to.x; d.y = to.y } else d.cells = [m.layers.ground[i], m.layers.detail[i], m.layers.over[i], m.solid[i] < 3 ? m.solid[i] : 0] }); setAsk(null) }} />}</>
}

export function ItemSet({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const p = useProject()
  return <div className="chips">
    {value.map((id) => <span key={id} className="chip">{p.items[id]?.name ?? id}<button type="button" aria-label={`Remove ${p.items[id]?.name ?? id}`} onClick={() => onChange(value.filter((v) => v !== id))}><Icon name="x" size={12} /></button></span>)}
    <Picker label="Add an item for sale" value="" empty="Add an item…" choices={() => itemChoices(p).filter((c) => !value.includes(c.id))} onChange={(v) => onChange([...value, v])} />
  </div>
}

const loseBox = (on: boolean, set: (fn: (b: any) => void) => void) => <Check label="The story goes on after losing" hint="Use “Only if…” with “Last battle” to tell what happened" checked={on} onChange={(v) => set((d) => { d.canLose = v })} />

/** Text with a button that drops in names and numbers from the game. */
function WordBox({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (v: string) => void }) {
  const p = useProject()
  const ref = useRef<HTMLTextAreaElement>(null)
  const insert = (token: string) => { const i = ref.current?.selectionStart ?? value.length; onChange(value.slice(0, i) + token + value.slice(i)); ref.current?.focus() }
  return <><textarea ref={ref} aria-label={label} rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    <div className="insert"><Picker label="Insert a name or number" value="" empty="Insert…" choices={() => [
      { id: '{player}', name: "The player's name" }, { id: '{lead}', name: 'The first Pokémon in the party' }, { id: '{caught}', name: 'Kinds of Pokémon caught' }, { id: '{seen}', name: 'Kinds of Pokémon seen' }, { id: '{time}', name: 'The time in the game' }, { id: '{money}', name: "The player's money" },
      ...Object.entries(p.texts ?? {}).map(([id, name]) => ({ id: `{text:${id}}`, name, note: 'Word' })), ...Object.entries(p.variables).map(([id, name]) => ({ id: `{var:${id}}`, name, note: 'Number' })),
    ]} onChange={insert} /></div></>
}

const NOTED = { switches: { noun: 'switch', title: 'Switch', eg: 'e.g. Met the professor' }, variables: { noun: 'number', title: 'Number', eg: 'e.g. Shells found' }, texts: { noun: 'word', title: 'Word', eg: "e.g. Rival's name" } }
/** Picks a story switch or number by name, or creates one on the spot. */
export function SwitchPicker({ value, onChange, variables, kind }: { value: string; onChange: (id: string) => void; variables?: boolean; kind?: keyof typeof NOTED }) {
  const p = useProject()
  const key = kind ?? (variables ? 'variables' : 'switches'), { noun, title, eg } = NOTED[key], table = p[key] ?? {}
  const [naming, setNaming] = useState<string | null>(null)
  const add = () => {
    const name = naming!.trim()
    if (!name) return setNaming(null)
    const id = freshId(table, name)
    edit(`New ${noun}`, (d) => { (d[key] ??= {})[id] = name })
    onChange(id)
    setNaming(null)
  }
  if (naming !== null) return <span className="row"><input autoFocus type="text" aria-label={`Name of the new ${noun}`} placeholder={eg} value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }} /><Button small look="primary" onClick={add}>Add</Button></span>
  return <Picker label={title} value={value} empty={`Choose a ${noun}…`} choices={[...Object.entries(table).map(([id, name]) => ({ id, name })), { id: '+new', name: `New ${noun}…` }]} onChange={(v) => (v === '+new' ? setNaming('') : onChange(v))} />
}

const AMOUNTS: readonly ConditionKind[] = COUNTED
const CHECKS: { id: ConditionKind; name: string }[] = [
  { id: 'switch', name: 'Story switch' }, { id: 'var', name: 'Number' }, { id: 'item', name: 'Item in the bag' }, { id: 'badge', name: 'A badge' }, { id: 'badges', name: 'How many badges' }, { id: 'tally', name: 'How often something happened' }, { id: 'painting', name: 'A contest winner was painted' },
  { id: 'party', name: 'Has any Pokémon' }, { id: 'species', name: 'Pokémon in the party' }, { id: 'first', name: 'First Pokémon in the party' }, { id: 'last', name: 'Last Pokémon in the party' }, { id: 'owned', name: 'Kinds of Pokémon caught' }, { id: 'beaten', name: 'Trainer beaten' }, { id: 'result', name: 'Last battle' },
  { id: 'type', name: 'A type in the party' }, { id: 'able', name: 'How many can battle' }, { id: 'friendship', name: "First Pokémon's friendship (0–255)" }, { id: 'trained', name: "First Pokémon's training (0–510)" }, { id: 'flair', name: "First Pokémon's contest polish (0–255)" }, { id: 'size', name: "First Pokémon's size in millimetres" }, { id: 'talent', name: "First Pokémon's natural gifts (0–186)" }, { id: 'nature', name: "First Pokémon's nature" }, { id: 'named', name: 'First Pokémon has a nickname' }, { id: 'ribbon', name: 'First Pokémon has a ribbon' }, { id: 'text', name: 'A word' }, { id: 'x', name: 'Where the player stands, across' }, { id: 'y', name: 'Where the player stands, down' }, { id: 'hour', name: 'Hour of the day (0–23)' }, { id: 'riding', name: 'Riding a bike' },
  { id: 'money', name: 'Money' }, { id: 'coins', name: 'Coins' }, { id: 'knows', name: 'Someone knows a move' }, { id: 'time', name: 'Time of day' }, { id: 'look', name: "The player's look" }, { id: 'facing', name: 'Which way the player looks' }, { id: 'team', name: 'How many Pokémon in the party' }, { id: 'form', name: 'How this place looks' },
]
export function ConditionEditor({ value: c, onChange, inner }: { value: Condition; onChange: (c: Condition) => void; inner?: boolean }) {
  const p = useProject()
  const yes = c.value !== false
  const bool = (a: string, b: string) => <Select label="Test" value={yes ? 'y' : 'n'} options={[{ id: 'y', name: a }, { id: 'n', name: b }]} onChange={(v) => onChange({ ...c, value: v === 'y' })} />
  const pick = (label: string, choices: () => { id: string; name: string }[]) => <Picker label={label} value={c.id} choices={choices} onChange={(id) => onChange({ ...c, id })} />
  const start = (k: ConditionKind): Condition => ({ kind: k, id: k === 'time' ? 'night' : k === 'result' ? 'win' : k === 'facing' ? 'up' : k === 'look' ? p.start.sprite : k === 'nature' ? 'brave' : k === 'tally' ? 'fame' : k === 'flair' || k === 'painting' ? CONTESTS[0].id : k === 'type' ? typesOf(p)[0]?.id ?? '' : '', ...(AMOUNTS.includes(k) ? { op: '>=', value: 1 } : { value: true }), ...(c.and ? { and: c.and } : {}) })
  return <div className="cond">
    <Select label="What to check" value={c.kind} options={CHECKS} onChange={(k) => onChange(start(k as ConditionKind))} />
    {c.kind === 'switch' && <><SwitchPicker value={c.id} onChange={(id) => onChange({ ...c, id })} />{bool('is on', 'is off')}</>}
    {c.kind === 'var' && <SwitchPicker variables value={c.id} onChange={(id) => onChange({ ...c, id })} />}
    {AMOUNTS.includes(c.kind) && <><Select label="Compare" value={c.op ?? '>='} options={[{ id: '>=', name: 'is at least' }, { id: '<=', name: 'is at most' }, { id: '=', name: 'is exactly' }]} onChange={(op) => onChange({ ...c, op })} />{c.kind === 'var' && <Select label="Compared with" value={c.than === undefined ? 'fixed' : 'other'} options={[{ id: 'fixed', name: 'this amount' }, { id: 'other', name: 'another number' }]} onChange={(v) => onChange({ ...c, than: v === 'other' ? '' : undefined })} />}{c.than !== undefined ? <SwitchPicker variables value={c.than} onChange={(than) => onChange({ ...c, than })} /> : <NumberInput label="Value" value={Number(c.value ?? 0)} min={-99999} max={999999} onChange={(v) => onChange({ ...c, value: v })} />}</>}
    {c.kind === 'item' && <>{pick('Item', () => itemChoices(p))}{bool('is there', 'is not there')}</>}
    {c.kind === 'knows' && <>{pick('Move', () => moveChoices(p))}{bool('yes', 'no')}</>}
    {c.kind === 'badge' && <>{pick('Badge', () => (p.badges ?? []).map((b) => ({ id: b.id, name: b.name })))}{bool('is earned', 'is not earned')}</>}
    {c.kind === 'species' && <>{pick('Pokémon', () => speciesChoices(p))}{bool('is there', 'is not there')}</>}
    {(c.kind === 'first' || c.kind === 'last') && <>{pick('Pokémon', () => speciesChoices(p))}{bool('is this', "isn't this")}</>}
    {c.kind === 'beaten' && <>{pick('Trainer', () => trainerChoices(p))}{bool('is beaten', 'is not beaten')}</>}
    {c.kind === 'time' && <><Select label="Time" value={c.id} options={[{ id: 'morning', name: 'Morning' }, { id: 'day', name: 'Day' }, { id: 'evening', name: 'Evening' }, { id: 'night', name: 'Night' }]} onChange={(id) => onChange({ ...c, id })} />{bool('it is', "it isn't")}</>}
    {c.kind === 'result' && <><Select label="Result" value={c.id} options={[{ id: 'win', name: 'was won' }, { id: 'lose', name: 'was lost' }, { id: 'caught', name: 'ended in a catch' }, { id: 'run', name: 'ended by running away' }, { id: 'quick', name: 'took one turn' }, { id: 'ball', name: 'had a ball thrown' }, { id: 'item', name: 'had an item used' }, { id: 'fallen', name: 'cost the player a Pokémon' }]} onChange={(id) => onChange({ ...c, id })} />{bool('yes', 'no')}</>}
    {c.kind === 'look' && <>{pick('Character', () => characterChoices(p))}{bool('is this', "isn't this")}</>}
    {c.kind === 'facing' && <><Select label="Direction" value={c.id} options={DIR_NAMES} onChange={(id) => onChange({ ...c, id })} />{bool('yes', 'no')}</>}
    {c.kind === 'form' && <><FormPick label="Look" value={c.id} onChange={(id) => onChange({ ...c, id })} />{bool('it does', "it doesn't")}</>}
    {c.kind === 'type' && <><Select label="Type" value={c.id} options={typesOf(p)} onChange={(id) => onChange({ ...c, id })} />{bool('is there', 'is not there')}</>}
    {c.kind === 'tally' && <Select label="What" value={c.id} options={[...TALLIES]} onChange={(id) => onChange({ ...c, id })} />}
    {c.kind === 'painting' && <><Select label="Kind" value={c.id} options={CONTESTS.map((k) => ({ id: k.id, name: k.name }))} onChange={(id) => onChange({ ...c, id })} />{bool('yes', 'no')}</>}
    {c.kind === 'flair' && <Select label="Kind" value={c.id} options={CONTESTS.map((k) => ({ id: k.id, name: k.name }))} onChange={(id) => onChange({ ...c, id })} />}
    {c.kind === 'nature' && <><Select label="Nature" value={c.id} options={Object.keys(NATURES).sort().map((n) => ({ id: n, name: n[0].toUpperCase() + n.slice(1) }))} onChange={(id) => onChange({ ...c, id })} />{bool('yes', 'no')}</>}
    {c.kind === 'ribbon' && <><input type="text" aria-label="Ribbon" placeholder="Name of the ribbon" value={c.id} onChange={(e) => onChange({ ...c, id: e.target.value })} />{bool('yes', 'no')}</>}
    {c.kind === 'text' && <><SwitchPicker kind="texts" value={c.id} onChange={(id) => onChange({ ...c, id })} />{bool('is', 'is not')}<input type="text" aria-label="What the word has to be" placeholder="e.g. open sesame" value={c.word ?? ''} onChange={(e) => onChange({ ...c, word: e.target.value })} /></>}
    {(c.kind === 'party' || c.kind === 'riding' || c.kind === 'named') && bool('yes', 'no')}
    {!inner && (c.and ?? []).map((x, i) => <div key={i} className="andalso"><span>and</span><ConditionEditor inner value={x} onChange={(v) => onChange({ ...c, and: c.and!.map((y, k) => (k === i ? v : y)) })} /><IconButton icon="x" label="Remove this check" onClick={() => { const and = c.and!.filter((_, k) => k !== i); onChange({ ...c, and: and.length ? and : undefined }) }} /></div>)}
    {!inner && <Button small look="quiet" icon="plus" onClick={() => onChange({ ...c, and: [...(c.and ?? []), { kind: 'switch', id: '', value: true }] })}>And…</Button>}
  </div>
}
export function ShowIf({ value, onChange, label = 'Only appears sometimes' }: { value: Condition | null | undefined; onChange: (c: Condition | null) => void; label?: string }) {
  return <><Check label={label} hint="For example, after a story switch is on" checked={!!value} onChange={(v) => onChange(v ? { kind: 'switch', id: '', value: true } : null)} />{value && <ConditionEditor value={value} onChange={onChange} />}</>
}
