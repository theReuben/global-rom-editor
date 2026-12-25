/** Shared controls. Every one works with a keyboard and has a visible label or name. */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { frameOf } from '../engine/images'
import { image, latestStep, onImage, onStudio, undo, useStudio } from './store'

const PATHS: Record<string, string> = {
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14', paw: 'M12 13c-3 0-5 2.2-5 4.4S9 20 12 20s5-.4 5-2.6S15 13 12 13zM6.5 9.5v1M10 6v1.5M14 6v1.5M17.5 9.5v1',
  users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M16 4.5a3.5 3.5 0 010 6.5M18 14.5c2 .8 3.5 2.8 3.5 5.5', bag: 'M5 8h14l1 12H4zM9 8V6a3 3 0 016 0v2',
  zap: 'M13 2L4 14h7l-1 8 9-12h-7z', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 .8-2-1.3L14.5 4h-5L9 6.5 7 7.8 5 7 3 11l2 1-2 1 2 4 2-.8 2 1.300.5 2.5h5l.5-2.5 2-1.3 2 .8 2-4z',
  play: 'M7 4l13 8-13 8z', undo: 'M8 5L3.5 9.5 8 14M4 9.5h10a5.5 5.5 0 010 11h-3', redo: 'M16 5l4.5 4.5L16 14M20 9.5H10a5.5 5.5 0 000 11h3', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', right: 'M9 5l7 7-7 7', left: 'M15 6l-6 6 6 6', cursor: 'M5 3l14 8-6 2-3 6z', brush: 'M14 4l6 6-9 9H5v-6zM12 6l6 6',
  fill: 'M5 11l7-7 8 8-7 7zM5 11h14M20 16c1 1.5 1.5 2.500.5 3.5', rect: 'M4 6h16v12H4z', eraser: 'M8 20l-5-5L14 4l7 7-9 9zM9 9l7 7M8 20h12', walk: 'M12 3v18M3 12h18M5 5l14 14M19 5L5 19', flag: 'M5 21V4h13l-3 4.5 3 4.5H5',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4', export: 'M12 15V3M8 7l4-4 4 4M4 14v6h16v-6', import: 'M12 3v12M8 11l4 4 4-4M4 14v6h16v-6', home: 'M3 11l9-8 9 8M5 9.5V20h14V9.5', warn: 'M12 3l10 18H2zM12 10v5M12 18h.01', check: 'M4 12l6 6L20 6',
  door: 'M6 21V3h12v18M3 21h18M14 12h.01', gate: 'M12 12V4M12 12h8M12 12H4M12 14a2 2 0 100-4 2 2 0 000 4zM17 18a7 7 0 01-9 1M8 16v3h3', sign: 'M4 5h16v8H4zM12 13v8', gift: 'M4 10h16v10H4zM3 6h18v4H3zM12 6v14', trigger: 'M4 4h4M16 4h4M4 20h4M16 20h4M4 4v4M20 4v4M4 16v4M20 16v4M12 9v6M9 12h6', grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z', folder: 'M3 6h6l2 2h10v11H3z', music: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z', stop: 'M6 6h12v12H6z',
}
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; look?: 'plain' | 'primary' | 'quiet' | 'danger'; small?: boolean }
export function Button({ icon, look = 'plain', small, children, className = '', ...p }: BtnProps) {
  return <button type="button" className={`btn ${look} ${small ? 'small' : ''} ${className}`} {...p}>{icon && <Icon name={icon} size={small ? 15 : 17} />}{children}</button>
}
/** Icon-only button; the label doubles as tooltip and accessible name. */
export function IconButton({ icon, label, active, ...p }: Omit<BtnProps, 'children'> & { icon: string; label: string; active?: boolean }) {
  return <button type="button" className={`iconbtn ${active ? 'on' : ''}`} aria-label={label} title={label} {...(active !== undefined ? { 'aria-pressed': active } : {})} {...p}><Icon name={icon} /></button>
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: (id: string) => ReactNode; wide?: boolean }) {
  const id = useId()
  return <div className={`field ${wide ? 'wide' : ''}`}><label htmlFor={id}>{label}</label>{children(id)}{hint && <p className="hint">{hint}</p>}</div>
}
/** Text that saves as you type, but never shows an emptied name to the rest of the app. */
export function TextField({ label, value, onChange, hint, multiline, required, wide, placeholder, max }: { label: string; value: string; onChange: (v: string) => void; hint?: string; multiline?: boolean; required?: boolean; wide?: boolean; placeholder?: string; max?: number }) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? value
  const change = (v: string) => { if (required && !v.trim()) setDraft(v); else { setDraft(null); onChange(v) } }
  const props = { value: shown, placeholder, maxLength: max, onBlur: () => setDraft(null), 'aria-invalid': draft !== null || undefined }
  return <Field label={label} hint={draft !== null ? 'This needs a name.' : hint} wide={wide}>
    {(id) => multiline ? <textarea id={id} rows={3} {...props} onChange={(e) => change(e.target.value)} /> : <input id={id} type="text" {...props} onChange={(e) => change(e.target.value)} />}
  </Field>
}
export function NumberInput({ id, value, onChange, min = 0, max = 9999, step = 1, label }: { id?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <input id={id} type="number" aria-label={label} value={draft ?? value} min={min} max={max} step={step}
    onChange={(e) => { setDraft(e.target.value); const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))) }} onBlur={() => setDraft(null)} />
}
export const NumberField = ({ label, hint, ...p }: { label: string; hint?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) =>
  <Field label={label} hint={hint}>{(id) => <NumberInput id={id} {...p} />}</Field>
export function SelectField<T extends string>({ label, value, options, onChange, hint }: { label: string; value: T; options: readonly { id: T; name: string }[]; onChange: (v: T) => void; hint?: string }) {
  return <Field label={label} hint={hint}>{(id) => <Select id={id} value={value} options={options} onChange={onChange} />}</Field>
}
export function Select<T extends string>({ id, label, value, options, onChange }: { id?: string; label?: string; value: T; options: readonly { id: T; name: string }[]; onChange: (v: T) => void }) {
  return <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
}
export function Check({ label, checked, onChange, hint, disabled }: { disabled?: boolean; label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return <label className="check"><input type="checkbox" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>
}

/* --------------------------------------------------- searchable picker */

export interface Choice { id: string; name: string; note?: string; icon?: ReactNode; keywords?: string }
/** A button that opens a searchable list; used wherever there could be hundreds of options. */
export function Picker({ label, value, choices, onChange, empty = 'Choose…', id, none }: { label: string; value: string; choices: Choice[] | (() => Choice[]); onChange: (id: string) => void; empty?: string; id?: string; none?: string }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useMemo(() => (typeof choices === 'function' ? choices() : choices), [choices])
  const cur = list.find((c) => c.id === value)
  return <>
    <button ref={btn} id={id} type="button" className="picker" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${cur?.name ?? (value ? 'missing' : none ?? empty)}`} onClick={() => setOpen(!open)}>
      {cur?.icon}<span className={cur ? '' : value ? 'missing' : 'dim'}>{cur?.name ?? (value ? `Missing: ${value}` : (none ?? empty))}</span><Icon name="down" size={14} />
    </button>
    {open && <Popover anchor={btn} onClose={() => { setOpen(false); btn.current?.focus() }}>
      <SearchList label={label} value={value} choices={none ? [{ id: '', name: none }, ...list] : list} onPick={(v) => { onChange(v); setOpen(false); btn.current?.focus() }} />
    </Popover>}
  </>
}
export function SearchList({ label, value, choices, onPick }: { label: string; value?: string; choices: Choice[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState('')
  const found = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (!n) return choices
    const hit = choices.filter((c) => `${c.name} ${c.keywords ?? ''} ${c.note ?? ''}`.toLowerCase().includes(n))
    return hit.sort((a, b) => Number(b.name.toLowerCase().startsWith(n)) - Number(a.name.toLowerCase().startsWith(n)))
  }, [q, choices])
  const [at, setAt] = useState(() => Math.max(0, choices.findIndex((c) => c.id === value)))
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const ROW = 36
  const [top, setTop] = useState(0)
  useLayoutEffect(() => { const b = box.current; if (!b) return; const y = at * ROW; if (y < b.scrollTop) b.scrollTop = y; else if (y + ROW > b.scrollTop + b.clientHeight) b.scrollTop = y + ROW - b.clientHeight }, [at, found])
  const from = Math.max(0, Math.floor(top / ROW) - 4), to = Math.min(found.length, from + 20)
  return <div className="searchlist">
    <div className="searchbox"><Icon name="search" size={15} /><input autoFocus type="text" role="combobox" aria-label={`Search ${label}`} aria-expanded="true" aria-controls={listId} aria-activedescendant={found[at] ? `${listId}-${at}` : undefined} placeholder="Search" value={q}
      onChange={(e) => { setQ(e.target.value); setAt(0) }}
      onKeyDown={(e) => {
        const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 7, PageUp: -7 }[e.key]
        if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(found.length - 1, at + d))) }
        if (e.key === 'Enter' && found[at]) { e.preventDefault(); onPick(found[at].id) }
      }} /></div>
    <div className="options" role="listbox" id={listId} aria-label={label} ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <div style={{ height: found.length * ROW, position: 'relative' }}>
        {found.slice(from, to).map((c, i) => <div key={c.id || 'none'} id={`${listId}-${from + i}`} role="option" aria-selected={from + i === at} className={`option ${from + i === at ? 'at' : ''}`} style={{ top: (from + i) * ROW }} onMouseMove={() => setAt(from + i)} onClick={() => onPick(c.id)}>{c.icon}<span>{c.name}</span>{c.note && <small>{c.note}</small>}</div>)}
      </div>
      {!found.length && <p className="hint pad">Nothing matches “{q}”.</p>}
    </div>
  </div>
}

export function Popover({ anchor, onClose, children, width = 280 }: { anchor: React.RefObject<HTMLElement> | { x: number; y: number }; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: -9999, top: 0 })
  useLayoutEffect(() => {
    const a = 'current' in anchor ? anchor.current!.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0 }
    const b = ref.current!.getBoundingClientRect()
    const below = a.bottom + 4 + b.height <= innerHeight - 8
    setPos({ left: Math.max(8, Math.min(a.left, innerWidth - b.width - 8)), top: below ? a.bottom + 4 : Math.max(8, a.top - b.height - 4) })
  }, [])
  useEffect(() => {
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !('current' in anchor && anchor.current?.contains(t))) onClose() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true) }
  })
  return createPortal(<div ref={ref} className="popover" style={{ ...pos, width }}>{children}</div>, document.querySelector('dialog[open]:last-of-type') ?? document.body)
}

export function Dialog({ title, onClose, children, actions, size = 'medium' }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; size?: 'small' | 'medium' | 'large' | 'full' }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { const d = ref.current!; const back = document.activeElement as HTMLElement | null; if (!d.open) d.showModal(); return () => { d.close(); back?.focus?.() } }, [])
  return createPortal(<dialog ref={ref} className={`dialog ${size}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); if (e.target === ref.current) onClose() }} onKeyDown={(e) => e.stopPropagation()}>
    <header><h2 id={id}>{title}</h2><IconButton icon="x" label="Close" onClick={onClose} /></header>
    <div className="body">{children}</div>
    {actions && <footer>{actions}</footer>}
  </dialog>, document.body)
}

