import { useState } from 'react'
import { FIELD_MOVES, musicFor, type Moment, type Project, type Rules } from '../engine/project'
import { edit, studio, useProject } from './store'
import { Button, Check, Field, Icon, IconButton, NumberField, NumberInput, Picker, SelectField, TextField } from './ui'
import { characterChoices, itemChoices, musicChoices } from './lists'
import { SwitchPicker } from './maps/Blocks'
import { LookSection, TypesSection } from './Look'
import { MapPoint } from './maps/MapPoint'

const PRESETS: { name: string; note: string; rules: Partial<Rules> }[] = [
  { name: 'Classic Gen 3', note: 'Ruby, Sapphire and Emerald rules', rules: { mechanics: 3, sharedExp: false, shinyOdds: 8192 } },
  { name: 'Gen 4', note: 'Moves split into physical and special', rules: { mechanics: 4, sharedExp: false, shinyOdds: 8192 } },
  { name: 'Gen 5', note: 'Black and White rules', rules: { mechanics: 5, sharedExp: false, shinyOdds: 8192 } },
  { name: 'Modern', note: 'Newest rules, Fairy type, shared experience', rules: { mechanics: 9, sharedExp: true, shinyOdds: 4096 } },
]

const TUNES: [Moment, string][] = [['title', 'Title screen'], ['wild', 'Wild battles'], ['trainer', 'Trainer battles'], ['victory', 'Beating a trainer'], ['caught', 'Catching a Pokémon']]

