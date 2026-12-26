/**
 * The handful of formulas the battle simulator doesn't cover: levels, EXP,
 * catching and running. Checked against pokeemerald-expansion
 * (experience_tables.h, battle_script_commands.c, battle_util.c).
 */
import { STATS, type Growth, type StatId, type Stats } from '../project'

export const MAX_LEVEL = 100
const div = (a: number, b: number) => Math.trunc(a / b)

export function expForLevel(g: Growth, n: number): number {
  if (n <= 1) return 0
  const c = n * n * n
  switch (g) {
    case 'slow': return div(5 * c, 4)
    case 'fast': return div(4 * c, 5)
    case 'mediumFast': return c
    case 'mediumSlow': return div(6 * c, 5) - 15 * n * n + 100 * n - 140
    case 'erratic':
      if (n <= 50) return div((100 - n) * c, 50)
      if (n <= 68) return div((150 - n) * c, 100)
      if (n <= 98) return div(div(1911 - 10 * n, 3) * c, 500)
      return div((160 - n) * c, 100)
    case 'fluctuating':
      if (n <= 15) return div((div(n + 1, 3) + 24) * c, 50)
      if (n <= 36) return div((n + 14) * c, 50)
      return div((div(n, 2) + 32) * c, 50)
  }
}

export function levelForExp(g: Growth, exp: number): number {
  let l = 1
  while (l < MAX_LEVEL && expForLevel(g, l + 1) <= exp) l++
  return l
}

/** 0..1 progress through the current level. */
export function expProgress(g: Growth, exp: number): number {
  const l = levelForExp(g, exp)
  if (l >= MAX_LEVEL) return 1
  const a = expForLevel(g, l)
  return (exp - a) / (expForLevel(g, l + 1) - a)
}

export function expGain(yieldBase: number, level: number, trainer: boolean, sharers: number): number {
  const base = Math.max(1, div(div(yieldBase * level, 7), Math.max(1, sharers)))
  return trainer ? div(base * 150, 100) : base
}

/** [raised, lowered] per nature; the neutral five raise and lower the same stat. */
export const NATURES: Record<string, [StatId, StatId]> = {}
{
  const order: StatId[] = ['atk', 'def', 'spe', 'spa', 'spd']
  const names =
    'hardy lonely brave adamant naughty bold docile relaxed impish lax timid hasty serious jolly naive modest mild quiet bashful rash calm gentle sassy careful quirky'.split(' ')
  names.forEach((n, i) => (NATURES[n] = [order[div(i, 5)], order[i % 5]]))
}

export function calcStats(base: Stats, level: number, ivs: Stats, evs: Stats, nature: string): Stats {
  const out = {} as Stats
  const [up, down] = NATURES[nature] ?? NATURES.hardy
  for (const s of STATS) {
    const core = div((2 * base[s] + ivs[s] + div(evs[s], 4)) * level, 100)
    if (s === 'hp') out.hp = base.hp === 1 ? 1 : core + level + 10
    else {
      let v = core + 5
      if (up !== down) {
        if (s === up) v = div(v * 110, 100)
        if (s === down) v = div(v * 90, 100)
      }
      out[s] = v
    }
  }
  return out
}

export type Status = '' | 'psn' | 'tox' | 'par' | 'slp' | 'brn' | 'frz'

/** Shakes 0-3, or 4 when caught. */
export function throwBall(
  o: { catchRate: number; bonus: number; hp: number; maxHp: number; status: Status; mechanics: number },
  random: () => number,
): number {
  if (o.bonus >= 255) return 4
  let odds = div((o.maxHp * 3 - o.hp * 2) * o.catchRate, o.maxHp * 3)
  odds = Math.floor(odds * o.bonus)
  if (o.status === 'slp' || o.status === 'frz') odds = o.mechanics >= 5 ? div(odds * 25, 10) : odds * 2
  else if (o.status) odds = div(odds * 15, 10)
  if (odds > 254) return 4
  const shake = div(1048560, Math.floor(Math.sqrt(Math.floor(Math.sqrt(div(16711680, Math.max(1, odds)))))))
  for (let i = 0; i < 4; i++) if (Math.floor(random() * 65536) >= shake) return i
  return 4
}

export function canRun(mySpeed: number, foeSpeed: number, attempts: number, random: () => number): boolean {
  if (mySpeed >= foeSpeed) return true
  const odds = div(mySpeed * 128, Math.max(1, foeSpeed)) + attempts * 30
  return odds > Math.floor(random() * 256)
}
