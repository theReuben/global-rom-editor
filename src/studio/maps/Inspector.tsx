import { ArtSlot } from '../Look'
import { useState } from 'react'
import { buildInterior, connect, INTERIORS, newObjectId, paintLook, removeMap, resizeMap } from '../../engine/build'
import { freshId, joins, WEATHERS, type Block, type CharacterObject, type DoorObject, type Edge, type Encounter, type GameMap, type Join, type MapObject, type Project } from '../../engine/project'
import { landingOf } from '../../engine/region'
import { edit, editMap, go, openMap, useProject } from '../store'
import { Button, Check, Dialog, Field, Icon, IconButton, NumberField, NumberInput, Picker, SelectField, TextField, toast } from '../ui'
import { characterChoices, itemChoices, mapChoices, musicChoices, speciesChoices, trainerChoices } from '../lists'
import { newTrainer } from '../database/defaults'
import { deleteObject, duplicateObject, updateObject } from './actions'
import { ConditionEditor, DIR_NAMES, ScriptEditor, ShowIf, SwitchPicker } from './Blocks'
import { MapPoint } from './MapPoint'

const KIND_NAMES = { character: 'Character', door: 'Door', sign: 'Sign or thing to examine', item: 'Item to pick up', trigger: 'Step trigger', gate: 'Turning gate' }

