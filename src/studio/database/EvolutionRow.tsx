import { TYPES, type Evolution, type EvolutionNeed } from '../../engine/project'
import { itemChoices, mapChoices, moveChoices, speciesChoices } from '../lists'
import { useProject } from '../store'
import { IconButton, NumberInput, Picker, Select } from '../ui'

type K = EvolutionNeed['k']
const KINDS: { id: K; name: string; make: () => EvolutionNeed }[] = [
  { id: 'time', name: 'the time is', make: () => ({ k: 'time', is: 'night' }) }, { id: 'friendship', name: 'friendship is high', make: () => ({ k: 'friendship' }) }, { id: 'hold', name: 'it holds', make: () => ({ k: 'hold', item: '' }) },
  { id: 'map', name: 'the player is in', make: () => ({ k: 'map', map: '' }) }, { id: 'move', name: 'it knows', make: () => ({ k: 'move', move: 'tackle' }) }, { id: 'moveType', name: 'it knows a move of type', make: () => ({ k: 'moveType', type: 'Fairy' }) },
  { id: 'gender', name: 'it is', make: () => ({ k: 'gender', is: 'F' }) }, { id: 'member', name: 'the party also has', make: () => ({ k: 'member', species: '' }) }, { id: 'memberType', name: 'the party also has type', make: () => ({ k: 'memberType', type: 'Dark' }) },
  { id: 'stats', name: 'its best side is', make: () => ({ k: 'stats', is: 'attack' }) }, { id: 'nature', name: 'its nature is', make: () => ({ k: 'nature', is: 'lively' }) }, { id: 'bag', name: 'the bag has', make: () => ({ k: 'bag', item: '', qty: 1 }) },
  { id: 'steps', name: 'it walked in front for', make: () => ({ k: 'steps', steps: 1000 }) }, { id: 'chance', name: 'it is one of the lucky', make: () => ({ k: 'chance', from: 0, to: 50 }) },
]
const types = TYPES.map((t) => ({ id: t as string, name: t as string }))
const TIMES = [['morning', 'morning (6 to 10)'], ['day', 'daytime (10 to 19)'], ['evening', 'evening (19 to 20)'], ['night', 'night (20 to 6)']] as const

function Need({ n, set }: { n: EvolutionNeed; set: (n: EvolutionNeed) => void }) {
  const p = useProject()
  switch (n.k) {
    case 'time': return <Select label="Time" value={`${n.not ? 'not ' : ''}${n.is}`} options={[...TIMES.map(([id, name]) => ({ id: id as string, name })), ...TIMES.map(([id]) => ({ id: `not ${id}`, name: `any time but ${id}` }))]} onChange={(v) => set({ k: 'time', is: v.replace('not ', '') as 'day', ...(v.startsWith('not ') ? { not: true } : {}) })} />
    case 'hold': return <Picker label="Item" value={n.item} choices={() => itemChoices(p)} onChange={(item) => set({ ...n, item })} />
    case 'bag': return <><NumberInput label="How many" value={n.qty} min={1} max={999} onChange={(qty) => set({ ...n, qty })} /><Picker label="Item" value={n.item} choices={() => itemChoices(p)} onChange={(item) => set({ ...n, item })} /></>
    case 'map': return <><Picker label="Map" value={n.map} choices={() => mapChoices(p)} empty="Choose a map…" onChange={(map) => set({ ...n, map })} />{!n.map && <span className="hint">{n.hint ? `Was ${n.hint}. ` : ''}Won't happen until you choose a map.</span>}</>
    case 'move': return <Picker label="Move" value={n.move} choices={() => moveChoices(p)} onChange={(move) => set({ ...n, move })} />
    case 'moveType': case 'memberType': return <Select label="Type" value={n.type} options={types} onChange={(type) => set({ ...n, type })} />
    case 'gender': return <Select label="Gender" value={n.is} options={[{ id: 'F', name: 'female' }, { id: 'M', name: 'male' }]} onChange={(is) => set({ ...n, is })} />
    case 'member': return <Picker label="Pokémon" value={n.species} choices={() => speciesChoices(p)} onChange={(species) => set({ ...n, species })} />
    case 'stats': return <Select label="Best side" value={n.is} options={[{ id: 'attack', name: 'Attack' }, { id: 'defence', name: 'Defence' }, { id: 'equal', name: 'neither, they are equal' }]} onChange={(is) => set({ ...n, is })} />
    case 'nature': return <Select label="Nature" value={n.is} options={[{ id: 'lively', name: 'lively (such as Brave or Jolly)' }, { id: 'calm', name: 'calm (such as Timid or Gentle)' }]} onChange={(is) => set({ ...n, is })} />
    case 'steps': return <><NumberInput label="Steps" value={n.steps} min={1} max={9999} onChange={(steps) => set({ ...n, steps })} /><span>steps</span></>
    case 'chance': return <><NumberInput label="Percent" value={n.to - n.from} min={1} max={100} onChange={(v) => set(n.to === 100 && n.from > 0 ? { ...n, from: 100 - v } : { ...n, to: Math.min(100, n.from + v), from: Math.min(n.from, 100 - v) })} /><span>in 100</span></>
    case 'friendship': return null
  }
}

/** One evolution: what it becomes, how, and any extra conditions. */
export function EvolutionRow({ e, self, set, remove }: { e: Evolution; self: string; set: (fn: (e: Evolution) => void, key?: string) => void; remove: () => void }) {
  const p = useProject(), needs = e.needs ?? []
  return <div className="evo">
    <div className="row"><Picker label="Evolves into" value={e.to} choices={() => speciesChoices(p).filter((c) => c.id !== self)} onChange={(v) => set((d) => { d.to = v })} />
      <Select label="How" value={e.method} options={[{ id: 'level', name: 'at level' }, { id: 'item', name: 'using' }, { id: 'friendship', name: 'with friendship' }, { id: 'extra', name: 'also appears when it evolves' }, { id: 'other', name: "doesn't happen by itself" }]} onChange={(m) => set((d) => { d.method = m; if (m === 'level') d.level ??= 20 })} />
      {e.method === 'level' && <><NumberInput label="Level" value={e.level ?? 1} min={1} max={100} onChange={(v) => set((d) => { d.level = v }, 'evo')} />{(e.level ?? 1) < 2 && <span className="hint">any level-up</span>}</>}
      {e.method === 'item' && <Picker label="Item" value={e.item ?? ''} choices={() => itemChoices(p)} onChange={(v) => set((d) => { d.item = v })} />}
      {e.method === 'other' && <span className="hint">{e.note ? `Was: ${e.note}. ` : ''}Choose another way to use it.</span>}
      <IconButton icon="x" label="Remove evolution" onClick={remove} /></div>
    {e.method !== 'other' && <>{needs.map((n, i) => <div className="row need" key={i}><span>{i ? 'and' : 'only if'}</span><Select label="Condition" value={n.k} options={KINDS} onChange={(k) => set((d) => { d.needs![i] = KINDS.find((x) => x.id === k)!.make() })} /><Need n={n} set={(v) => set((d) => { d.needs![i] = v }, `need${i}`)} /><IconButton icon="x" label="Remove condition" onClick={() => set((d) => { d.needs!.splice(i, 1); if (!d.needs!.length) delete d.needs })} /></div>)}
      <button type="button" className="link need" onClick={() => set((d) => { (d.needs ??= []).push({ k: 'time', is: 'night' }) })}>{needs.length ? 'Add another condition' : 'Add a condition'}</button></>}
  </div>
}
