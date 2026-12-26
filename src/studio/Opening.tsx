/** Makes the scene that plays before the title: shots on a strip, pictures dragged where they should start and end. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { builtinTempo, Sound } from '../engine/audio'
import { Images } from '../engine/images'
import { wear } from '../engine/art'
import { dress, frameOf } from '../engine/ui'
import { drawShot, exampleOpening, fitOf, layerFile, MOTIONS, openingFiles, openingLength, pose, poseAt, shotAt } from '../engine/opening'
import { freshId, VIEWS, type Opening, type OpeningLayer, type OpeningPose, type OpeningShot } from '../engine/project'
import { tempoOf } from '../engine/song'
import { ArtSlot } from './Look'
import { musicChoices, soundChoices, speciesChoices } from './lists'
import { edit, image, sealHistory, setFocus, studio, useProject, useStudio } from './store'
import { addArt } from './Look'
import { Button, Check, Field, Icon, IconButton, NumberField, Picker, SelectField, TextField, toast, useDrop } from './ui'

const FADES = [{ id: 'cut', name: 'Straight cut' }, { id: 'black', name: 'Fade with black' }, { id: 'white', name: 'Fade with white' }] as const
const secs = (n: number) => `${Math.round(n * 10) / 10}s`
const ids = (l: { id: string }[]) => new Set(l.map((x) => x.id))

export function OpeningSection() {
  const p = useProject(), o = p.opening, n = o?.shots.length ?? 0
  const begin = () => { edit('Add opening scene', (d) => { d.opening = exampleOpening(d) }); setFocus('story', 'opening:') }
  return <section><h2>Opening scene</h2><p className="hint">Moving pictures and music that play before the title screen. Players can skip it.</p>
    {n ? <ul className="notes"><li><button type="button" className="link" onClick={() => setFocus('story', 'opening:')}>Opening scene</button><small>{n} {n === 1 ? 'shot' : 'shots'} · {secs(openingLength(o!))}</small></li></ul>
      : <Button small icon="plus" onClick={begin}>Make an opening scene</Button>}</section>
}

export function OpeningPage() {
  const p = useProject(), o = p.opening, rev = useStudio((s) => s.assetRev), view = VIEWS[p.view]
  const canvas = useRef<HTMLCanvasElement>(null), t = useRef(0), sound = useRef<Sound | null>(null), images = useMemo(() => new Images(studio().assets), [rev])
  const [playing, setPlaying] = useState(false), [now, setNow] = useState(0), [shotId, setShotId] = useState(o?.shots[0]?.id ?? ''), [layerId, setLayerId] = useState(''), [end, setEnd] = useState<'from' | 'to'>('to')
  const index = Math.max(0, o?.shots.findIndex((s) => s.id === shotId) ?? 0), shot = o?.shots[index], layer = shot?.layers.find((l) => l.id === layerId)
  const startOf = (i: number) => o!.shots.slice(0, i).reduce((n, s) => n + s.seconds, 0)
  const set = (label: string, fn: (o: Opening) => void, key = '') => edit(label, (d) => { if (d.opening) fn(d.opening) }, key && `opening:${key}`)
  const setShot = (label: string, fn: (s: OpeningShot) => void, key = '') => set(label, (x) => fn(x.shots[index]), key && `${shot!.id}:${key}`)
  const setLayer = (label: string, fn: (l: OpeningLayer) => void, key = '') => setShot(label, (s) => { const l = s.layers.find((x) => x.id === layerId); if (l) fn(l) }, key && `${layerId}:${key}`)

  /* Drawing: the engine's own, so this is what players see */
  const paint = (bare: boolean) => {
    const c = canvas.current?.getContext('2d'), x = o && shotAt(o, t.current)
    if (!c || !o) return
    c.imageSmoothingEnabled = false
    if (!x) { c.fillStyle = '#000'; c.fillRect(0, 0, view.w, view.h); return }
    // Standing still, the picture being placed shows where it starts or ends, without fades over it.
    drawShot(c, view.w, view.h, p, images, bare && layer && x.shot.id === shot?.id ? { ...x.shot, start: 'cut', end: 'cut', layers: x.shot.layers.map((l) => (l.id === layerId ? { ...l, from: l[end], to: l[end] } : l)) } : bare ? { ...x.shot, start: 'cut', end: 'cut' } : x.shot, x.at)
    const b = bare && layer && box(layer)
    if (b) { c.strokeStyle = '#fff'; c.setLineDash([3, 3]); c.strokeRect(b.x - 0.5, b.y - 0.5, b.w + 1, b.h + 1); c.strokeStyle = '#000'; c.lineDashOffset = 3; c.strokeRect(b.x - 0.5, b.y - 0.5, b.w + 1, b.h + 1); c.setLineDash([]); c.lineDashOffset = 0 }
  }
  const box = (l: OpeningLayer, q: OpeningPose = l[end]) => {
    const img = image(layerFile(p, l))
    if (!img) return null
    const f = l.species ? frameOf(img) : { w: img.width, h: img.height }, k = (fitOf(l, f.w, f.h, view.w, view.h) * q.size) / 100, w = f.w * k, h = f.h * k
    return { x: Math.round((q.x / 100) * view.w - w / 2), y: Math.round((q.y / 100) * view.h - h / 2), w: Math.round(w), h: Math.round(h) }
  }
  useEffect(() => {
    let on = true
    void Promise.all([wear(p, images, studio().assets), images.all(o ? openingFiles(p, o) : [])]).then(() => { if (on && !playing) paint(true) })
    return () => { on = false }
  })
  useEffect(() => () => dress(studio()?.project.look), [])
  useEffect(() => {
    if (!playing || !o) return
    const s = (sound.current = new Sound(p, studio().assets)), all = openingLength(o), from = t.current
    let raf = 0, last = -1
    s.unlock()
    // Songs always start at their beginning, so only a scene played from the start has music.
    if (from < 0.05) s.music(o.music)
    const began = performance.now()
    const step = () => {
      t.current = from + (performance.now() - began) / 1000
      if (t.current >= all) { t.current = 0; setNow(0); setPlaying(false); return }
      const x = shotAt(o, t.current)
      if (x && x.index !== last) { last = x.index; if (x.shot.sound && (x.at < 0.1)) s.play(x.shot.sound) }
      paint(false); setNow(t.current)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf); s.dispose() }
  }, [playing])
  const seek = (v: number) => { t.current = v; setNow(v); setPlaying(false) }
  const chooseShot = (id: string) => { const i = o!.shots.findIndex((s) => s.id === id); setShotId(id); setLayerId(''); seek(startOf(i) + o!.shots[i].seconds / 2) }
  const chooseLayer = (id: string, at: 'from' | 'to' = 'to') => { setLayerId(id); setEnd(at); seek(startOf(index) + (at === 'from' ? 0 : Math.max(0, shot!.seconds - 0.01))) }

  /* Moving pictures about on the screen itself */
  const grab = useRef<{ x: number; y: number; id: string; at: 'from' | 'to'; was: OpeningPose } | null>(null)
  const spot = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * view.w, y: ((e.clientY - r.top) / r.height) * view.h } }
  const down = (e: React.PointerEvent) => {
    if (!shot) return
    setPlaying(false)
    const s = spot(e), at = Math.max(0, t.current - startOf(index))
    const hit = [...shot.layers].reverse().find((l) => { const b = box(l, l.id === layerId ? l[end] : poseAt(l, at, shot.seconds)); return b && (l.repeat || (s.x >= b.x && s.x < b.x + b.w)) && s.y >= b.y && s.y < b.y + b.h })
    if (!hit) return setLayerId('')
    if (hit.id !== layerId) chooseLayer(hit.id)
    const which = hit.id === layerId ? end : 'to'
    e.currentTarget.setPointerCapture(e.pointerId)
    grab.current = { ...s, id: hit.id, at: which, was: { ...hit[which] } }
  }
  const drag = (e: React.PointerEvent) => {
    const g = grab.current
    if (!g) return
    const s = spot(e), x = g.was.x + ((s.x - g.x) / view.w) * 100, y = g.was.y + ((s.y - g.y) / view.h) * 100
    if (Math.hypot(s.x - g.x, s.y - g.y) < 1) return
    // Catches on the middle, where things usually go.
    const near = (v: number) => (Math.abs(v - 50) < 1.5 ? 50 : Math.round(v * 10) / 10)
    setShot('Move picture', (d) => { const l = d.layers.find((q) => q.id === g.id); if (l) { l[g.at].x = near(x); l[g.at].y = near(y) } }, `drag:${g.id}:${g.at}`)
  }
  const drop = () => { if (grab.current) { grab.current = null; sealHistory() } }
  const nudge = (e: React.KeyboardEvent) => {
    if (!layer) return
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (d) { e.preventDefault(); setLayer('Move picture', (l) => { l[end].x += d[0]; l[end].y += d[1] }, `nudge:${end}`) }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeLayer() }
  }

  const addLayer = (x: Partial<OpeningLayer>, label: string) => {
    const id = freshId(ids(shot!.layers), 'layer')
    setShot(label, (s) => { s.layers.push({ id, from: pose(), to: pose(), ...x }) })
    chooseLayer(id)
  }
  const removeLayer = () => { setShot('Remove picture', (s) => { s.layers = s.layers.filter((l) => l.id !== layerId) }); setLayerId('') }
  const { over, props } = useDrop((f) => void (async () => { for (const x of f) try { const id = await addArt('picture', x), a = studio().project.art![id], b = await images.load(a.file); addLayer({ image: id, fill: !!b && b.width >= 160 }, 'Add picture') } catch (e) { toast((e as Error).message, { tone: 'error' }) } })())

  /* Lining up with the music */
  const tempo = useMemo(() => { if (!o) return 0; const src = p.audio[o.music]?.src ?? '', b = src.endsWith('.song') && studio().assets.get(src); try { return b ? tempoOf(JSON.parse(new TextDecoder().decode(b))) : builtinTempo(o.music) } catch { return 0 } }, [o?.music, p.audio, rev])
  const bpm = o?.bpm ?? tempo, beat = bpm ? 60 / bpm : 0
  const snap = (n: number) => Math.max(0.2, beat ? Math.max(1, Math.round(n / beat)) * beat : Math.round(n * 10) / 10)
  const taps = useRef<number[]>([])
  const tap = () => {
    const at = performance.now(), l = taps.current = [...taps.current.filter((x) => at - x < 4000), at].slice(-9)
    if (l.length < 4) return
    const v = Math.round(60000 / ((l[l.length - 1] - l[0]) / (l.length - 1)))
    if (v >= 40 && v <= 260) set('Change tempo', (d) => { d.bpm = v }, 'bpm')
  }
  const strip = useRef<HTMLDivElement>(null), pull = useRef<{ x: number; was: number; per: number; i: number } | null>(null)

  if (!o || !shot) return null
  const all = openingLength(o)
  return <main className="page story openingpage">
    <button type="button" className="back" onClick={() => setFocus('story', '')}><Icon name="left" size={15} />Story</button>
    <header className="entryhead"><h1>Opening scene</h1><span className="spring" /><Button small look="danger" icon="trash" onClick={() => { edit('Delete opening scene', (d) => { delete d.opening }); setFocus('story', ''); toast('Opening scene deleted.', { undo: true }) }}>Delete</Button></header>
    <div className="openingcols"><div className="stagecol">
      <div className={`stage ${over ? 'over' : ''}`} {...props}><canvas ref={canvas} width={view.w} height={view.h} tabIndex={0} aria-label={layer ? 'Scene. Arrow keys move the chosen picture.' : 'Scene. Choose a picture to move it.'} onPointerDown={down} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} onKeyDown={nudge} /></div>
      <div className="row transport"><Button look="primary" icon={playing ? 'stop' : 'play'} onClick={() => { if (!playing && now > 0) { t.current = 0; setNow(0) } setPlaying(!playing) }}>{playing ? 'Stop' : 'Play'}</Button><input type="range" aria-label="Moment" min={0} max={all} step={0.01} value={Math.min(now, all)} onChange={(e) => { const v = Number(e.target.value), x = shotAt(o, v); if (x && x.shot.id !== shotId) { setShotId(x.shot.id); setLayerId('') } seek(v) }} /><output>{secs(now)} / {secs(all)}</output></div>
      <div className="strip" ref={strip} role="group" aria-label="Shots">{o.shots.map((s, i) => <div key={s.id} className={`shot ${i === index ? 'on' : ''}`} style={{ flexGrow: s.seconds, ...(beat ? { backgroundImage: 'linear-gradient(90deg, var(--line) 1px, transparent 1px)', backgroundSize: `${(beat / s.seconds) * 100}% 100%` } : {}) }}>
        <button type="button" aria-pressed={i === index} onClick={() => chooseShot(s.id)}><strong>{i + 1}</strong><small>{secs(s.seconds)}</small></button>
        <span className="edge" title="Drag to change how long this lasts" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pull.current = { x: e.clientX, was: s.seconds, per: all / strip.current!.clientWidth, i } }} onPointerMove={(e) => { const g = pull.current; if (g) { const v = Math.min(60, snap(g.was + (e.clientX - g.x) * g.per)); if (Math.abs(v - s.seconds) > 0.01) set('Change length', (d) => { d.shots[g.i].seconds = v }, `len:${s.id}`) } }} onPointerUp={() => { pull.current = null; sealHistory() }} /></div>)}
        <IconButton icon="plus" label="Add a shot" onClick={() => { const id = freshId(ids(o.shots), 'shot'); set('Add shot', (d) => { d.shots.splice(index + 1, 0, { id, seconds: snap(3), color: shot.color, layers: [], start: 'cut', end: 'cut' }) }); setShotId(id); setLayerId(''); seek(startOf(index + 1) + 0.1) }} /></div>
      <div className="cols three"><Field label="Music">{(id) => <Picker id={id} label="Music" value={o.music} none="No music" choices={() => musicChoices(p)} onChange={(v) => set('Change music', (d) => { d.music = v; delete d.bpm })} />}</Field>
        <NumberField label="Beats a minute" value={Math.round(bpm)} min={0} max={260} hint={tempo && !o.bpm ? 'Read from the song. Shots snap to the beat.' : beat ? 'Shots snap to the beat.' : 'Shots will snap to the beat.'} onChange={(v) => set('Change tempo', (d) => { d.bpm = v }, 'bpm')} />
        <Field label="Or tap along">{(id) => <Button id={id} onClick={tap}>Tap on each beat</Button>}</Field></div>
    </div>
    <div className="sidecol">
      <section><div className="row"><h2>Shot {index + 1}</h2><span className="spring" /><IconButton icon="left" label="Move shot earlier" disabled={!index} onClick={() => set('Move shot', (d) => { const [x] = d.shots.splice(index, 1); d.shots.splice(index - 1, 0, x) })} /><IconButton icon="right" label="Move shot later" disabled={index === o.shots.length - 1} onClick={() => set('Move shot', (d) => { const [x] = d.shots.splice(index, 1); d.shots.splice(index + 1, 0, x) })} /><IconButton icon="copy" label="Duplicate shot" onClick={() => { const id = freshId(ids(o.shots), 'shot'); set('Duplicate shot', (d) => { d.shots.splice(index + 1, 0, { ...structuredClone(o.shots[index]), id }) }); setShotId(id) }} /><IconButton icon="trash" label="Delete shot" disabled={o.shots.length < 2} onClick={() => { set('Delete shot', (d) => { d.shots.splice(index, 1) }); chooseShot(o.shots[index ? index - 1 : 1].id) }} /></div>
        <div className="cols"><NumberField label="Seconds" value={Math.round(shot.seconds * 100) / 100} min={0.2} max={60} step={0.1} onChange={(v) => setShot('Change length', (s) => { s.seconds = v }, 'len')} /><Field label="Background">{(id) => <input id={id} type="color" value={shot.color} onChange={(e) => setShot('Change colour', (s) => { s.color = e.target.value }, 'color')} />}</Field>
          <SelectField label="Begins with" value={shot.start} options={FADES} onChange={(v) => setShot('Change start', (s) => { s.start = v })} /><SelectField label="Ends with" value={shot.end} options={FADES} onChange={(v) => setShot('Change end', (s) => { s.end = v })} /></div>
        <TextField label="Words" multiline value={shot.text ?? ''} hint="{title} and {author} fill themselves in." onChange={(v) => setShot('Change words', (s) => { if (v) s.text = v; else delete s.text }, 'text')} />
        {shot.text && <div className="cols"><SelectField label="Where" value={shot.textAt ?? 'bottom'} options={[{ id: 'top', name: 'Top' }, { id: 'middle', name: 'Middle' }, { id: 'bottom', name: 'Bottom' }]} onChange={(v) => setShot('Move words', (s) => { s.textAt = v })} /><Check label="Large" checked={!!shot.big} onChange={(v) => setShot('Change size', (s) => { s.big = v || undefined })} /></div>}
        <Field label="Sound">{(id) => <Picker id={id} label="Sound" value={shot.sound ?? ''} none="None" choices={() => soundChoices(p)} onChange={(v) => setShot('Change sound', (s) => { s.sound = v || undefined })} />}</Field></section>
      <section><h2>Pictures</h2><p className="hint">Those lower in the list are in front. Drag them about on the scene.</p>
        {shot.layers.length > 0 && <ul className="layers">{shot.layers.map((l, i) => <li key={l.id} className={l.id === layerId ? 'on' : ''}><button type="button" aria-pressed={l.id === layerId} onClick={() => (l.id === layerId ? setLayerId('') : chooseLayer(l.id))}>{l.species ? p.species[l.species]?.name ?? 'Missing Pokémon' : p.art?.[l.image ?? '']?.name ?? 'Choose a picture'}</button><IconButton icon="up" label="Move behind" disabled={!i} onClick={() => setShot('Reorder pictures', (s) => { const [x] = s.layers.splice(i, 1); s.layers.splice(i - 1, 0, x) })} /></li>)}</ul>}
        <div className="row"><Button small icon="image" onClick={() => addLayer({}, 'Add picture')}>Add a picture</Button><Picker label="Add a Pokémon" value="" empty="Add a Pokémon…" choices={() => speciesChoices(p)} onChange={(species) => addLayer({ species }, 'Add Pokémon')} /></div></section>
      {layer && <section><div className="row"><h2>This picture</h2><span className="spring" /><IconButton icon="trash" label="Remove picture" onClick={removeLayer} /></div>
        {!layer.species && <ArtSlot use="picture" label="Picture" value={layer.image} size={64} onSet={(v) => { const a = p.art?.[v ?? ''] ?? studio().project.art?.[v ?? '']; void images.load(a?.file ?? '').then((b) => setLayer('Change picture', (l) => { l.image = v; if (b && b.width >= 160) l.fill = true })) }} />}
        <Picker label="Movement" value="" empty="Choose a movement…" choices={MOTIONS.map((m) => ({ id: m.id, name: m.name }))} onChange={(v) => setLayer('Change movement', (l) => { Object.assign(l, MOTIONS.find((m) => m.id === v)!.set(l)); if (v === 'scroll') l.repeat = true })} />
        <div className="switcher" role="group" aria-label="Which end to place">{(['from', 'to'] as const).map((k) => <button key={k} type="button" aria-pressed={end === k} onClick={() => chooseLayer(layer.id, k)}>{k === 'from' ? 'Where it starts' : 'Where it ends'}</button>)}</div>
        <div className="cols">{([['x', 'Across %', -200, 300], ['y', 'Down %', -200, 300], ['size', 'Size %', 1, 1000], ['show', 'Solid %', 0, 100]] as const).map(([k, name, min, max]) => <NumberField key={k} label={name} value={Math.round(layer[end][k] * 10) / 10} min={min} max={max} onChange={(v) => setLayer('Place picture', (l) => { l[end][k] = v }, `${end}:${k}`)} />)}</div>
        <div className="cols"><NumberField label="Waits (seconds)" value={layer.wait ?? 0} max={60} step={0.1} onChange={(v) => setLayer('Change wait', (l) => { l.wait = v || undefined }, 'wait')} /><NumberField label="Takes (seconds)" hint="0: the whole shot" value={layer.takes ?? 0} max={60} step={0.1} onChange={(v) => setLayer('Change time', (l) => { l.takes = v || undefined }, 'takes')} /></div>
        <Check label="Speed up and slow down gently" checked={!!layer.smooth} onChange={(v) => setLayer('Change easing', (l) => { l.smooth = v || undefined })} />
        <Check label="Repeat across the screen" hint="For clouds, waves or hills going by" checked={!!layer.repeat} onChange={(v) => setLayer('Change repeat', (l) => { l.repeat = v || undefined })} />
        <Check label="Cover the screen at 100%" checked={!!layer.fill} onChange={(v) => setLayer('Change fit', (l) => { l.fill = v || undefined })} />
        <Check label="Mirrored" checked={!!layer.flip} onChange={(v) => setLayer('Mirror', (l) => { l.flip = v || undefined })} />{layer.species && <Check label="Seen from behind" checked={!!layer.back} onChange={(v) => setLayer('Turn round', (l) => { l.back = v || undefined })} />}</section>}
    </div></div>
  </main>
}