export function Inspector({ map, object }: { map: GameMap; object: MapObject }) {
  const p = useProject()
  const o = object
  const up = <T extends MapObject>(label: string, fn: (o: T) => void, key = '') => updateObject<T>(map.id, o.id, label, fn, key && `${o.id}:${key}`)
  const people = map.objects.filter((q) => q.kind === 'character' && q.id !== o.id).map((q) => ({ id: q.id, name: q.name }))
  const script = (title: string, value: Block[]) => <section><h3>{title}</h3><ScriptEditor script={value} people={people} onChange={(b) => up<CharacterObject>('Edit event', (d) => { d.script = b }, 'script')} /></section>
  return <div className="inspector" key={`${map.id}:${o.id}`}>
    <header className="panelhead"><h2>{KIND_NAMES[o.kind]}</h2><IconButton icon="copy" label="Duplicate (Ctrl+D)" onClick={() => duplicateObject(map.id, o.id)} /><IconButton icon="trash" label="Delete (Del)" onClick={() => deleteObject(map.id, o.id)} /></header>
    <TextField label="Name" required value={o.name} onChange={(v) => up('Rename', (d) => { d.name = v }, 'name')} />
    {o.kind === 'character' && <>
      <Field label="Looks like">{(id) => <Picker id={id} label="Looks like" value={o.sprite} choices={() => characterChoices(p)} onChange={(v) => up<CharacterObject>('Change sprite', (d) => { d.sprite = v })} />}</Field>
      <Looks o={o} set={(fn) => up<CharacterObject>('Change looks', fn, 'looks')} />
      <div className="cols"><SelectField label="Facing" value={o.dir} options={DIR_NAMES} onChange={(v) => up<CharacterObject>('Turn', (d) => { d.dir = v })} />
        <SelectField label="Movement" value={o.movement} options={[{ id: 'still', name: 'Stands still' }, { id: 'look', name: 'Looks around' }, { id: 'wander', name: 'Wanders' }]} onChange={(v) => up<CharacterObject>('Change movement', (d) => { d.movement = v })} /></div>
      <SelectField label="What it is" value={o.patch ? 'patch' : (o.obstacle ?? '')} options={[{ id: '', name: 'A person or thing' }, { id: 'patch', name: 'Soft soil for berries' }, { id: 'cut', name: 'In the way until cut down (Cut)' }, { id: 'rocksmash', name: 'In the way until broken (Rock Smash)' }, { id: 'strength', name: 'In the way until pushed aside (Strength)' }]} onChange={(v) => up<CharacterObject>('Change obstacle', (d) => { if (v === 'patch') { d.patch = { item: '' }; d.obstacle = d.trainer = null; d.movement = 'still'; return } delete d.patch; d.obstacle = (v || null) as CharacterObject['obstacle']; if (v) { d.trainer = null; d.movement = 'still' } })} />
      {o.obstacle && <p className="hint">Players need a Pokémon that knows the move, or an item that does the same. It's back in place the next time they come by, unless a switch hides it.</p>}
      {o.patch && <><Field label="Already growing">{(id) => <Picker id={id} label="Already growing" value={o.patch!.item} none="Nothing yet" choices={() => itemChoices(p).filter((c) => p.items[c.id].grows)} onChange={(v) => up<CharacterObject>('Change berry', (d) => { d.patch = { item: v } })} />}</Field><p className="hint">Players can plant, water and pick berries here. Make an item plantable under Items.</p></>}
      {!o.obstacle && !o.patch && <section><h3>Battle</h3>
        <Check label="Is a trainer" hint="Battles when they see the player" checked={!!o.trainer} onChange={(v) => edit(v ? 'Make a trainer' : 'Stop being a trainer', (d) => {
          const c = d.maps[map.id].objects.find((q) => q.id === o.id) as CharacterObject
          if (!v) { c.trainer = null; return }
          // A fresh trainer, so editing it can't change somebody else's team.
          const t = newTrainer(d, o.name, o.sprite)
          d.trainers[t.id] = t
          c.trainer = { id: t.id, sight: 3 }
        })} />
        {o.trainer && <><div className="cols"><Field label="Trainer">{(id) => <Picker id={id} label="Trainer" value={o.trainer!.id} choices={() => trainerChoices(p)} onChange={(v) => up<CharacterObject>('Change trainer', (d) => { d.trainer!.id = v })} />}</Field>
          <NumberField label="Sees this far" value={o.trainer.sight} min={0} max={10} onChange={(v) => up<CharacterObject>('Change sight', (d) => { d.trainer!.sight = v }, 'sight')} /></div>
          <Button small icon="users" onClick={() => go('trainers', o.trainer!.id)}>Edit team and speech</Button></>}
      </section>}
      {!o.patch && script(o.obstacle === 'strength' ? 'When pushed onto a door or hole (needs something here to go in)' : o.obstacle ? 'Once cleared' : o.trainer ? 'After winning the battle' : 'When talked to', o.script)}
    </>}
    {o.kind === 'sign' && script('When examined', o.script)}
    {o.kind === 'trigger' && <>
      <SelectField label="Happens" value={o.when ?? 'step'} options={[{ id: 'step', name: 'When stepped on' }, { id: 'arrive', name: 'On coming to this map' }, { id: 'before', name: 'Just before this map is seen' }, { id: 'push', name: 'When a boulder is pushed onto it' }]} onChange={(v) => up('Change trigger', (d: any) => { d.when = v })} />
      {/^(step|push)$/.test(o.when ?? 'step') && <div className="cols"><NumberField label="Width" value={o.w} min={1} max={map.w} onChange={(v) => up('Resize', (d: any) => { d.w = v }, 'size')} /><NumberField label="Height" value={o.h} min={1} max={map.h} onChange={(v) => up('Resize', (d: any) => { d.h = v }, 'size')} /></div>}
      <Check label="Happens only once" checked={o.once} onChange={(v) => up('Change trigger', (d: any) => { d.once = v })} />
      {script(o.when && o.when !== 'step' ? 'What happens' : 'When stepped on', o.script)}
    </>}
    {o.kind === 'item' && <>
      <div className="cols"><Field label="Item">{(id) => <Picker id={id} label="Item" value={o.item} choices={() => itemChoices(p)} onChange={(v) => up('Change item', (d: any) => { if (d.name === p.items[d.item]?.name) d.name = p.items[v].name; d.item = v })} />}</Field>
        <NumberField label="How many" value={o.qty} min={1} max={99} onChange={(v) => up('Change amount', (d: any) => { d.qty = v }, 'qty')} /></div>
      <Check label="Hidden" hint="Can't be seen, but can be found" checked={!!o.hidden} onChange={(v) => up('Hide item', (d: any) => { d.hidden = v })} />
      <Check label="Turn a switch on when picked up" checked={o.sets !== undefined} onChange={(v) => up('Change item', (d: any) => { if (v) d.sets = ''; else delete d.sets })} />
      {o.sets !== undefined && <SwitchPicker value={o.sets} onChange={(id) => up('Change item', (d: any) => { d.sets = id })} />}
    </>}
    {o.kind === 'gate' && <>
      <p className="hint">Walking into an arm pushes it round. A wall in its way stops it. The post stands on the top left corner of its tile, so leave open tiles all around.</p>
      <div className="cols">{(['Arm pointing up', 'Arm pointing right', 'Arm pointing down', 'Arm pointing left']).map((label, i) => <NumberField key={label} label={label} value={o.arms[i]} min={0} max={2} onChange={(v) => up('Change gate', (d: any) => { d.arms[i] = v }, `arm${i}`)} />)}</div>
      <SelectField label="Starts turned" value={String(o.turn)} options={[{ id: '0', name: 'Not turned' }, { id: '1', name: 'A quarter turn' }, { id: '2', name: 'Half way round' }, { id: '3', name: 'Three quarters' }]} onChange={(v) => up('Turn gate', (d: any) => { d.turn = Number(v) })} />
    </>}
    {o.kind === 'door' && <DoorFields map={map} door={o} />}
    <section><ShowIf value={o.showIf} onChange={(c) => up('Change when it appears', (d) => { d.showIf = c }, 'showif')} /></section>
  </div>
}

function Looks({ o, set }: { o: CharacterObject; set: (fn: (d: CharacterObject) => void) => void }) {
  const p = useProject()
  return <>{(o.looks ?? []).map((l, i) => <div key={i} className="lookif"><div className="row"><Picker label={`Other look ${i + 1}`} value={l.sprite} choices={() => characterChoices(p)} onChange={(v) => set((d) => { d.looks![i].sprite = v })} /><span>when</span><IconButton icon="x" label="Remove this look" onClick={() => set((d) => { d.looks!.splice(i, 1); if (!d.looks!.length) delete d.looks })} /></div><ConditionEditor value={l.when} onChange={(c) => set((d) => { d.looks![i].when = c })} /></div>)}
    <Button small look="quiet" icon="plus" onClick={() => set((d) => { (d.looks ??= []).push({ sprite: d.sprite, when: { kind: 'switch', id: '', value: true } }) })}>Look different sometimes</Button></>
}
function DoorFields({ map, door }: { map: GameMap; door: DoorObject }) {
  const p = useProject()
  const [choosing, setChoosing] = useState(false)
  const [room, setRoom] = useState(false)
  const dest = door.to && p.maps[door.to.map]
  const set = (label: string, fn: (d: DoorObject) => void, key = '') => updateObject<DoorObject>(map.id, door.id, label, fn, key)
  const makeRoom = (kind: string) => {
    let made = ''
    edit('Add a room', (d) => {
      const r = buildInterior(d, kind, INTERIORS.find((i) => i.id === kind)!.name)
      if (!r) return
      d.maps[r.map.id] = r.map
      d.mapOrder.splice(d.mapOrder.indexOf(map.id) + 1, 0, r.map.id)
      r.map.objects.push({ kind: 'door', id: 'door1', name: 'Exit', ...r.mat, to: { map: map.id, x: door.x, y: door.y, dir: 'down' }, exit: 'down', showIf: null })
      ;(d.maps[map.id].objects.find((o) => o.id === door.id) as DoorObject).to = { map: r.map.id, ...r.mat, dir: 'up' }
      made = r.map.id
    })
    setRoom(false)
    if (made) toast('Room added.', { action: { label: 'Open it', run: () => openMap(made) } })
  }
  return <>
    <section><h3>Leads to</h3>
      {dest ? <div className="dest"><button type="button" className="link" onClick={() => openMap(dest.id)}><Icon name="door" size={16} />{dest.name}</button><small>{door.to!.x}, {door.to!.y}</small></div> : <p className="hint">Nowhere yet.</p>}
      <div className="row"><Button small onClick={() => setChoosing(true)}>{dest ? 'Change' : 'Choose a place'}</Button>{!dest && p.tilesets.indoors && <Button small icon="plus" onClick={() => setRoom(true)}>New room</Button>}</div>
    </section>
    {dest && <SelectField label="Facing on arrival" value={door.to!.dir} options={DIR_NAMES} onChange={(v) => set('Change door', (d) => { d.to!.dir = v })} />}
    <Check label="Remember that this door was used" hint="Sets a number that events can check" checked={!!door.sets} onChange={(v) => set('Change door', (d) => { if (v) d.sets = { id: '', value: 1 }; else delete d.sets })} />
    {door.sets && <div className="row"><SwitchPicker variables value={door.sets.id} onChange={(id) => set('Change door', (d) => { d.sets!.id = id })} /><NumberField label="Set to" value={door.sets.value} min={0} max={9999} onChange={(v) => set('Change door', (d) => { d.sets!.value = v }, 'sets')} /></div>}
    <SelectField label="Used by" value={door.exit ?? ''} options={[{ id: '', name: 'Walking onto it' }, ...DIR_NAMES.map((d) => ({ id: d.id as string, name: `Standing on it and pressing ${d.name.toLowerCase()}` }))]} onChange={(v) => set('Change door', (d) => { d.exit = (v || null) as DoorObject['exit'] })} />
    <Check label="Shut at first" hint="Opens when an event changes its tile" checked={!!door.shut} onChange={(v) => set('Change door', (d) => { if (v) d.shut = true; else delete d.shut })} />
    {dest?.id === map.id && <Check label="Leave everyone where they are" hint="Otherwise people and pushed things go back to their places" checked={!!door.keep} onChange={(v) => set('Change door', (d) => { d.keep = v || undefined })} />}
    {choosing && <MapPoint title={`Where does ${door.name} lead?`} value={door.to ?? { map: map.id, x: 0, y: 0 }} onClose={() => setChoosing(false)} onPick={(to, both) => {
      edit('Link door', (d) => {
        const here = d.maps[map.id].objects.find((o) => o.id === door.id) as DoorObject
        here.to = { ...to, dir: here.to?.dir ?? 'down' }
        if (!both) return
        const other = d.maps[to.map]
        const back = other.objects.find((o): o is DoorObject => o.kind === 'door' && o.x === to.x && o.y === to.y)
        const way = { map: map.id, x: door.x, y: door.y, dir: 'down' as const }
        if (back) back.to = way
        else other.objects.push({ kind: 'door', id: newObjectId(other, 'door'), name: `Way to ${map.name}`, x: to.x, y: to.y, to: way, exit: null, showIf: null })
      })
      setChoosing(false)
    }} />}
    {room && <Dialog title="Add a room" size="small" onClose={() => setRoom(false)}><div className="cards">{INTERIORS.map((i) => <button key={i.id} type="button" className="card" onClick={() => makeRoom(i.id)}>{i.name}</button>)}</div></Dialog>}
  </>
}

type Where = 'land' | 'night' | 'water' | 1 | 2 | 3
const WHERE: { id: Where; name: string; hint: string }[] = [
  { id: 'land', name: 'Grass and caves', hint: 'Found in tall grass and on cave floors.' }, { id: 'night', name: 'At night', hint: 'If there are any, these replace the ones in grass and caves after dark.' }, { id: 'water', name: 'Surfing', hint: 'Found while surfing on water tiles.' },
  { id: 1, name: 'Old rod', hint: 'Caught with a basic fishing rod.' }, { id: 2, name: 'Good rod', hint: 'Caught with a better fishing rod.' }, { id: 3, name: 'Super rod', hint: 'Caught with the best fishing rod.' },
]
function WildPokemon({ map }: { map: GameMap }) {
  const p = useProject()
  const count = (w: Where) => (w === 'land' ? map.encounters.list : w === 'night' ? (map.night?.list ?? []) : w === 'water' ? (map.water?.list ?? []) : (map.fishing ?? []).filter((e) => e.rod === w)).length
  const [where, setWhere] = useState<Where>(() => WHERE.find((w) => count(w.id))?.id ?? 'land')
  /** The live list this choice edits; fishing keeps all rods in one. */
  const listOf = (m: GameMap): Encounter[] => (where === 'land' ? m.encounters.list : where === 'night' ? (m.night ??= { rate: m.encounters.rate, list: [] }).list : where === 'water' ? (m.water ??= { rate: 5, list: [] }).list : (m.fishing ??= []))
  const all: Encounter[] = where === 'land' ? map.encounters.list : where === 'night' ? (map.night?.list ?? []) : where === 'water' ? (map.water?.list ?? []) : (map.fishing ?? [])
  const shown = all.map((e, i) => ({ e, i })).filter(({ e }) => typeof where !== 'number' || (e as { rod?: number }).rod === where)
  const total = shown.reduce((n, { e }) => n + e.weight, 0)
  const rate = where === 'water' ? map.water?.rate : where === 'night' ? map.night?.rate : where === 'land' ? map.encounters.rate : undefined
  const set = (label: string, fn: (m: GameMap) => void, key = '') => editMap(label, map.id, fn, key && `${map.id}:${key}`)
  return <section><h3>Wild Pokémon</h3>
    <SelectField label="Where" value={String(where)} options={WHERE.map((w) => ({ id: String(w.id), name: count(w.id) ? `${w.name} (${count(w.id)})` : w.name }))} onChange={(v) => setWhere(WHERE.find((w) => String(w.id) === v)!.id)} />
    <p className="hint">{WHERE.find((w) => w.id === where)!.hint}</p>
    {shown.map(({ e, i }) => <div key={i} className="encounter">
      <Picker label={`Wild Pokémon ${i + 1}`} value={e.species} choices={() => speciesChoices(p)} onChange={(v) => set('Change wild Pokémon', (m) => { listOf(m)[i].species = v })} />
      <div className="row"><span>Lv</span><NumberInput label="Lowest level" value={e.min} min={1} max={100} onChange={(v) => set('Change levels', (m) => { const q = listOf(m)[i]; q.min = v; q.max = Math.max(v, q.max) }, 'enc')} /><span>to</span><NumberInput label="Highest level" value={e.max} min={1} max={100} onChange={(v) => set('Change levels', (m) => { const q = listOf(m)[i]; q.max = v; q.min = Math.min(v, q.min) }, 'enc')} /><span className="spring" />
        <IconButton icon="x" label={`Remove ${p.species[e.species]?.name ?? 'Pokémon'}`} onClick={() => set('Remove wild Pokémon', (m) => { listOf(m).splice(i, 1) })} /></div>
      <div className="row"><input type="range" aria-label="How common" min={1} max={100} value={e.weight} onChange={(ev) => set('Change how common', (m) => { listOf(m)[i].weight = Number(ev.target.value) }, 'enc')} /><output>{Math.round((e.weight / total) * 100)}%</output></div>
    </div>)}
    <Picker label="Add a wild Pokémon" value="" empty="Add a Pokémon…" choices={() => speciesChoices(p)} onChange={(v) => set('Add wild Pokémon', (m) => { listOf(m).push({ species: v, min: 3, max: 5, weight: 30, ...(typeof where === 'number' ? { rod: where } : {}) } as Encounter) })} />
    {rate !== undefined && shown.length > 0 && <Field label="How often">{(id) => <input id={id} type="range" min={1} max={40} value={rate} onChange={(e) => set('Change how often', (m) => { const t = where === 'water' ? m.water : where === 'night' ? m.night : m.encounters; if (t) t.rate = Number(e.target.value) }, 'rate')} />}</Field>}
  </section>
}

const EDGES: { id: Edge; name: string }[] = [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }, { id: 'west', name: 'West' }, { id: 'east', name: 'East' }]

