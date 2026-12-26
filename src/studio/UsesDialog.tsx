import { go, openMap } from './store'
import { Button, Dialog, Empty } from './ui'
import type { Use } from './uses'

export function UsesDialog({ name, list, onClose }: { name: string; list: Use[]; onClose: () => void }) {
  return <Dialog title={`Where ${name} is used`} onClose={onClose}>{list.length ? <ul className="problems">{list.slice(0, 200).map((u, i) => <li key={i}><span>{u.text}</span>{(u.map || u.event || u.tab) && <Button small onClick={() => { onClose(); if (u.map) openMap(u.map, u.object); else if (u.tab) go(u.tab, u.entry); else go('story', u.event) }}>Show</Button>}</li>)}</ul> : <Empty title="Not used anywhere yet" />}</Dialog>
}
