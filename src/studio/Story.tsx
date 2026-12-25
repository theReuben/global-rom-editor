/** Everything the story keeps track of: shared events, badges, switches, numbers and words. */
import { useMemo, useState } from 'react'
import { freshId } from '../engine/project'
import { OpeningPage, OpeningSection } from './Opening'
import { usesOf, type Notes, type Use } from './uses'
import { ImageSlot } from './database/Database'
import { ScriptEditor, ShowIf } from './maps/Blocks'
import { edit, setFocus, useProject, useStudio } from './store'
import { UsesDialog } from './UsesDialog'
import { Button, Check, Icon, IconButton, NumberInput, TextField, toast } from './ui'

const NOTES: { key: Notes; name: string; one: string; hint: string }[] = [
  { key: 'switches', name: 'Switches', one: 'switch', hint: 'Remember that something happened: on or off.' },
  { key: 'variables', name: 'Numbers', one: 'number', hint: 'Count things, like shells found.' },
  { key: 'texts', name: 'Words', one: 'word', hint: 'Names and words the player types in.' },
]
export function StoryTab() {
  const p = useProject()
  const focus = useStudio((s) => s.focus.story)
  const [uses, setUses] = useState<{ name: string; list: Use[] } | null>(null)
  const events = Object.values(p.events ?? {}), cur = p.events?.[focus ?? '']
  const add = () => { const id = freshId(p.events ?? {}, 'event'); edit('Add shared event', (d) => { (d.events ??= {})[id] = { id, name: `Event ${events.length + 1}`, script: [] } }); setFocus('story', id) }
  const remove = (kind: Notes | 'events', id: string, name: string) => {
    const n = usesOf(p, kind, id).length
    edit(`Delete ${name}`, (d) => { delete d[kind]![id] })
    toast(n ? `${name} deleted. It was used in ${n} ${n === 1 ? 'place' : 'places'}.` : `${name} deleted.`, { undo: true })
  }
  const people = useMemo(() => [], [])
  if (focus === 'opening:' && p.opening) return <OpeningPage />
  if (cur) return <main className="page story">
    <button type="button" className="back" onClick={() => setFocus('story', '')}><Icon name="left" size={15} />Story</button>
    <header className="entryhead"><h1>{cur.name}</h1><span className="spring" /><Button small icon="search" onClick={() => setUses({ name: cur.name, list: usesOf(p, 'events', cur.id) })}>Where it's used</Button><Button small look="danger" icon="trash" onClick={() => { remove('events', cur.id, cur.name); setFocus('story', '') }}>Delete</Button></header>
    <TextField label="Name" required value={cur.name} onChange={(v) => edit('Rename event', (d) => { d.events![cur.id].name = v }, `event:${cur.id}`)} />
    <section><h2>Steps</h2><p className="hint">“This one” means whoever started the event.</p><ScriptEditor script={cur.script} people={people} onChange={(b) => edit('Edit event', (d) => { d.events![cur.id].script = b }, `evs:${cur.id}`)} /></section>
    <section><h2>Phone and television</h2>
      <Check label="Someone the player can call" hint="They're listed under Phone in the menu. The steps above play when they answer." checked={!!cur.phone} onChange={(v) => edit('Change phone', (d) => { if (v) d.events![cur.id].phone = { when: null }; else delete d.events![cur.id].phone })} />
      {cur.phone && <><TextField label="About them" value={cur.phone.about ?? ''} onChange={(v) => edit('Change phone', (d) => { d.events![cur.id].phone!.about = v || undefined }, `about:${cur.id}`)} />
        {cur.phone.soon === undefined && <Check label="Also calls the player now and then" checked={!!cur.phone.rings} onChange={(v) => edit('Change phone', (d) => { d.events![cur.id].phone!.rings = v || undefined })} />}
        <Check label="Calls once by itself, soon after" hint="Good for scenes. They don't appear in the player's list." checked={cur.phone.soon !== undefined} onChange={(v) => edit('Change phone', (d) => { d.events![cur.id].phone!.soon = v ? 50 : undefined })} />
        {cur.phone.soon !== undefined && <div className="row"><NumberInput label="Steps before the call" value={cur.phone.soon} min={1} max={5000} onChange={(v) => edit('Change phone', (d) => { d.events![cur.id].phone!.soon = v }, `soon:${cur.id}`)} /><span>steps outdoors before the call</span></div>}
        <ShowIf label="Only once something has happened" value={cur.phone.when} onChange={(c) => edit('Change phone', (d) => { d.events![cur.id].phone!.when = c ?? null }, `phone:${cur.id}`)} /></>}
      <Check label="A television show" hint="One is picked at random each time someone watches television." checked={!!cur.tv} onChange={(v) => edit('Change television', (d) => { if (v) d.events![cur.id].tv = { when: null }; else delete d.events![cur.id].tv })} />
      {cur.tv && <ShowIf label="Only on once something has happened" value={cur.tv.when} onChange={(c) => edit('Change television', (d) => { d.events![cur.id].tv!.when = c ?? null }, `tv:${cur.id}`)} />}
    </section>
    {uses && <UsesDialog {...uses} onClose={() => setUses(null)} />}
  </main>
  return <main className="page story">
    <h1>Story</h1>
    <OpeningSection />
    <section><h2>Shared events</h2><p className="hint">Write something once, then use it from any person, sign or trigger. One of them can open the game.</p>
      {events.length ? <ul className="notes">{events.map((e) => <li key={e.id}><button type="button" className="link" onClick={() => setFocus('story', e.id)}>{e.name}</button><small>{e.script.length} {e.script.length === 1 ? 'step' : 'steps'}{e.phone ? ' · phone' : ''}{e.tv ? ' · television' : ''}{p.start.intro === e.id ? ' · opens the game' : ''}</small></li>)}</ul> : null}
      <Button small icon="plus" onClick={add}>New shared event</Button></section>
    <section><h2>Badges</h2><p className="hint">Shown on the player's card. Give them with “Give a badge”.</p>
      <div className="badges">{(p.badges ?? []).map((b, i) => <div key={b.id} className="badgecard"><ImageSlot label="Picture" path={b.icon} target={`badges/${b.id}.png`} size={48} onSet={(v) => edit('Change badge', (d) => { d.badges![i].icon = v })} />
        <TextField label="Name" required max={20} value={b.name} onChange={(v) => edit('Rename badge', (d) => { d.badges![i].name = v }, `badge:${b.id}`)} />
        <div className="row"><IconButton icon="left" label={`Move ${b.name} earlier`} disabled={!i} onClick={() => edit('Move badge', (d) => { const [x] = d.badges!.splice(i, 1); d.badges!.splice(i - 1, 0, x) })} /><IconButton icon="trash" label={`Delete ${b.name}`} onClick={() => { edit(`Delete ${b.name}`, (d) => { d.badges!.splice(i, 1) }); toast(`${b.name} deleted.`, { undo: true }) }} /></div></div>)}</div>
      <Button small icon="plus" onClick={() => edit('Add badge', (d) => { const list = (d.badges ??= []), id = freshId(new Set(list.map((b) => b.id)), 'badge'); list.push({ id, name: `Badge ${list.length + 1}`, icon: '' }) })}>New badge</Button></section>
    {NOTES.map(({ key, name, one, hint }) => { const list = Object.entries(p[key] ?? {}); return <section key={key}><h2>{name}</h2><p className="hint">{hint}</p>
      {list.length > 0 && <ul className="notes">{list.slice(0, 300).map(([id, n]) => <li key={id}><input type="text" aria-label={`Name of ${one}`} value={n} onChange={(e) => edit(`Rename ${one}`, (d) => { d[key]![id] = e.target.value }, `${key}:${id}`)} />{key === 'switches' && <label className="onfirst"><input type="checkbox" checked={!!p.start.switches?.includes(id)} onChange={(e) => { const on = e.target.checked; edit('Change switch', (d) => { const l = (d.start.switches ?? []).filter((x) => x !== id); if (on) l.push(id); if (l.length) d.start.switches = l; else delete d.start.switches }) }} />On in a new game</label>}<Button small look="quiet" onClick={() => setUses({ name: n, list: usesOf(p, key, id) })}>Where it's used</Button><IconButton icon="trash" label={`Delete ${n}`} onClick={() => remove(key, id, n)} /></li>)}</ul>}
      <Button small icon="plus" onClick={() => edit(`Add ${one}`, (d) => { const t = (d[key] ??= {}); t[freshId(t, one)] = `New ${one}` })}>New {one}</Button></section> })}
    {uses && <UsesDialog {...uses} onClose={() => setUses(null)} />}
  </main>
}