/** Just past the maps already on this side, so another one doesn't land on top of them. */
const nextTo = (p: Project, e: Edge, here: Join[]) => Math.max(...here.map((j) => j.offset + (p.maps[j.map]?.[e === 'north' || e === 'south' ? 'w' : 'h'] ?? 0)))

export function MapSettings({ map }: { map: GameMap }) {
  const p = useProject()
  const [size, setSize] = useState<{ w: number; h: number; ax: number; ay: number } | null>(null)
  const [extra, setExtra] = useState<Edge | null>(null)
  const set = (label: string, fn: (m: GameMap) => void, key = '') => editMap(label, map.id, fn, key && `${map.id}:${key}`)
  const remove = () => { if (p.mapOrder.length < 2) return toast('A game needs at least one map.', { tone: 'error' }); const name = map.name; edit(`Delete ${name}`, (d) => removeMap(d, map.id)); openMap(p.mapOrder.find((m) => m !== map.id)!); toast(`${name} deleted.`, { undo: true }) }
  return <div className="inspector" key={map.id}>
    <header className="panelhead"><h2>Map settings</h2><IconButton icon="copy" label="Duplicate map" onClick={() => {
      const id = freshId(p.maps, map.name)
      edit('Duplicate map', (d) => { d.maps[id] = { ...structuredClone(p.maps[map.id]), id, name: `${map.name} copy`, connections: {} }; d.mapOrder.splice(d.mapOrder.indexOf(map.id) + 1, 0, id) })
      openMap(id)
    }} /><IconButton icon="trash" label="Delete map" onClick={remove} /></header>
    <TextField label="Name" required value={map.name} onChange={(v) => set('Rename map', (m) => { m.name = v }, 'name')} />
    <div className="row"><span>{map.w} × {map.h} tiles</span><Button small onClick={() => setSize({ w: map.w, h: map.h, ax: 0, ay: 0 })}>Resize…</Button></div>
    <Field label="Music">{(id) => <Picker id={id} label="Music" value={map.music} none="No music" choices={() => musicChoices(p)} onChange={(v) => set('Change music', (m) => { m.music = v })} />}</Field>
    <SelectField label="Battle background" value={map.backdrop} options={[{ id: 'field', name: 'Field' }, { id: 'cave', name: 'Cave' }, { id: 'indoor', name: 'Indoors' }]} onChange={(v) => set('Change background', (m) => { m.backdrop = v })} />
    <ArtSlot use="scene" label="Battle picture" none="The background above" value={map.scene} onSet={(v) => set('Change battle picture', (m) => { if (v) m.scene = v; else delete m.scene })} />
    <Check label="Indoors" hint="Hides the name banner and joined maps" checked={map.indoor} onChange={(v) => set('Change indoors', (m) => { m.indoor = v })} />
    <SelectField label="Weather" value={map.weather ?? ''} options={[{ id: '', name: 'Clear' }, ...WEATHERS]} onChange={(v) => set('Change weather', (m) => { m.weather = (v || undefined) as GameMap['weather'] })} />
    <Check label="Dark" hint="Only a small light around the player until someone uses Flash" checked={!!map.dark} onChange={(v) => set('Change light', (m) => { m.dark = v || undefined })} />
    {!map.indoor && map.backdrop !== 'cave' && <Landing map={map} />}
    <WildPokemon map={map} />
    <section><h3>Joined maps</h3><p className="hint">Walk off one edge and straight onto the next map.</p>
      {EDGES.map(({ id: e, name }) => { const here = joins(map).filter((j) => j.edge === e); return <div key={e} className="joinedside">
        {[...here, null].slice(0, Math.max(1, here.length + (extra === e ? 1 : 0))).map((j, i) => <div key={j?.map ?? 'new'} className="row joined"><span>{i ? '' : name}</span>
          <Picker label={i ? `Another map to the ${e}` : `Map to the ${e}`} value={j?.map ?? ''} none="Nothing" choices={() => mapChoices(p).filter((c) => c.id !== map.id && !here.some((x) => x !== j && x.map === c.id))}
            onChange={(v) => { setExtra(null); edit('Join maps', (d) => connect(d, map.id, e, v || null, j?.map === v ? j.offset : here.length && !j ? nextTo(p, e, here) : (j?.offset ?? 0), j?.map ?? null)) }} />
          {j && <NumberInput label={`Shift of ${p.maps[j.map]?.name ?? 'the map'}`} value={j.offset} min={-200} max={200} onChange={(v) => edit('Shift joined map', (d) => connect(d, map.id, e, j.map, v, j.map), `shift:${map.id}:${e}:${j.map}`)} />}</div>)}
        {here.length > 0 && extra !== e && <button type="button" className="linky" onClick={() => setExtra(e)}>Join another on this side</button>}
      </div> })}
    </section>
    <OtherLooks map={map} />
    <Below map={map} />
    {size && <Dialog title="Resize map" size="small" onClose={() => setSize(null)} actions={<><Button onClick={() => setSize(null)}>Cancel</Button><Button look="primary" onClick={() => {
      edit('Resize map', (d) => { const m = d.maps[map.id]; const fill = groundFill(m); resizeMap(d, m, size.w, size.h, Math.round(((size.w - map.w) * size.ax) / 2), Math.round(((size.h - map.h) * size.ay) / 2), fill) })
      setSize(null)
    }}>Resize</Button></>}>
      <div className="cols"><NumberField label="Width" value={size.w} min={4} max={200} onChange={(w) => setSize({ ...size, w })} /><NumberField label="Height" value={size.h} min={4} max={200} onChange={(h) => setSize({ ...size, h })} /></div>
      <fieldset><legend>Keep what's there at the</legend><div className="anchor">{[0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => <button key={`${x}${y}`} type="button" aria-pressed={size.ax === x && size.ay === y} aria-label={`${['top', 'middle', 'bottom'][y]} ${['left', 'centre', 'right'][x]}`} onClick={() => setSize({ ...size, ax: x, ay: y })} />))}</div></fieldset>
      {(size.w < map.w || size.h < map.h) && <p className="hint">Anything outside the new size is removed. You can undo this.</p>}
    </Dialog>}
  </div>
}
/** Before and after: a place that floods, burns down or gets rebuilt. */
function OtherLooks({ map }: { map: GameMap }) {
  const p = useProject(), paint = (look?: string) => { let id = ''; edit('Paint another look', (d) => { id = paintLook(d, d.maps[map.id], look) }); openMap(id); toast(`Paint how ${map.name} should look. An event can switch to it.`) }
  const parent = Object.values(p.maps).find((m) => m.forms?.some((f) => f.map === map.id))
  if (parent) return <section><h3>Another look</h3><p className="hint">This is another look for {parent.name}. Only its tiles are used.</p>{(parent.w !== map.w || parent.h !== map.h) && <p className="hint">It needs to be {parent.w} by {parent.h} tiles, like {parent.name}, to be used.</p>}<Button small onClick={() => openMap(parent.id)}>Back to {parent.name}</Button></section>
  return <section><h3>Other looks</h3>
    <p className="hint">For a place that changes, such as a town after a flood. Events switch with “Change how this place looks”.</p>
    {(map.forms ?? []).map((f, i) => <div key={f.id} className="row"><TextField label={`Look ${i + 2}`} value={f.name} onChange={(v) => editMap('Rename look', map.id, (m) => { m.forms![i].name = v }, `look${i}`)} />
      <Button small onClick={() => (f.map && p.maps[f.map] ? openMap(f.map) : paint(f.id))}>Paint…</Button>
      <IconButton icon="trash" label={`Delete ${f.name}`} onClick={() => edit('Delete look', (d) => { const m = d.maps[map.id]; if (f.map && d.maps[f.map]) removeMap(d, f.map); m.forms = (m.forms ?? []).filter((x) => x.id !== f.id); if (!m.forms.length) delete m.forms })} /></div>)}
    <Button small icon="plus" onClick={() => paint()}>Paint another look</Button>
  </section>
}
function Below({ map }: { map: GameMap }) {
  const p = useProject(), [spot, setSpot] = useState<'dive' | 'surface' | 'hole' | null>(null)
  const others = () => mapChoices(p).filter((c) => c.id !== map.id)
  const link = (k: 'dive' | 'surface' | 'hole', v: string) => edit('Link maps', (d) => {
    const m = d.maps[map.id], back = k === 'dive' ? 'surface' : k === 'surface' ? 'dive' : null, was = m[k] && d.maps[m[k]!.map]
    if (back && was?.[back]?.map === map.id) delete was[back]
    if (!v) { delete m[k]; return }
    m[k] = { map: v }
    // Going down and coming up again should lead to the same place.
    if (back) { d.maps[v][back] = { map: map.id }; const low = k === 'dive' ? d.maps[v] : m; low.weather ??= 'bubbles' }
  })
  const row = (k: 'dive' | 'surface' | 'hole', name: string, hint: string) => <><Field label={name} hint={hint}>{(id) => <Picker id={id} label={name} value={map[k]?.map ?? ''} none="Nowhere" choices={others} onChange={(v) => link(k, v)} />}</Field>
    {map[k] && p.maps[map[k]!.map] && <div className="row"><small>{map[k]!.at ? `Arrives at ${map[k]!.at!.x}, ${map[k]!.at!.y}` : 'Arrives at the matching spot'}</small><Button small onClick={() => setSpot(k)}>Choose a spot…</Button></div>}</>
  return <section><h3>Above and below</h3>
    {row('dive', 'Diving leads to', 'From tiles marked as deep water')}
    {row('surface', 'Surfacing leads to', 'For places under water')}
    {row('hole', 'Falling leads to', 'When a thin or cracked floor gives way')}
    {(map.hole || map.cracks !== undefined) && <><Check label="Count thin tiles as they crack" hint="Events can then open the way once enough are cracked" checked={map.cracks !== undefined} onChange={(v) => editMap('Count cracks', map.id, (m) => { if (v) m.cracks = ''; else delete m.cracks })} />{map.cracks !== undefined && <SwitchPicker variables value={map.cracks} onChange={(id) => editMap('Count cracks', map.id, (m) => { m.cracks = id })} />}</>}
    {spot && map[spot] && <MapPoint plain title="Where do players arrive?" value={{ map: map[spot]!.map, ...(map[spot]!.at ?? { x: 0, y: 0 }) }} onClose={() => setSpot(null)} onPick={(to) => { editMap('Choose a spot', map.id, (m) => { m[spot] = { map: to.map, at: { x: to.x, y: to.y } } }); setSpot(null) }} />}
  </section>
}
function Landing({ map }: { map: GameMap }) {
  const p = useProject(), [spot, setSpot] = useState(false), at = landingOf(p, map)
  const set = (v: GameMap['landing']) => editMap('Change flying', map.id, (m) => { if (v === undefined) delete m.landing; else m.landing = v })
  return <><Check label="Can be flown to" hint={map.landing === undefined ? (at ? 'Lands outside the place that heals' : 'Choose a spot, or add a building that heals') : undefined} checked={!!at} onChange={(v) => { if (!v) return set(null); if (landingOf(p, { ...map, landing: undefined })) set(undefined); else setSpot(true) }} />
    {at && <Button small onClick={() => setSpot(true)}>Choose where to land…</Button>}
    {spot && <MapPoint plain stay title={`Where do players land in ${map.name}?`} value={{ map: map.id, ...(at ?? { x: Math.floor(map.w / 2), y: Math.floor(map.h / 2) }) }} onClose={() => setSpot(false)} onPick={(to) => { set({ x: to.x, y: to.y }); setSpot(false) }} />}</>
}
function groundFill(m: GameMap): number {
  // The commonest ground tile reads as "more of the same".
  const n = new Map<number, number>()
  for (const v of m.layers.ground) n.set(v, (n.get(v) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
}
