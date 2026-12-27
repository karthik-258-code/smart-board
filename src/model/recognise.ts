import { around, distToSegment } from './geometry.ts'
import type { Point, Rect } from './types.ts'

export type Recognised =
  | { type: 'line'; a: Point; b: Point }
  | { type: 'shape'; shape: 'rect' | 'ellipse' | 'triangle' | 'diamond'; box: Rect }

function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points
  let worst = 0
  let at = 0
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = distToSegment(points[i], points[0], points.at(-1)!)
    if (d > worst) { worst = d; at = i }
  }
  if (worst <= tolerance) return [points[0], points.at(-1)!]
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)]
}

/** Guesses the shape somebody meant. Returns null when unsure, so handwriting stays handwriting. */
export function recognise(points: Point[]): Recognised | null {
  if (points.length < 5) return null
  const box = around(points)
  const diagonal = Math.hypot(box.w, box.h)
  if (diagonal < 40) return null
  const a = points[0]
  const b = points.at(-1)!
  const gap = Math.hypot(a.x - b.x, a.y - b.y)
  let length = 0
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)

  if (gap > length * 0.93) {
    const drift = Math.max(...points.map((p) => distToSegment(p, a, b)))
    return drift < Math.max(6, gap * 0.05) ? { type: 'line', a, b } : null
  }
  if (gap > diagonal * 0.28 || Math.min(box.w, box.h) < 16 || length > 2.6 * (box.w + box.h)) return null

  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const radii = points.map((p) => Math.hypot((p.x - cx) / (box.w / 2), (p.y - cy) / (box.h / 2)))
  const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length
  const spread = Math.sqrt(radii.reduce((sum, r) => sum + (r - mean) ** 2, 0) / radii.length)
  if (spread < 0.075 && mean > 0.88) return { type: 'shape', shape: 'ellipse', box }

  // Start from the point farthest from the centre: it is a corner, wherever the pen began.
  const far = points.reduce((best, p, i) => (Math.hypot(p.x - cx, p.y - cy) > Math.hypot(points[best].x - cx, points[best].y - cy) ? i : best), 0)
  const loop = [...points.slice(far), ...points.slice(0, far + 1)]
  const half = loop.reduce((best, p, i) => (Math.hypot(p.x - loop[0].x, p.y - loop[0].y) > Math.hypot(loop[best].x - loop[0].x, loop[best].y - loop[0].y) ? i : best), 0)
  const tolerance = diagonal * 0.09
  let found = [...simplify(loop.slice(0, half + 1), tolerance).slice(0, -1), ...simplify(loop.slice(half), tolerance).slice(0, -1)]
  found = found.filter((p, i) => i === 0 || Math.hypot(p.x - found[i - 1].x, p.y - found[i - 1].y) > diagonal * 0.14)
  if (found.length > 2 && Math.hypot(found[0].x - found.at(-1)!.x, found[0].y - found.at(-1)!.y) < diagonal * 0.14) found.pop()

  if (found.length === 3) return { type: 'shape', shape: 'triangle', box }
  if (found.length === 4) {
    const nearCorner = found.filter((p) => Math.min(p.x - box.x, box.x + box.w - p.x) < box.w * 0.22 && Math.min(p.y - box.y, box.y + box.h - p.y) < box.h * 0.22).length
    if (nearCorner >= 3) return { type: 'shape', shape: 'rect', box }
    const nearMiddle = found.filter((p) => Math.abs(p.x - cx) < box.w * 0.2 || Math.abs(p.y - cy) < box.h * 0.2).length
    if (nearMiddle >= 3) return { type: 'shape', shape: 'diamond', box }
  }
  return null
}
