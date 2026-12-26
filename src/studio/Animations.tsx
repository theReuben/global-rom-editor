/** What moves look like in battle: ready-made for every type, and changeable for a type or a single move. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { artFile } from '../engine/art'
import { Sound } from '../engine/audio'
import { about as aboutMove, animFor, animKey, cast, castFiles, EFFECTS, Effects, effectOf, framesOf, naturalFrames, playAnim, SHAPES, type Body, type Cast, type Stage } from '../engine/battle/anims'
import { PLACE } from '../engine/battle/clips'
import { builtinMoves } from '../engine/battle/dex'
import { Images } from '../engine/images'
import { typesOf, type AnimStep, type MoveAnim, type MoveCategory, type Project } from '../engine/project'
import { frameOf } from '../engine/ui'
import { soundChoices } from './lists'
import { EXPANSION } from '../import/expansion'
import { outdated } from '../import/library'
import { AddFromLibrary } from './library/Library'
import { addToProject, loadPack, useLibrary, type Loaded } from './library/store'
import { ArtSlot } from './Look'
import { edit, studio, useProject, useStudio } from './store'
import { Button, Check, Field, IconButton, NumberField, Picker, SelectField, toast } from './ui'

const KINDS: { id: MoveCategory; name: string }[] = [{ id: 'Physical', name: 'Physical' }, { id: 'Special', name: 'Special' }, { id: 'Status', name: 'Status' }]
const SIDES = [{ id: 'user', name: 'The one using it' }, { id: 'target', name: 'The target' }] as const

/** The first library with recorded animations, opened only when there is one. */
function useClips(p: Project): { pack: Loaded | null; old: boolean } {
  const cards = useLibrary(), card = cards?.find((c) => c.clips), old = !!card && outdated(p, card), id = old ? undefined : card?.id, [x, setX] = useState<Loaded | null>(null)
  useEffect(() => { let on = true; if (id) loadPack(id).then((v) => on && setX(v), () => {}); return () => { on = false } }, [id])
  return { pack: id ? x : null, old }
}
const seconds = (n: number) => Math.round(n / 6) / 10

