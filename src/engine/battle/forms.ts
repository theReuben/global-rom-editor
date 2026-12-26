/** Changes of form during a battle: by weather, health, moves, items, Tera and Dynamax. */
import type { BattleForm, Project } from '../project'

/* Handlers run inside the simulator, which has no types to offer here. */
type Sim = any
const SKY: Record<string, BattleForm['weather']> = { raindance: 'rain', primordialsea: 'rain', sunnyday: 'sun', desolateland: 'sun', sandstorm: 'sand', hail: 'snow', snowscape: 'snow' }
const WHY = { id: 'studioform', name: 'Form', effectType: 'Condition' }

function fits(mon: Sim, f: BattleForm): boolean {
  return !mon.transformed && !mon.fainted && mon.species.id !== f.to && (!f.level || mon.level >= f.level) && (!f.ability || mon.ability === f.ability) &&
    (!f.item || (mon.set.holding === f.item && (!!mon.item || !mon.set.item)))
}

/** What every Pokémon that can change listens for. The same for each of its forms, since the simulator asks the form it began as. */
export function formHandlers(p: Project): Record<string, unknown> {
  const of = (id: string) => p.species[id]?.forms ?? []
  const turn = (mon: Sim, f: BattleForm) => { mon.formeChange(f.to, WHY, !!f.keep) }
  const first = (mon: Sim, ok: (f: BattleForm) => boolean) => { const f = of(mon.species.id).find((x) => ok(x) && fits(mon, x)); if (f) turn(mon, f); return f }
  const byHealth = (mon: Sim) => { const part = (mon.hp / mon.maxhp) * 100; return first(mon, (f) => (f.when === 'hpBelow' ? part <= (f.percent ?? 50) : f.when === 'hpAbove' && part > (f.percent ?? 50))) }
  const bySky = (battle: Sim, mon: Sim) => {
    if (!mon.hp || mon.transformed) return
    // Only as the weather changes, so what breaks a form stays broken until then.
    const now = SKY[battle.field.effectiveWeather()] ?? '', before = mon.m.sky as string | undefined
    if (now === (mon.m.seen ?? '')) return
    mon.m.seen = now
    const f = [mon.species.id, mon.baseSpecies.id].flatMap(of).find((x) => x.when === 'weather' && x.weather === now && fits(mon, x))
    mon.m.sky = undefined
    if (f) { turn(mon, f); if (!f.keep) mon.m.sky = f.to }
    // What the weather brought goes with it.
    else if (before === mon.species.id && before !== mon.baseSpecies.id) mon.formeChange(mon.baseSpecies.id, WHY, false)
  }
  return {
    onSwitchIn(this: Sim, mon: Sim) {
      mon.m.seen = mon.m.sky = undefined
      const next = mon.m.next as BattleForm | undefined
      if (next) { mon.m.next = undefined; turn(mon, { ...next, keep: true }) }
      first(mon, (f) => f.when === 'start')
      byHealth(mon)
      bySky(this, mon)
    },
    onUpdate(this: Sim, mon: Sim) { bySky(this, mon) },
    onResidualOrder: 29,
    onResidual(this: Sim, mon: Sim) { if (!byHealth(mon)) first(mon, (f) => f.when === 'turn') },
    onModifyMovePriority: 1,
    onModifyMove(this: Sim, move: Sim, mon: Sim) {
      if (!first(mon, (f) => f.when === 'move' && f.move === move.id)) first(mon, (f) => f.when === 'attack' && move.category !== 'Status')
    },
    onAfterMove(this: Sim, mon: Sim, _target: Sim, move: Sim) { if (mon.hp) first(mon, (f) => f.when === 'after' && f.move === move.id) },
    onDamagePriority: 1,
    onDamage(this: Sim, _damage: number, mon: Sim, _from: Sim, effect: Sim) {
      if (effect?.effectType !== 'Move') return
      const f = first(mon, (x) => x.when === 'hit' && (!x.hit || x.hit === String(effect.category).toLowerCase()))
      if (f?.blocks) return 0
    },
    onSwitchOut(this: Sim, mon: Sim) { const f = of(mon.species.id).find((x) => x.when === 'out' && fits(mon, x)); if (f) mon.m.next = f },
    onSourceAfterFaint(this: Sim, _n: number, _target: Sim, mon: Sim, effect: Sim) { if (effect?.effectType === 'Move') first(mon, (f) => f.when === 'win') },
    onAfterTerastallization(this: Sim, mon: Sim) { first(mon, (f) => f.when === 'tera' && (!f.type || f.type === mon.terastallized)) },
  }
}

/** Growing huge: the simulator's own rules, open to every generation, with the picture that goes with it. */
export function hugeCondition(p: Project, builtin: Sim) {
  const form = (mon: Sim) => p.species[mon.species.id]?.forms?.find((f) => f.when === 'dynamax')
  return {
    ...builtin,
    onStart(this: Sim, mon: Sim) {
      builtin.onStart.call(this, mon)
      mon.side.grown = true
      const f = form(mon)
      if (f && !mon.transformed) { mon.m.small = mon.species.id; mon.formeChange(f.to, WHY, false) }
    },
    onEnd(this: Sim, mon: Sim) {
      if (mon.m.small) { mon.formeChange(mon.m.small, WHY, false); mon.m.small = '' }
      builtin.onEnd.call(this, mon)
    },
  }
}

/** Lets the project's own rules decide who may, whatever the generation. */
export const powerScripts = (p: Project, askHuge: (this: Sim, skip?: boolean) => unknown) => ({
  side: { canDynamaxNow(this: Sim) { return !this.grown } },
  actions: { canTerastallize(mon: Sim) {
    // Some can only ever become one type.
    const only = p.species[mon.species.id]?.forms?.find((f) => f.when === 'tera' && f.type)?.type
    if (only) mon.teraType = only
    return mon.set.shines && !mon.canMegaEvo ? mon.teraType : null
  } },
  pokemon: { getDynamaxRequest(this: Sim, skip?: boolean) { return skip || this.set.grows ? askHuge.call(this, skip) : undefined } },
})
