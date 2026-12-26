/** What moves look like in battle: ready-made for every type, and changeable for a type or a single move. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { artFile } from '../engine/art'
import { Sound } from '../engine/audio'
import { animFor, animKey, EFFECTS, Effects, effectOf, framesOf, playAnim, SHAPES, type Body, type Stage } from '../engine/battle/anims'
import { builtinMoves } from '../engine/battle/dex'
import { Images } from '../engine/images'
import { typesOf, type AnimStep, type MoveAnim, type MoveCategory, type Project } from '../engine/project'
import { frameOf } from '../engine/ui'
import { soundChoices } from './lists'
import { ArtSlot } from './Look'
import { edit, studio, useProject, useStudio } from './store'
import { Button, Check, Field, IconButton, NumberField, Picker, SelectField, toast } from './ui'

const KINDS: { id: MoveCategory; name: string }[] = [{ id: 'Physical', name: 'Physical' }, { id: 'Special', name: 'Special' }, { id: 'Status', name: 'Status' }]
const SIDES = [{ id: 'user', name: 'The one using it' }, { id: 'target', name: 'The target' }] as const

export function Animations() {
  const p = useProject(), types = typesOf(p)
  const [type, setType] = useState('Fire'), [cat, setCat] = useState<MoveCategory>('Special'), [move, setMove] = useState('')
  const all = useMemo(() => [...Object.values(p.moves).map((m) => ({ id: m.id, name: m.name, type: m.type, category: m.category })), ...builtinMoves(p.rules.mechanics)], [p.moves, p.rules.mechanics])
  const one = all.find((m) => m.id === move), about = one ?? { id: '', type, category: cat }, key = one ? one.id : animKey(type, cat)
  const anim = animFor(p, { id: about.id, type: about.type, category: about.category as MoveCategory }), changed = !!p.anims?.[key]
  const own = Object.keys(p.anims ?? {}).filter((k) => !k.includes('/')).map((id) => all.find((m) => m.id === id)).filter((m) => !!m)
  const change = (label: string, fn: (a: MoveAnim) => void, k = '') => edit(label, (d) => { const t = (d.anims ??= {}); t[key] ??= structuredClone(anim); fn(t[key]) }, k && `anim:${key}:${k}`)
  const reset = () => { edit('Use the ready-made animation', (d) => { delete d.anims![key] }); toast('Back to the ready-made animation.', { undo: true }) }
  const set = (i: number, label: string, fn: (s: AnimStep) => void, k = '') => change(label, (a) => fn(a.steps[i]), k && `${i}:${k}`)
  const base = EFFECTS.map((e) => ({ id: e.id, name: e.name }))
  return <main className="page animpage">
    <h1>Animations</h1><p className="hint">Every move already has one, by its type. Change a whole type here, or choose one move to give it its own.</p>
    <div className="row wrap">{!one && <><SelectField label="Type" value={type} options={types} onChange={setType} /><SelectField label="Kind" value={cat} options={KINDS} onChange={setCat} /></>}
      <Field label="Just one move">{(id) => <Picker id={id} label="Just one move" value={move} none="All moves of a type" choices={() => all.map((m) => ({ id: m.id, name: m.name, note: `${m.type}${p.anims?.[m.id] ? ' · changed' : ''}` }))} onChange={setMove} />}</Field></div>
    {own.length > 0 && <div className="row wrap"><span className="hint">Moves with their own:</span>{own.map((m) => <Button key={m!.id} small aria-pressed={m!.id === move} onClick={() => setMove(m!.id)}>{m!.name}</Button>)}</div>}
    <div className="animlook"><Preview key={key} p={p} anim={anim} />
      <section><div className="row"><h2>{one ? one.name : `${types.find((t) => t.id === type)?.name ?? type}, ${cat.toLowerCase()}`}</h2><span className="spring" />{changed ? <Button small icon="undo" onClick={reset}>Use the ready-made one</Button> : <small className="hint">Ready-made. Changing anything makes it yours.</small>}</div>
        <ol className="steps">{anim.steps.map((s, i) => { const e = effectOf(s); return <li key={i} className={s.together ? 'with' : ''}>
          <div className="row"><SelectField label={`Step ${i + 1}`} value={s.do} options={base} onChange={(v) => set(i, 'Change step', (x) => { x.do = v; delete x.frames })} /><span className="spring" />
            <IconButton icon="up" label="Move earlier" disabled={!i} onClick={() => change('Move step', (a) => { const [x] = a.steps.splice(i, 1); a.steps.splice(i - 1, 0, x) })} /><IconButton icon="down" label="Move later" disabled={i === anim.steps.length - 1} onClick={() => change('Move step', (a) => { const [x] = a.steps.splice(i, 1); a.steps.splice(i + 1, 0, x) })} /><IconButton icon="trash" label="Remove step" onClick={() => change('Remove step', (a) => { a.steps.splice(i, 1) })} /></div>
          <div className="cols three">{e.where && <SelectField label="On" value={s.on ?? 'target'} options={SIDES} onChange={(v) => set(i, 'Change side', (x) => { x.on = v })} />}
            {e.shapes && <SelectField label="Made of" value={s.shape ?? 'dot'} options={SHAPES} onChange={(v) => set(i, 'Change shape', (x) => { x.shape = v })} />}
            {e.color && !(e.shapes && s.shape === 'picture') && <Field label="Colours">{(id) => <span className="row"><input id={id} type="color" aria-label="Main colour" value={s.color ?? '#ffffff'} onChange={(ev) => set(i, 'Change colour', (x) => { x.color = ev.target.value }, 'color')} />{s.do !== 'glow' && s.do !== 'flash' && <input type="color" aria-label="Lighter colour" value={s.light ?? '#ffffff'} onChange={(ev) => set(i, 'Change colour', (x) => { x.light = ev.target.value }, 'light')} />}</span>}</Field>}
            {(e.shapes || s.do === 'slash' || s.do === 'rings') && <NumberField label="How many" value={s.count ?? 10} min={1} max={60} onChange={(v) => set(i, 'Change number', (x) => { x.count = v }, 'count')} />}
            {!['wait', 'flash', 'glow'].includes(s.do) && <NumberField label="Size" value={s.size ?? 1} min={1} max={4} onChange={(v) => set(i, 'Change size', (x) => { x.size = v }, 'size')} />}
            <NumberField label="Lasts (seconds)" value={Math.round(framesOf(s) / 6) / 10} min={0.1} max={4} step={0.1} onChange={(v) => set(i, 'Change length', (x) => { x.frames = Math.round(v * 60) }, 'frames')} />
            <Field label="Sound">{(id) => <Picker id={id} label="Sound" value={s.sound ?? ''} none="None" choices={() => soundChoices(p)} onChange={(v) => set(i, 'Change sound', (x) => { x.sound = v || undefined })} />}</Field></div>
          {e.shapes && s.shape === 'picture' && <ArtSlot use="picture" label="Picture" value={s.image} size={40} onSet={(v) => set(i, 'Change picture', (x) => { x.image = v })} />}
          {s.do === 'throw' && <Check label="From the target back to the user" checked={!!s.back} onChange={(v) => set(i, 'Turn round', (x) => { x.back = v || undefined })} />}
          {i < anim.steps.length - 1 && <Check label="At the same time as the next step" checked={!!s.together} onChange={(v) => set(i, 'Change timing', (x) => { x.together = v || undefined })} />}</li> })}</ol>
        <Button small icon="plus" onClick={() => change('Add step', (a) => { const like = [...a.steps].reverse().find((x) => x.color); a.steps.push({ do: 'burst', on: 'target', shape: like?.shape ?? 'star', color: like?.color ?? '#f8d848', light: like?.light ?? '#ffffff', count: 10 }) })}>Add a step</Button></section></div>
  </main>
}

/** Two of the game's Pokémon, and the engine's own effects between them. */
function Preview({ p, anim }: { p: Project; anim: MoveAnim }) {
  const ref = useRef<HTMLCanvasElement>(null), rev = useStudio((s) => s.assetRev), images = useMemo(() => new Images(studio().assets), [rev]), sound = useRef<Sound | null>(null)
  const [turn, setTurn] = useState(0), [back, setBack] = useState(false), [loud, setLoud] = useState(false), pair = useMemo(() => { const l = Object.values(p.species).filter((s) => s.sprites.front && s.sprites.back); return [l[0], l[1] ?? l[0]] }, [p.species])
  useEffect(() => () => sound.current?.dispose(), [])
  useEffect(() => {
    let on = true, raf = 0
    const W = 240, H = 112, fx = new Effects(), you: Body = { dx: 0, dy: 0 }, foe: Body = { dx: 0, dy: 0 }, spots = { you: [65, 110], foe: [175, 64] } as const
    const st: Stage = { W, H, user: [...(back ? spots.foe : spots.you)], target: [...(back ? spots.you : spots.foe)], bodies: back ? { user: foe, target: you } : { user: you, target: foe }, play: (id) => sound.current?.play(id), picture: (id) => images.get(artFile(studio().project, id)) }
    const scratch = document.createElement('canvas')
    const draw = () => {
      const c = ref.current?.getContext('2d')
      if (!c) return
      c.imageSmoothingEnabled = false
      c.save()
      if (fx.shake) c.translate(Math.floor(performance.now() / 33) % 2 ? fx.shake : -fx.shake, 0)
      c.fillStyle = '#d4f0fc'; c.fillRect(-9, 0, W + 18, 47); c.fillStyle = '#a8d888'; c.fillRect(-9, 47, W + 18, 70)
      for (const [w, body, s] of [['foe', foe, pair[1]], ['you', you, pair[0]]] as const) {
        const path = s?.sprites[w === 'foe' ? 'front' : 'back'] ?? '', img = images.get(path), [x, y] = spots[w]
        c.fillStyle = '#88c068'; c.beginPath(); c.ellipse(x, y - 3, 46, 9, 0, 0, 7); c.fill()
        if (!img) continue
        const f = frameOf(img), px = Math.round(x + body.dx - f.w / 2), py = Math.round(y + body.dy - Math.min(f.h, images.baseline(path)))
        c.drawImage(img, 0, 0, f.w, f.h, px, py, f.w, f.h)
        if (body.tint) { scratch.width = f.w; scratch.height = f.h; const t = scratch.getContext('2d')!; t.drawImage(img, 0, 0, f.w, f.h, 0, 0, f.w, f.h); t.globalCompositeOperation = 'source-in'; t.fillStyle = body.tint.color; t.fillRect(0, 0, f.w, f.h); c.globalAlpha = body.tint.much; c.drawImage(scratch, px, py); c.globalAlpha = 1 }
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
      await images.all([pair[0]?.sprites.back, pair[1]?.sprites.front, ...anim.steps.map((s) => (s.shape === 'picture' ? artFile(studio().project, s.image) : ''))])
      draw()
      await playAnim(anim, st, fx, run); await run(40, () => {})
    })().catch(() => {})
    return () => { on = false; cancelAnimationFrame(raf) }
  }, [anim.steps, turn, back, images, pair])
  const again = () => { if (!sound.current) { sound.current = new Sound(studio().project, studio().assets); sound.current.unlock(); setLoud(true) } setTurn(turn + 1) }
  return <div className="stagecol"><div className="stage"><canvas ref={ref} width={240} height={112} role="img" aria-label="Preview of the animation" style={{ cursor: 'default' }} /></div>
    <div className="row"><Button look="primary" icon="play" onClick={again}>{loud ? 'Play again' : 'Play with sound'}</Button><Check label="Used by the opponent" checked={back} onChange={setBack} /></div></div>
}