/* --------------------------------------------------------------- toasts */

interface Toast { id: number; text: string; tone: 'info' | 'error'; action?: { label: string; run: () => void }; step?: unknown }
let toasts: Toast[] = []
const toastSubs = new Set<() => void>()
let toastId = 0
export function toast(text: string, o: { tone?: 'info' | 'error'; action?: Toast['action']; undo?: boolean } = {}) {
  const t = { id: ++toastId, text, tone: o.tone ?? 'info', action: o.undo ? { label: 'Undo', run: undo } : o.action, step: o.undo ? latestStep() : undefined } as Toast
  const put = (l: Toast[]) => { toasts = l; toastSubs.forEach((f) => f()) }
  put([...toasts.slice(-2), t])
  setTimeout(() => put(toasts.filter((x) => x !== t)), t.tone === 'error' ? 9000 : 5000)
}
export function Toasts() {
  const list = useSyncExternalStore((f) => { toastSubs.add(f); return () => { toastSubs.delete(f) } }, () => toasts)
  // Undo is only offered while it would undo the thing the message is about.
  const step = useSyncExternalStore(onStudio, latestStep)
  return <div className="toasts" role="status" aria-live="polite">{list.filter((t) => t.step === undefined || t.step === step).map((t) => <div key={t.id} className={`toast ${t.tone}`}><span>{t.text}</span>{t.action && <button type="button" onClick={t.action.run}>{t.action.label}</button>}</div>)}</div>
}