export function Animations({ first = '' }: { first?: string }) {
  const p = useProject(), types = typesOf(p)
  const [type, setType] = useState('Fire'), [cat, setCat] = useState<MoveCategory>('Special'), [move, setMove] = useState(first), { pack, old } = useClips(p), [adding, setAdding] = useState(false)
  const all = useMemo(() => [...Object.values(p.moves).map((m) => ({ id: m.id, name: m.name, type: m.type, category: m.category })), ...builtinMoves(p.rules.mechanics)], [p.moves, p.rules.mechanics])
  const one = all.find((m) => m.id === move), about = one ? aboutMove(p, one.id) : { id: '', type, category: cat }, key = one ? one.id : animKey(type, cat)
  const anim = animFor(p, about as Parameters<typeof animFor>[1]), changed = !!p.anims?.[key]
  const shown = useMemo(() => cast(p, anim, key), [p, anim, key]), waiting = pack ? Object.keys(pack.pack.clips ?? {}).filter((id) => !p.clips?.[id]).length : 0
  /** Brings a move's recording from the library the first time it's wanted. */
  const fetchClip = (id: string) => { if (!p.clips?.[id] && pack?.pack.clips?.[id]) addToProject(pack, { clips: [id] }) }
  const borrow = useMemo(() => () => all.map((m) => ({ id: m.id, name: m.name, note: `${m.type}${p.anims?.[m.id] ? ' · yours' : p.clips?.[m.id] || pack?.pack.clips?.[m.id] ? ' · original' : ''}` })), [all, p.anims, p.clips, pack])
  const lend = (id: string): AnimStep => ({ do: 'move', move: id })
  const own = Object.keys(p.anims ?? {}).filter((k) => !k.includes('/')).map((id) => all.find((m) => m.id === id)).filter((m) => !!m)
  const change = (label: string, fn: (a: MoveAnim) => void, k = '') => edit(label, (d) => { const t = (d.anims ??= {}); t[key] ??= structuredClone(anim); fn(t[key]) }, k && `anim:${key}:${k}`)
  const reset = () => { edit('Use the ready-made animation', (d) => { delete d.anims![key] }); toast('Back to how it was.', { undo: true }) }
  const set = (i: number, label: string, fn: (s: AnimStep) => void, k = '') => change(label, (a) => fn(a.steps[i]), k && `${i}:${k}`)
  const base = EFFECTS.map((e) => ({ id: e.id, name: e.name }))
  return <main className="page animpage">
    <h1>Animations</h1><p className="hint">Every move already has one, by its type. Change a whole type here, or choose one move to give it its own.</p>
    {old && <p className="notice"><span>Your library has the original move animations, but this game uses an older copy of it. Update the game first, and you can use them here.</span><Button small look="primary" onClick={() => setAdding(true)}>Review update</Button></p>}{adding && <AddFromLibrary kind="clips" id={EXPANSION} onClose={() => setAdding(false)} />}
    {waiting > 0 && <p className="notice"><span>Your library has {waiting} original move animations this game isn’t using. Added ones replace the ready-made look, but never anything you’ve changed.</span><Button small look="primary" onClick={() => { const r = addToProject(pack!, { clips: Object.keys(pack!.pack.clips!) }); toast(`${r.added} things added.`, { undo: true }) }}>Use them all</Button></p>}
    {Object.keys(p.clips ?? {}).length > 0 && <Check label="Unchanged moves use their original animation" hint="Otherwise they use the studio’s simpler ones" checked={!p.plainAnims} onChange={(v) => edit('Change animations', (d) => { if (v) delete d.plainAnims; else d.plainAnims = true })} />}
    <div className="row wrap">{!one && <><SelectField label="Type" value={type} options={types} onChange={setType} /><SelectField label="Kind" value={cat} options={KINDS} onChange={setCat} /></>}
      <Field label="Just one move">{(id) => <Picker id={id} label="Just one move" value={move} none="All moves of a type" choices={() => all.map((m) => ({ id: m.id, name: m.name, note: `${m.type}${p.anims?.[m.id] ? ' · changed' : ''}` }))} onChange={setMove} />}</Field></div>
    {own.length > 0 && <div className="row wrap"><span className="hint">Moves with their own:</span>{own.map((m) => <Button key={m!.id} small aria-pressed={m!.id === move} onClick={() => setMove(m!.id)}>{m!.name}</Button>)}</div>}
    <div className="animlook"><Preview key={key} p={p} anim={shown} />
      <section><div className="row"><h2>{one ? one.name : `${types.find((t) => t.id === type)?.name ?? type}, ${cat.toLowerCase()}`}</h2><span className="spring" />{!changed && <small className="hint">{shown.steps[0]?.clip ? 'The original.' : 'Ready-made.'} Changing anything makes it yours.</small>}{changed && <Button small icon="undo" onClick={reset}>Undo all changes</Button>}{anim.steps.length > 0 && <Button small title="Removes every step, so you can build your own" onClick={() => change('Start empty', (a) => { a.steps = [] })}>Start empty</Button>}</div>
        {!anim.steps.length && <p className="hint">Nothing happens yet. Add another move’s animation, or an effect, and build it up from there.</p>}
        <ol className="steps">{anim.steps.map((s, i) => { const e = effectOf(s); return <li key={i} className={s.together ? 'with' : ''}>
          <div className="row"><SelectField label={`Step ${i + 1}`} value={s.do} options={base} onChange={(v) => set(i, 'Change step', (x) => { x.do = v; delete x.frames; if (v === 'move') x.move ??= one ? one.id : 'tackle' })} /><span className="spring" />
            <IconButton icon="up" label="Move earlier" disabled={!i} onClick={() => change('Move step', (a) => { const [x] = a.steps.splice(i, 1); a.steps.splice(i - 1, 0, x) })} /><IconButton icon="down" label="Move later" disabled={i === anim.steps.length - 1} onClick={() => change('Move step', (a) => { const [x] = a.steps.splice(i, 1); a.steps.splice(i + 1, 0, x) })} /><IconButton icon="trash" label="Remove step" onClick={() => change('Remove step', (a) => { a.steps.splice(i, 1) })} /></div>
          {s.do === 'move' && <Borrowed s={s} c={shown.steps[i]} choices={borrow} pick={(v) => { fetchClip(v); set(i, 'Change animation', (x) => { x.move = v; delete x.from; delete x.to; delete x.frames; delete x.tones; delete x.hide }) }} set={(l, fn, k) => set(i, l, fn, k)}
            split={(at) => change('Split step', (a) => { const x = a.steps[i], c = shown.steps[i], from = x.from ?? 0, to = x.to ?? c.clip!.frames, k = framesOf(c) / naturalFrames(c), half = (f: number, t: number, more: Partial<AnimStep>) => ({ ...x, from: f, to: t, ...(x.frames ? { frames: Math.max(1, Math.round((t - f) * k)) } : {}), ...more }); a.steps.splice(i, 1, half(from, at, { together: undefined }), half(at, to, { sound: undefined })) })}
            open={() => change('Break into steps', (a) => { const l = structuredClone(shown.steps[i].inner!.steps).map(({ clip: _, inner: __, ...x }) => x as AnimStep); if (l.length) { l[l.length - 1].together = s.together; if (s.sound) l[0].sound ??= s.sound }; a.steps.splice(i, 1, ...l) })} />}
          <div className="cols three">{e.where && <SelectField label="On" value={s.on ?? 'target'} options={SIDES} onChange={(v) => set(i, 'Change side', (x) => { x.on = v })} />}
            {e.shapes && <SelectField label="Made of" value={s.shape ?? 'dot'} options={SHAPES} onChange={(v) => set(i, 'Change shape', (x) => { x.shape = v })} />}
            {e.color && !(e.shapes && s.shape === 'picture') && <Field label="Colours">{(id) => <span className="row"><input id={id} type="color" aria-label="Main colour" value={s.color ?? '#ffffff'} onChange={(ev) => set(i, 'Change colour', (x) => { x.color = ev.target.value }, 'color')} />{s.do !== 'glow' && s.do !== 'flash' && <input type="color" aria-label="Lighter colour" value={s.light ?? '#ffffff'} onChange={(ev) => set(i, 'Change colour', (x) => { x.light = ev.target.value }, 'light')} />}</span>}</Field>}
            {(e.shapes || s.do === 'slash' || s.do === 'rings') && <NumberField label="How many" value={s.count ?? 10} min={1} max={60} onChange={(v) => set(i, 'Change number', (x) => { x.count = v }, 'count')} />}
            {!['wait', 'flash', 'glow', 'move'].includes(s.do) && <NumberField label="Size" value={s.size ?? 1} min={1} max={4} onChange={(v) => set(i, 'Change size', (x) => { x.size = v }, 'size')} />}
            <NumberField label="Lasts (seconds)" value={seconds(framesOf(shown.steps[i] ?? s))} min={0.1} max={s.do === 'move' ? 25 : 4} step={0.1} onChange={(v) => set(i, 'Change length', (x) => { x.frames = Math.round(v * 60) }, 'frames')} />
            <Field label={s.do === 'move' ? 'Extra sound' : 'Sound'}>{(id) => <Picker id={id} label="Sound" value={s.sound ?? ''} none="None" choices={() => soundChoices(p)} onChange={(v) => set(i, 'Change sound', (x) => { x.sound = v || undefined })} />}</Field></div>
          {e.shapes && s.shape === 'picture' && <ArtSlot use="picture" label="Picture" value={s.image} size={40} onSet={(v) => set(i, 'Change picture', (x) => { x.image = v })} />}
          {s.do === 'throw' && <Check label="From the target back to the user" checked={!!s.back} onChange={(v) => set(i, 'Turn round', (x) => { x.back = v || undefined })} />}
          {i < anim.steps.length - 1 && <Check label="At the same time as the next step" checked={!!s.together} onChange={(v) => set(i, 'Change timing', (x) => { x.together = v || undefined })} />}</li> })}</ol>
        <div className="row wrap addrow"><Picker label="Add a move’s animation" value="" empty="Add a move’s animation…" choices={borrow} onChange={(v) => { fetchClip(v); change('Add animation', (a) => { a.steps.push(lend(v)) }) }} /><Button small icon="plus" onClick={() => change('Add step', (a) => { const like = [...a.steps].reverse().find((x) => x.color); a.steps.push({ do: 'burst', on: 'target', shape: like?.shape ?? 'star', color: like?.color ?? '#f8d848', light: like?.light ?? '#ffffff', count: 10 }) })}>Add an effect</Button></div></section></div>
  </main>
}

