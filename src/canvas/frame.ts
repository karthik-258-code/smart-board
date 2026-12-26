import { boundsOfAll, centreOf, lineEnds, rotate, toScreen } from '../model/geometry.ts'
import type { El, Point, Rect, View } from '../model/types.ts'

export type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'a' | 'b' | 'bend'
export type Handle = { name: HandleName; at: Point; cursor: string }
export type Frame = Rect & { rot: number }

const PLACES: Record<string, [number, number]> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] }
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize']

export function frameOf(els: El[], all: Record<string, El>): Frame | null {
  if (els.length === 1 && els[0].type !== 'line') { const { x, y, w, h, rot } = els[0]; return { x, y, w, h, rot } }
  const box = boundsOfAll(els, all)
  return box && { ...box, rot: 0 }
}
/** These keep their proportions, because stretching them only makes them harder to read. */
export const keepsShape = (els: El[]) => els.length > 1 || ['stroke', 'text', 'data', 'image'].includes(els[0]?.type)

export function handlesOf(els: El[], all: Record<string, El>, view: View): Handle[] {
  if (els.length === 0 || els.some((el) => el.locked)) return []
  const only = els.length === 1 ? els[0] : null
  if (only?.type === 'line') {
    const { a, b, mid } = lineEnds(only, all)
    return [{ name: 'a', at: toScreen(view, a), cursor: 'move' }, { name: 'b', at: toScreen(view, b), cursor: 'move' }, { name: 'bend', at: toScreen(view, mid), cursor: 'move' }]
  }
  const frame = frameOf(els, all)!
  const c = centreOf(frame)
  const names = only?.type === 'text' ? ['nw', 'ne', 'se', 'sw', 'e', 'w'] : keepsShape(els) ? ['nw', 'ne', 'se', 'sw'] : Object.keys(PLACES)
  const spot = (fx: number, fy: number) => toScreen(view, rotate({ x: frame.x + frame.w * fx, y: frame.y + frame.h * fy }, c, frame.rot))
  // Small objects drop their side handles so there is still something left to drag.
  const small = Math.min(frame.w, frame.h) * view.zoom < 44
  const handles = names.filter((name) => !small || name.length === 2 || only?.type === 'text').map((name): Handle => {
    const [fx, fy] = PLACES[name]
    const angle = Math.atan2(fy - 0.5, fx - 0.5) + frame.rot
    const turn = (((Math.round((angle + Math.PI / 2) / (Math.PI / 4)) % 4) + 4) % 4)
    return { name: name as HandleName, at: spot(fx, fy), cursor: CURSORS[turn] }
  })
  const top = spot(0.5, 0)
  return [...handles, { name: 'rotate', at: { x: top.x + Math.sin(frame.rot) * 30, y: top.y - Math.cos(frame.rot) * 30 }, cursor: 'grab' }]
}
export const placeOf = (name: HandleName): [number, number] => PLACES[name]
