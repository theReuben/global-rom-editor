/** The save file: a few games side by side, and the player's own keys. */
import type { Button } from './input'
import type { GameState } from './state'

export const SLOTS = 3
export interface SaveFile { format: 'slots'; slots: (GameState | null)[]; last: number; keys?: Partial<Record<Button, string>> }

/** Reads any save, including those from before there were several. */
export function openSaves(raw: unknown): SaveFile {
  const x = raw as Partial<SaveFile> & Partial<GameState> | null
  const slots: (GameState | null)[] = Array(SLOTS).fill(null)
  if (x && typeof x === 'object') {
    if (x.format === 'slots' && Array.isArray(x.slots)) {
      x.slots.slice(0, SLOTS).forEach((s, i) => { slots[i] = s && Array.isArray(s.party) ? s : null })
      return { format: 'slots', slots, last: Math.max(0, Math.min(SLOTS - 1, Number(x.last) || 0)), ...(x.keys ? { keys: x.keys } : {}) }
    }
    if (Array.isArray(x.party)) slots[0] = x as GameState
  }
  return { format: 'slots', slots, last: 0 }
}