/** The part of a step that's another move's animation. */
function Borrowed({ s, c, choices, pick, set, split, open }: { s: AnimStep; c: Cast; choices: () => { id: string; name: string; note?: string }[]; pick: (id: string) => void; set: (label: string, fn: (s: AnimStep) => void, key?: string) => void; split: (at: number) => void; open: () => void }) {
  const clip = c?.clip, end = clip?.frames ?? 0, from = s.from ?? 0, to = s.to ?? end
  const parts = clip ? [...new Set(clip.pics.map((x) => x.name))].concat(clip.backs.length ? [PLACE] : []) : []
  const colour = (label: string, value: string | undefined, on: (v: string | undefined) => void) => <span className="row">{value ? <><input type="color" aria-label={label} value={value} onChange={(e) => on(e.target.value)} /><IconButton icon="undo" label={`${label}: back to its own`} onClick={() => on(undefined)} /></> : <Button small aria-label={`${label}: change`} onClick={() => on('#4888f0')}>Its own</Button>}</span>
  /** A new stretch of it, at the speed it had. */
  const trim = (f: number, t: number) => set('Trim', (x) => { const k = x.frames ? x.frames / Math.max(1, to - from) : 0; if (f <= 0) delete x.from; else x.from = f; if (t >= end) delete x.to; else x.to = t; if (k) x.frames = Math.max(1, Math.round((t - f) * k)) }, 'trim')
  return <>
    <div className="cols three"><Field label="Whose">{(id) => <Picker id={id} label="Whose animation" value={s.move ?? ''} choices={choices} onChange={pick} />}</Field>
      <Field label="Colour">{() => colour('Colour', s.color, (v) => set('Change colour', (x) => { if (v) x.color = v; else delete x.color }, 'color'))}</Field>
      <NumberField label="Size" value={s.size ?? 1} min={0.25} max={4} step={0.25} onChange={(v) => set('Change size', (x) => { x.size = v }, 'size')} />
      {clip && <><NumberField label="Start at (seconds)" value={seconds(from)} min={0} max={Math.max(0, seconds(to) - 0.1)} step={0.1} onChange={(v) => trim(Math.min(to - 1, Math.round(v * 60)), to)} /><NumberField label="Stop at (seconds)" value={seconds(to)} min={seconds(from) + 0.1} max={seconds(end)} step={0.1} onChange={(v) => trim(from, v >= seconds(end) ? end : Math.max(from + 1, Math.round(v * 60)))} /></>}</div>
    {parts.length > 0 && <details><summary>Its {parts.length === 1 ? 'picture' : `${parts.length} pictures`}</summary>{parts.map((n) => <div key={n} className="row"><Check label={n} checked={!s.hide?.includes(n)} onChange={(v) => set(v ? 'Show picture' : 'Hide picture', (x) => { const l = (x.hide ?? []).filter((y) => y !== n); if (!v) l.push(n); if (l.length) x.hide = l; else delete x.hide })} /><span className="spring" />{colour(`Colour of ${n}`, s.tones?.[n], (v) => set('Change colour', (x) => { const t = { ...x.tones }; if (v) t[n] = v; else delete t[n]; if (Object.keys(t).length) x.tones = t; else delete x.tones }, `tone${n}`))}</div>)}</details>}
    <div className="row wrap"><Check label="The other way round" checked={!!s.back} onChange={(v) => set('Turn round', (x) => { x.back = v || undefined })} /><Check label="Without its sounds" checked={!!s.quiet} onChange={(v) => set('Change sound', (x) => { x.quiet = v || undefined })} /><Check label="Pokémon stay still" checked={!!s.still} onChange={(v) => set('Change movement', (x) => { x.still = v || undefined })} />
      {clip && to - from > 12 && <Button small title="So another step can go in between" onClick={() => split(Math.round((from + to) / 2))}>Split in two</Button>}{c?.inner && <Button small title="To change each part of it" onClick={open}>Break into steps</Button>}</div>
  </>
}

