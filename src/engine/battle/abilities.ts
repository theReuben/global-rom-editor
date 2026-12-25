/** Turns the abilities a maker puts together into ones the battle simulator runs. */
import type { AbilityPart, CustomAbility } from '../project'

/* Handlers are called with the running battle as `this`; the simulator has no types for that here. */
type Handler = (this: any, ...a: any[]) => unknown
const HARM: Record<string, string[]> = { psn: ['psn', 'tox'] }

function handlers(p: AbilityPart): Record<string, Handler> {
  switch (p.do) {
    case 'power': return { onBasePower(_power, user, target, move) {
      if (p.type && move.type !== p.type) return
      if (p.when === 'low' && user.hp > user.maxhp / 3) return
      if (p.when === 'full' && user.hp < user.maxhp) return
      if (p.when === 'contact' && !this.checkMoveMakesContact(move, user, target)) return
      return this.chainModify(p.times)
    } }
    case 'shield': return p.times > 0
      ? { onSourceBasePower(_power, _user, _target, move) { if (!p.type || move.type === p.type) return this.chainModify(p.times) } }
      // Nothing is safe from everything: a shield against every type only softens.
      : p.type ? { onTryHit(target, user, move) { if (target !== user && move.type === p.type && move.category !== 'Status') { this.add('-immune', target); return null } } } : {}
    case 'stat': return { [`onModify${{ atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' }[p.stat]}`]() { return this.chainModify(p.times) } }
    case 'enter': return { onStart(mon) {
      this.add('-ability', mon, this.dex.abilities.get(mon.ability).name)
      if (p.who === 'self') { this.boost({ [p.stat]: p.by }, mon, mon, null, true); return }
      for (const foe of mon.adjacentFoes()) if (foe.volatiles.substitute) this.add('-immune', foe); else this.boost({ [p.stat]: p.by }, foe, mon, null, true)
    } }
    case 'weather': return { onStart(mon) { this.field.setWeather(p.kind, mon) } }
    case 'touch': return { onDamagingHit(_damage, target, user, move) { if (this.checkMoveMakesContact(move, user, target) && this.randomChance(Math.round(p.chance), 100)) user.trySetStatus(p.status, target) } }
    case 'safe': { const bad = (s: string) => p.status === 'all' || (HARM[p.status] ?? [p.status]).includes(s)
      return { onSetStatus(status, target, _from, effect) { if (!bad(status.id)) return; if (effect?.status) this.add('-immune', target); return false }, onUpdate(mon) { if (mon.status && bad(mon.status)) mon.cureStatus() } } }
    case 'turn': return { onResidual(mon) { const n = Math.max(1, Math.floor((mon.baseMaxhp * Math.abs(p.percent)) / 100)); if (p.percent > 0) this.heal(n, mon, mon); else if (p.percent < 0) this.damage(n, mon, mon) } }
    case 'rise': return p.on === 'turn'
      ? { onResidual(mon) { if (mon.activeTurns) this.boost({ [p.stat]: p.by }, mon, mon) } }
      : { onSourceAfterFaint(length, _target, user, effect) { if (effect?.effectType === 'Move') this.boost({ [p.stat]: p.by * length }, user, user) } }
  }
}

/** Everything that listens for the same moment takes its turn, until one has an answer. */
const both = (a: Handler | undefined, b: Handler): Handler => (typeof a === 'function' ? function (this: any, ...args) { const r = a.apply(this, args); return r === undefined ? b.apply(this, args) : r } : b)

export function simAbility(a: CustomAbility, builtin: Record<string, any>, num: number) {
  const from = builtin[a.basedOn] ?? {}, out: Record<string, any> = { ...from, flags: { ...from.flags } }
  for (const p of a.parts) {
    for (const [k, f] of Object.entries(handlers(p))) out[k] = both(out[k], f)
    if (p.do === 'shield' || p.do === 'safe') out.flags.breakable = 1
    if (p.do === 'turn' || p.do === 'rise') Object.assign(out, { onResidualOrder: 28, onResidualSubOrder: 2 })
  }
  return { ...out, inherit: undefined, isNonstandard: null, name: a.id, num, rating: 3, desc: a.desc, shortDesc: a.desc }
}

const STAT = { atk: 'Attack', def: 'Defence', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' }
const HURT = { all: 'any status problem', par: 'paralysis', brn: 'burns', psn: 'poison', slp: 'sleep', frz: 'freezing' }
const SKY = { raindance: 'rain', sunnyday: 'strong sun', sandstorm: 'a sandstorm', hail: 'hail' }
/** One part in words, for a description nobody has written yet. */
export function tell(p: AbilityPart): string {
  const moves = p.do === 'power' || p.do === 'shield' ? (p.type ? `${p.type} moves` : 'moves') : ''
  switch (p.do) {
    case 'power': return `Its ${moves} are ${p.times}× as strong${{ always: '', low: ' when HP is low', full: ' at full HP', contact: ' if they touch the target' }[p.when]}.`
    case 'shield': return p.times > 0 ? `${p.type ? `${p.type} moves` : 'Moves'} do ${p.times}× damage to it.` : `${p.type || 'No'} moves don't hurt it.`
    case 'stat': return `Its ${STAT[p.stat]} is ${p.times}× as high.`
    case 'enter': return `${p.by > 0 ? 'Raises' : 'Lowers'} ${p.who === 'self' ? 'its' : "foes'"} ${STAT[p.stat]} when it comes in.`
    case 'weather': return `Brings ${SKY[p.kind]} when it comes in.`
    case 'touch': return `Touching it has a ${p.chance}% chance of ${{ par: 'paralysis', brn: 'a burn', psn: 'poison', slp: 'sleep' }[p.status]}.`
    case 'safe': return `Protects it from ${HURT[p.status]}.`
    case 'turn': return `${p.percent > 0 ? 'Restores' : 'Loses'} ${Math.abs(p.percent)}% of its HP each turn.`
    case 'rise': return `${p.by > 0 ? 'Raises' : 'Lowers'} its ${STAT[p.stat]} ${p.on === 'turn' ? 'each turn' : 'after knocking out a foe'}.`
  }
}
export const wordsFor = (a: CustomAbility) => a.desc || a.parts.map(tell).join(' ')
