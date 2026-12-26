import { Downloads } from './Downloads'
import { useEffect, useState } from 'react'
import { packProject, usedAssets } from '../engine/pack'
import { checkProject } from '../engine/project'
import { studio } from './store'
import { Button, Dialog, Icon, toast } from './ui'

export function download(name: string, bytes: Uint8Array) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart]))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
export const fileName = (t: string) => t.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'My game'

export function ExportDialog({ onClose, onProblems }: { onClose: () => void; onProblems: () => void }) {
  const api = window.studioDesktop
  const [targets, setTargets] = useState<{ id: string; label: string; ready: boolean }[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const { project, assets } = studio()
  const errors = checkProject(project, assets).filter((x) => x.severity === 'error')
  useEffect(() => { void api?.targets().then(setTargets); return api?.onProgress(setText) }, [busy])
  const run = async (t: string) => {
    setBusy(t); setDone(null); setText('Packing your game…')
    try {
      const r = await api!.exportGame({ target: t, title: project.title, id: project.id, pack: packProject(project, usedAssets(project, assets)) })
      if ('path' in r) setDone(r.path)
    } catch (e) { toast((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { tone: 'error' }) } finally { setBusy(null) }
  }
  return <Dialog title="Export your game" onClose={() => { if (!busy) onClose() }}>
    {errors.length > 0 && <p className="notice bad"><Icon name="warn" /><span>{errors.length} {errors.length === 1 ? 'problem' : 'problems'} could stop players.</span><Button small onClick={onProblems}>See problems</Button></p>}
    {api ? <><p>Choose who it's for. Players unzip it and open it; they don't need this studio.</p>
      <div className="cards">{targets.map((t) => <button key={t.id} type="button" className="card" disabled={!!busy} onClick={() => run(t.id)}><strong>{t.label}</strong><small>{busy === t.id ? 'Working…' : t.ready ? 'Ready' : 'Downloads about 110 MB the first time'}</small></button>)}</div>
      {busy && <p role="status">{text}</p>}
      {done && <p className="notice good" role="status"><Icon name="check" /><span>Saved. {/mac/i.test(done) && 'Macs ask for permission the first time; the steps are in “How to open.txt” inside.'}</span><Button small icon="folder" onClick={() => api.showFile(done)}>Show file</Button></p>}</>
      : <><p className="notice"><Icon name="warn" /><span>Making Windows, Mac and Linux apps needs the desktop version of this studio. You can save your project here and open it there.</span><Button small onClick={() => download(`${fileName(project.title)}.gamestudio`, packProject(project, assets))}>Save project file</Button></p><Downloads /></>}
  </Dialog>
}