/* ------------------------------------------------------------- pictures */

/** Draws part of a project picture; sharp at any size. */
export function Pic({ path, sx = 0, sy = 0, sw, sh, size, alt = '', flip }: { path: string | undefined; sx?: number; sy?: number; sw?: number; sh?: number; size: number; alt?: string; flip?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const rev = useStudio((s) => s.assetRev)
  useEffect(() => {
    const draw = () => {
      const c = ref.current, img = image(path)
      if (!c) return
      if (!img) { c.width = c.height = 1; return }
      // Two-frame sheets only show the first frame.
      const f = /(^|\/)pokemon\//.test(path ?? '') ? frameOf(img) : { w: img.width, h: img.height === img.width * 2 ? img.width : img.height }, w = sw ?? f.w, h = sh ?? f.h
      const k = Math.max(1, Math.floor((size * devicePixelRatio) / Math.max(w, h)))
      c.width = w * k; c.height = h * k
      const g = c.getContext('2d')!
      g.imageSmoothingEnabled = false
      if (flip) { g.translate(c.width, 0); g.scale(-1, 1) }
      g.drawImage(img, sx, sy, w, h, 0, 0, w * k, h * k)
    }
    draw()
    return onImage(draw)
  }, [path, sx, sy, sw, sh, size, rev, flip])
  return <canvas ref={ref} className="pic" style={{ maxWidth: size, maxHeight: size }} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} />
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>
}

/** Reads files dropped on, or picked through, an element. */
export async function readFiles(list: Iterable<File>): Promise<{ name: string; bytes: Uint8Array }[]> {
  return Promise.all([...list].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))
}
export function FileButton({ label, accept, multiple, onFiles, ...p }: Omit<BtnProps, 'onClick'> & { label: string; accept: string; multiple?: boolean; onFiles: (f: { name: string; bytes: Uint8Array }[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><Button {...p} onClick={() => ref.current!.click()}>{label}</Button><input ref={ref} type="file" hidden accept={accept} multiple={multiple} onChange={async (e) => { const f = await readFiles(e.target.files ?? []); e.target.value = ''; if (f.length) onFiles(f) }} /></>
}
export function useDrop(onFiles: (f: { name: string; bytes: Uint8Array }[]) => void) {
  const [over, setOver] = useState(false)
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } },
      onDragLeave: () => setOver(false),
      onDrop: async (e: React.DragEvent) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); setOver(false); onFiles(await readFiles(e.dataTransfer.files)) },
    },
  }
}