/** Two of the game's Pokémon, and the engine's own effects between them. */
function Preview({ p, anim }: { p: Project; anim: { steps: Cast[] } }) {
  const ref = useRef<HTMLCanvasElement>(null), rev = useStudio((s) => s.assetRev), images = useMemo(() => new Images(studio().assets), [rev]), sound = useRef<Sound | null>(null)
  const [turn, setTurn] = useState(0), [back, setBack] = useState(false), [loud, setLoud] = useState(false), pair = useMemo(() => { const l = Object.values(p.species).filter((s) => s.sprites.front && s.sprites.back); return [l[0], l[1] ?? l[0]] }, [p.species])
  useEffect(() => () => sound.current?.dispose(), [])
  useEffect(() => {
    let on = true, raf = 0
    const W = 240, H = 112, fx = new Effects(), you: Body = { dx: 0, dy: 0 }, foe: Body = { dx: 0, dy: 0 }, spots = { you: [65, 110], foe: [175, 64] } as const
    const st: Stage = { W, H, user: [...(back ? spots.foe : spots.you)], target: [...(back ? spots.you : spots.foe)], bodies: back ? { user: foe, target: you } : { user: you, target: foe }, play: (id) => sound.current?.play(id), picture: (id) => images.get(artFile(studio().project, id)), tape: (f) => studio().assets.get(f) ?? null, sheet: (f) => images.get(f), twin: (c, w) => body(c, (w === 'user') === back ? 'foe' : 'you', 0, 0), cry: () => {} }
    const scratch = document.createElement('canvas')
    /** One of them, about its middle. */
    function body(c: CanvasRenderingContext2D, w: 'you' | 'foe', x: number, y: number, tint?: Body['tint']) {
      const s = pair[w === 'foe' ? 1 : 0], path = s?.sprites[w === 'foe' ? 'front' : 'back'] ?? '', img = images.get(path)
      if (!img) return
      const f = frameOf(img), px = Math.round(x - f.w / 2), py = Math.round(y + 32 - Math.min(f.h, images.baseline(path)))
      c.drawImage(img, 0, 0, f.w, f.h, px, py, f.w, f.h)
      if (tint) { scratch.width = f.w; scratch.height = f.h; const t = scratch.getContext('2d')!; t.drawImage(img, 0, 0, f.w, f.h, 0, 0, f.w, f.h); t.globalCompositeOperation = 'source-in'; t.fillStyle = tint.color; t.fillRect(0, 0, f.w, f.h); c.save(); c.globalAlpha *= tint.much; c.drawImage(scratch, px, py); c.restore() }
    }
    const draw = () => {
      const c = ref.current?.getContext('2d')
      if (!c) return
      c.imageSmoothingEnabled = false
      c.save()
      if (fx.shake) c.translate(Math.floor(performance.now() / 33) % 2 ? fx.shake : -fx.shake, 0)
      c.fillStyle = '#d4f0fc'; c.fillRect(-9, 0, W + 18, 47); c.fillStyle = '#a8d888'; c.fillRect(-9, 47, W + 18, 70)
      for (const [x, y] of [spots.foe, spots.you]) { c.fillStyle = '#88c068'; c.beginPath(); c.ellipse(x, y - 3, 46, 9, 0, 0, 7); c.fill() }
      fx.under(c, 2)
      for (const [w, b] of [['foe', foe], ['you', you]] as const) {
        const [x, y] = spots[w], pose = b.pose
        if (w === 'you') fx.under(c, 1)
        if (pose && (!pose.m || !pose.alpha)) continue
        c.save(); c.translate(Math.round(x + b.dx), Math.round(y + b.dy) - 32)
        if (pose) { c.transform(...pose.m!, 0, 0); c.globalAlpha = pose.alpha }
        body(c, w, 0, 0, b.tint); c.restore()
      }
      fx.draw(c, st)
      c.restore()
    }
    // One step of the engine every sixtieth of a second, whatever the screen does.
    const run = (n: number, f: (k: number) => void) => new Promise<void>((done, stop) => {
      let i = 0, last = performance.now()
      const go = (now: number) => { if (!on) return stop(new Error('stopped')); for (; now - last >= 1000 / 60 - 1 && i < n; last += 1000 / 60) { f(++i / n); draw() } if (i >= n) done(); else raf = requestAnimationFrame(go) }
      raf = requestAnimationFrame(go)
    })
    void (async () => {
      await images.all([pair[0]?.sprites.back, pair[1]?.sprites.front, ...castFiles(anim), ...anim.steps.map((s) => (s.shape === 'picture' ? artFile(studio().project, s.image) : ''))])
      draw()
      await playAnim(anim, st, fx, run); await run(40, () => {})
    })().catch(() => {})
    return () => { on = false; cancelAnimationFrame(raf) }
  }, [JSON.stringify(anim.steps), turn, back, images, pair])
  const again = () => { if (!sound.current) { sound.current = new Sound(studio().project, studio().assets); sound.current.unlock(); setLoud(true) } setTurn(turn + 1) }
  return <div className="stagecol"><div className="stage"><canvas ref={ref} width={240} height={112} role="img" aria-label="Preview of the animation" style={{ cursor: 'default' }} /></div>
    <div className="row"><Button look="primary" icon="play" onClick={again}>{loud ? 'Play again' : 'Play with sound'}</Button><Check label="Used by the opponent" checked={back} onChange={setBack} /></div></div>
}