export function SettingsTab() {
  const p = useProject()
  const [spot, setSpot] = useState(false)
  const set = (label: string, fn: (p: Project) => void, key = '') => edit(label, fn, key && `set:${key}`)
  const r = p.rules
  return <main className="page settings">
    <h1>Game settings</h1>
    <section><h2>About</h2><div className="cols"><TextField label="Title" required max={40} value={p.title} onChange={(v) => set('Rename game', (d) => { d.title = v }, 'title')} /><TextField label="Made by" value={p.author} onChange={(v) => set('Change author', (d) => { d.author = v }, 'author')} /></div>
      <SelectField label="Screen" value={p.view} options={[{ id: 'classic', name: 'Classic (3:2, like the Game Boy Advance)' }, { id: 'ds', name: 'DS (4:3, one screen)' }, { id: 'wide', name: 'Widescreen (16:9)' }]} onChange={(v) => set('Change screen', (d) => { d.view = v })} /></section>
    <section><h2>Starting out</h2>
      <div className="row"><span>Starts in <strong>{p.maps[p.start.map]?.name ?? 'nowhere'}</strong></span><Button small onClick={() => setSpot(true)}>Change…</Button></div>
      <div className="cols three"><Field label="Player looks like">{(id) => <Picker id={id} label="Player looks like" value={p.start.sprite} choices={() => characterChoices(p)} onChange={(v) => set('Change player', (d) => { d.start.sprite = v })} />}</Field>
        <TextField label="Suggested name" required max={10} value={p.start.name} onChange={(v) => set('Change name', (d) => { d.start.name = v }, 'pname')} /><NumberField label="Money" value={p.start.money} max={999999} onChange={(v) => set('Change money', (d) => { d.start.money = v }, 'money')} /></div>
      <h3>Choice of characters</h3><p className="hint">With two or more, players pick who they are in a new game.</p>
      <div className="chips">{(p.start.looks ?? []).map((id, i) => <span key={id} className="chip">{p.characters[id]?.name ?? id}<button type="button" aria-label={`Remove ${p.characters[id]?.name ?? id}`} onClick={() => set('Change characters', (d) => { d.start.looks!.splice(i, 1) })}><Icon name="x" size={12} /></button></span>)}
        <Picker label="Add a character" value="" empty="Add a character…" choices={() => characterChoices(p).filter((c) => !p.start.looks?.includes(c.id))} onChange={(v) => set('Change characters', (d) => { (d.start.looks ??= [d.start.sprite].filter((x) => x !== v)).push(v) })} /></div>
      <Field label="Opening event" hint="Plays over a black screen before the first map, after New game. Make one in Story, where you can also make a scene for before the title.">{(id) => <Picker id={id} label="Opening event" value={p.start.intro ?? ''} none="None" choices={() => Object.values(p.events ?? {}).map((e) => ({ id: e.id, name: e.name }))} onChange={(v) => set('Change opening', (d) => { d.start.intro = v || undefined })} />}</Field>
      <h3>In the bag</h3>{p.startItems.map((s, i) => <div className="row" key={i}><Picker label="Item" value={s.item} choices={() => itemChoices(p)} onChange={(v) => set('Change starting items', (d) => { d.startItems[i].item = v })} /><NumberInput label="How many" value={s.qty} min={1} max={99} onChange={(v) => set('Change starting items', (d) => { d.startItems[i].qty = v }, 'items')} /><IconButton icon="x" label="Remove" onClick={() => set('Remove starting item', (d) => { d.startItems.splice(i, 1) })} /></div>)}
      <Picker label="Add an item" value="" empty="Add an item…" choices={() => itemChoices(p)} onChange={(item) => set('Add starting item', (d) => { d.startItems.push({ item, qty: 1 }) })} /></section>
    <section><h2>Music</h2><p className="hint">Maps and trainers can have their own.</p>
      <div className="cols three">{TUNES.map(([k, name]) => <Field key={k} label={name}>{(id) => <Picker id={id} label={name} value={musicFor(p, k)} none="No music" choices={() => musicChoices(p)} onChange={(v) => set('Change music', (d) => { d.music = { ...d.music, [k]: v } })} />}</Field>)}</div></section>
    <LookSection />
    <TypesSection />
    <section><h2>Rules</h2><p className="hint">Start from a generation, then change anything you like.</p>
      <div className="cards">{PRESETS.map((x) => { const on = Object.entries(x.rules).every(([k, v]) => r[k as keyof Rules] === v); return <button key={x.name} type="button" className={`card ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(`Use ${x.name} rules`, (d) => { Object.assign(d.rules, x.rules) })}><strong>{x.name}</strong><small>{x.note}</small></button> })}</div>
      <SelectField label="Battle mechanics" value={String(r.mechanics)} options={[3, 4, 5, 6, 7, 8, 9].map((g) => ({ id: String(g), name: `Generation ${g}` }))} onChange={(v) => set('Change mechanics', (d) => { d.rules.mechanics = Number(v) as Rules['mechanics'] })} />
      <Check label="The whole party gains experience" checked={r.sharedExp} onChange={(v) => set('Change rules', (d) => { d.rules.sharedExp = v })} /><Check label="Hold Shift to run" checked={r.running} onChange={(v) => set('Change rules', (d) => { d.rules.running = v })} />
      <SelectField label="Day and night" value={r.daylight ?? ''} options={[{ id: '', name: 'Always daytime light' }, { id: 'real', name: "Follow the player's own clock" }, { id: 'fast', name: 'A day every 24 minutes of play' }]} onChange={(v) => set('Change day and night', (d) => { d.rules.daylight = (v || undefined) as Rules['daylight'] })} />
      <div className="cols">{([['tera', 'Terastallizing', 'Changes a Pokémon’s type once per battle'], ['dynamax', 'Dynamaxing', 'Makes a Pokémon huge for three turns, once per battle']] as const).map(([k, name, hint]) => <div key={k}>
        <Check label={name} hint={hint} checked={!!r[k]} onChange={(v) => set(`Change ${name.toLowerCase()}`, (d) => { d.rules[k] = v ? {} : undefined })} />
        {r[k] && <Field label="Only once the player has">{(id) => <Picker id={id} label="Only once the player has" value={r[k]!.item ?? ''} none="Nothing: always allowed" choices={() => itemChoices(p)} onChange={(v) => set(`Change ${name.toLowerCase()}`, (d) => { d.rules[k] = v ? { item: v } : {} })} />}</Field>}</div>)}</div>
      <Check label="The first Pokémon follows the player" hint="Needs a walking picture, which emerald-expansion Pokémon come with" checked={!!r.follow} onChange={(v) => set('Change rules', (d) => { d.rules.follow = v || undefined })} />
      <Check label="Offer to nickname new Pokémon" checked={r.nicknames !== false} onChange={(v) => set('Change rules', (d) => { d.rules.nicknames = v })} />
      <Check label="Play with friends" hint="Adds Friends to the menu, for trading and battling with someone on the same network or over the internet. An event step can open it too." checked={!r.noFriends} onChange={(v) => set('Change rules', (d) => { d.rules.noFriends = !v || undefined })} />
      <Check label="Has a Pokédex" checked={!r.noDex} onChange={(v) => set('Change rules', (d) => { d.rules.noDex = !v || undefined })} />
      {!r.noDex && <AfterSwitch label="The Pokédex comes after a story switch" value={r.dexAfter} onChange={(v) => set('Change rules', (d) => { d.rules.dexAfter = v })} />}
      {r.running && <AfterSwitch label="Running comes after a story switch" value={r.runAfter} onChange={(v) => set('Change rules', (d) => { d.rules.runAfter = v })} />}
      <div className="cols"><NumberField label="Shiny odds: 1 in" hint="0 turns shinies off" value={r.shinyOdds} max={65536} onChange={(v) => set('Change shiny odds', (d) => { d.rules.shinyOdds = v }, 'shiny')} /><NumberField label="Two wild Pokémon at once (%)" value={r.doubleWild ?? 0} max={100} onChange={(v) => set('Change double battles', (d) => { d.rules.doubleWild = v || undefined }, 'dw')} /><NumberField label="Money lost when beaten (%)" value={r.blackoutLoss} max={100} onChange={(v) => set('Change rules', (d) => { d.rules.blackoutLoss = v }, 'loss')} /></div></section>
    {!!p.badges?.length && <section><h2>Moves outside battle</h2><p className="hint">Which badge players need before each one works.</p>
      <div className="cols three">{FIELD_MOVES.map((m) => <Field key={m.id} label={m.name}>{(id) => <Picker id={id} label={m.name} value={r.fieldBadges?.[m.id] ?? ''} none="No badge" choices={p.badges!.map((b) => ({ id: b.id, name: b.name }))} onChange={(v) => set('Change rules', (d) => { d.rules.fieldBadges = { ...d.rules.fieldBadges, [m.id]: v || undefined } })} />}</Field>)}</div></section>}
    <section><h2>Credits</h2><p className="hint">Shown in the finished game. Please keep credit for art and music made by other people.{p.credits.some((c) => c.from) && ' Credits for library assets stay with the game.'}</p>
      {p.credits.slice(0, 40).map((c, i) => c.from ? <div className="fixedcredit" key={i}><strong>{c.what}</strong><small>{c.who}</small></div> : <div className="row credit" key={i}><input type="text" aria-label="What" value={c.what} onChange={(e) => set('Change credits', (d) => { d.credits[i].what = e.target.value }, 'credits')} /><input type="text" aria-label="Who" value={c.who} onChange={(e) => set('Change credits', (d) => { d.credits[i].who = e.target.value }, 'credits')} /><IconButton icon="x" label={`Remove credit for ${c.what}`} onClick={() => set('Remove credit', (d) => { d.credits.splice(i, 1) })} /></div>)}
      {p.credits.length > 40 && <p className="hint">And {p.credits.length - 40} more.</p>}
      <Button small icon="plus" onClick={() => set('Add credit', (d) => { d.credits.unshift({ what: '', who: '' }) })}>Add a credit</Button></section>
    {spot && <MapPoint plain title="Where does the game start?" value={studio().project.start} onClose={() => setSpot(false)} onPick={(at) => { set('Move the starting point', (d) => { Object.assign(d.start, at) }); setSpot(false) }} />}
  </main>
}

function AfterSwitch({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void }) {
  return <><Check label={label} checked={value !== undefined} onChange={(v) => onChange(v ? '' : undefined)} />{value !== undefined && <SwitchPicker value={value} onChange={onChange} />}</>
}
