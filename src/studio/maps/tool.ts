/** What the mouse does on the map. Kept outside React so painting stays quick. */
import { useSyncExternalStore } from 'react'
import type { Area, Clip } from '../../engine/area'
import type { ObjectKind } from '../../engine/project'

export type Brush =
  | { kind: 'terrain'; tileset: string; id: string }
  | { kind: 'stamp'; tileset: string; id: string }
  | { kind: 'tiles'; tileset: string; tile: number; w: number; h: number; layer: 'ground' | 'detail' | 'over' }
  /** A copied piece of a map. */
  | { kind: 'clip'; clip: Clip }
  | { kind: 'object'; object: ObjectKind | 'patch'; sprite?: string }
export type Tool = 'select' | 'paint' | 'rect' | 'fill' | 'erase' | 'walk' | 'test'

/** The walkable tool's mark for closing a side of a tile. */
export const EDGE = 9

interface View { tool: Tool; brush: Brush; zoom: number; grid: boolean; panel: 'palette' | 'map'; /** What the walkable tool leaves behind; null goes through the first three. */ mark: number | null; /** Tiles picked out with the select tool. */ area: (Area & { map: string }) | null }
let view: View = { tool: 'select', brush: { kind: 'terrain', tileset: 'outdoors', id: 'path' }, zoom: 2, grid: false, panel: 'palette', mark: null, area: null }
const subs = new Set<() => void>()
export const tool = () => view
export function setTool(over: Partial<View>) { view = { ...view, ...over }; subs.forEach((f) => f()) }
export const useTool = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => view)

/** The brush being dragged from the palette; drag events can't expose their data until dropped. */
export const dragging: { brush: Brush | null } = { brush: null }
export const DRAG_TYPE = 'application/x-studio-brush'

/** Choosing a brush switches to a tool that can use it. */
export function pickBrush(brush: Brush) {
  const area = view.tool === 'rect' || view.tool === 'fill'
  setTool({ brush, tool: area && (brush.kind === 'terrain' || brush.kind === 'tiles') ? view.tool : 'paint' })
}
