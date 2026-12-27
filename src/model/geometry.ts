import type { El, LineEl, Point, Rect, View } from './types.ts'

export const toBoard = (view: View, sx: number, sy: number): Point => ({ x: sx / view.zoom + view.x, y: sy / view.zoom + view.y })
export const toScreen = (view: View, p: Point): Point => ({ x: (p.x - view.x) * view.zoom, y: (p.y - view.y) * view.zoom })
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
export const MIN_ZOOM = 0.08
export const MAX_ZOOM = 8

/** Zooms while keeping the board point under (sx, sy) where it is on screen. */
export function zoomAt(view: View, sx: number, sy: number, zoom: number): View {
  const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
  const at = toBoard(view, sx, sy)
  return { x: at.x - sx / next, y: at.y - sy / next, zoom: next }
}

export function fitView(rect: Rect | null, width: number, height: number, margin = 60, maxZoom = 1.5): View {
  if (!rect || width <= 0 || height <= 0) return { x: -width / 2, y: -height / 2, zoom: 1 }
  const zoom = clamp(Math.min((width - margin * 2) / Math.max(rect.w, 1), (height - margin * 2) / Math.max(rect.h, 1)), MIN_ZOOM, maxZoom)
  return { x: rect.x + rect.w / 2 - width / zoom / 2, y: rect.y + rect.h / 2 - height / zoom / 2, zoom }
}

export function rotate(p: Point, centre: Point, angle: number): Point {
  if (!angle) return p
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dx = p.x - centre.x
  const dy = p.y - centre.y
  return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos }
}

export const centreOf = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })
export const rectFrom = (a: Point, b: Point): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
export const overlaps = (a: Rect, b: Rect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
export const contains = (outer: Rect, inner: Rect) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

export function around(points: Point[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

type Els = Record<string, El>

/** Where the edge of a box is, seen from its centre towards a point, with a small gap. */
function edgeTowards(el: El, towards: Point, gap: number): Point {
  const c = centreOf(el)
  const local = rotate(towards, c, -el.rot)
  const dx = local.x - c.x
  const dy = local.y - c.y
  if (!dx && !dy) return c
  const hw = Math.abs(el.w) / 2 + gap
  const hh = Math.abs(el.h) / 2 + gap
  let t: number
  if (el.type === 'shape' && el.shape === 'ellipse') t = 1 / Math.hypot(dx / hw, dy / hh)
  else if (el.type === 'shape' && el.shape === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity)
  if (t >= 1) return towards
  return rotate({ x: c.x + dx * t, y: c.y + dy * t }, c, el.rot)
}

/** Joined ends follow their object, so moving a shape needs no change to the line itself. */
export function lineEnds(line: LineEl, els: Els): { a: Point; b: Point; mid: Point; control: Point } {
  let a: Point = { x: line.x, y: line.y }
  let b: Point = { x: line.x + line.w, y: line.y + line.h }
  const from = line.from ? els[line.from] : undefined
  const to = line.to ? els[line.to] : undefined
  if (from) a = centreOf(from)
  if (to) b = centreOf(to)
  const aim = { a: b, b: a }
  if (from) a = edgeTowards(from, aim.a, 4 + line.size)
  if (to) b = edgeTowards(to, aim.b, 4 + line.size)
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const mid = {
    x: (a.x + b.x) / 2 - ((b.y - a.y) / length) * line.bend,
    y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * line.bend,
  }
  // The quadratic curve passes through mid when its control point is twice as far out.
  return { a, b, mid, control: { x: 2 * mid.x - (a.x + b.x) / 2, y: 2 * mid.y - (a.y + b.y) / 2 } }
}

export function linePoints(line: LineEl, els: Els): Point[] {
  const { a, b, control } = lineEnds(line, els)
  if (!line.bend) return [a, b]
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16
    const s = 1 - t
    return { x: s * s * a.x + 2 * s * t * control.x + t * t * b.x, y: s * s * a.y + 2 * s * t * control.y + t * t * b.y }
  })
}

export function corners(el: Rect & { rot: number }): Point[] {
  const c = centreOf(el)
  return [
    { x: el.x, y: el.y }, { x: el.x + el.w, y: el.y }, { x: el.x + el.w, y: el.y + el.h }, { x: el.x, y: el.y + el.h },
  ].map((p) => rotate(p, c, el.rot))
}

export function boundsOf(el: El, els: Els): Rect {
  if (el.type === 'line') return around(linePoints(el, els))
  return el.rot ? around(corners(el)) : { x: el.x, y: el.y, w: el.w, h: el.h }
}

export function boundsOfAll(list: El[], els: Els): Rect | null {
  if (list.length === 0) return null
  const boxes = list.map((el) => boundsOf(el, els))
  return around(boxes.flatMap((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }]))
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length2 = dx * dx + dy * dy
  const t = length2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length2, 0, 1) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

export function strokePoints(pts: number[]): Point[] {
  const out: Point[] = []
  for (let i = 0; i + 2 < pts.length; i += 3) out.push({ x: pts[i], y: pts[i + 1] })
  return out
}

function nearPath(p: Point, path: Point[], reach: number): boolean {
  if (path.length === 1) return Math.hypot(p.x - path[0].x, p.y - path[0].y) <= reach
  for (let i = 1; i < path.length; i += 1) if (distToSegment(p, path[i - 1], path[i]) <= reach) return true
  return false
}

export function hits(el: El, p: Point, tolerance: number, els: Els): boolean {
  if (el.type === 'line') return nearPath(p, linePoints(el, els), tolerance + el.size / 2)
  const local = rotate(p, centreOf(el), -el.rot)
  const pad = el.type === 'stroke' ? tolerance + el.size : tolerance
  if (local.x < el.x - pad || local.x > el.x + el.w + pad || local.y < el.y - pad || local.y > el.y + el.h + pad) return false
  if (el.type === 'stroke') return nearPath({ x: local.x - el.x, y: local.y - el.y }, strokePoints(el.pts), tolerance + el.size / 2)
  if (el.type === 'shape' && el.fill === 'none' && !el.text) {
    // An empty outline is picked by its edge, so what lies inside stays reachable.
    const inset = tolerance + el.size
    if (el.shape === 'ellipse') {
      const c = centreOf(el)
      const d = Math.hypot((local.x - c.x) / (el.w / 2 || 1), (local.y - c.y) / (el.h / 2 || 1))
      return Math.abs(d - 1) * Math.min(el.w, el.h) / 2 <= inset
    }
    if (el.shape === 'rect') {
      return !(local.x > el.x + inset && local.x < el.x + el.w - inset && local.y > el.y + inset && local.y < el.y + el.h - inset)
    }
  }
  return true
}

/** Fits an object from one box into another; used for resizing one object or many. */
export function scaleEl(el: El, from: Rect, to: Rect): El {
  const sx = from.w ? to.w / from.w : 1
  const sy = from.h ? to.h / from.h : 1
  const x = to.x + (el.x - from.x) * sx
  const y = to.y + (el.y - from.y) * sy
  if (el.type === 'line') return { ...el, x, y, w: el.w * sx, h: el.h * sy, bend: el.bend * Math.min(sx, sy) }
  const w = Math.max(4, el.w * sx)
  const h = Math.max(4, el.h * sy)
  if (el.type === 'stroke') {
    const kx = el.w ? w / el.w : 1
    const ky = el.h ? h / el.h : 1
    return { ...el, x, y, w, h, pts: el.pts.map((v, i) => (i % 3 === 0 ? v * kx : i % 3 === 1 ? v * ky : v)) }
  }
  if (el.type === 'text' && Math.abs(sy - 1) > 0.001 && Math.abs(sx - sy) < 0.01) return { ...el, x, y, w, h, font: clamp(el.font * sy, 6, 400) }
  return { ...el, x, y, w, h }
}

/** Rubs out part of a stroke and returns the pieces that are left as absolute points. */
export function cutStroke(el: El & { type: 'stroke' }, p: Point, radius: number): number[][] | null {
  const c = centreOf(el)
  const pieces: number[][] = []
  let piece: number[] = []
  let cut = false
  const reach = radius + el.size / 2
  const abs = (i: number) => rotate({ x: el.pts[i] + el.x, y: el.pts[i + 1] + el.y }, c, el.rot)
  for (let i = 0; i + 2 < el.pts.length; i += 3) {
    const at = abs(i)
    const previous = i > 0 ? abs(i - 3) : at
    const inside = Math.hypot(at.x - p.x, at.y - p.y) <= reach
    const crossed = !inside && i > 0 && distToSegment(p, previous, at) <= reach
    if (inside || crossed) {
      cut = true
      if (piece.length >= 6) pieces.push(piece)
      piece = crossed ? [at.x, at.y, el.pts[i + 2]] : []
    } else piece.push(at.x, at.y, el.pts[i + 2])
  }
  if (piece.length >= 6) pieces.push(piece)
  return cut ? pieces : null
}

/** Turns absolute points into an object's position, size and relative points. */
export function packStroke(abs: number[]): Rect & { pts: number[] } {
  const box = around(strokePoints(abs))
  const round = (v: number) => Math.round(v * 100) / 100
  return { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h), pts: abs.map((v, i) => round(i % 3 === 0 ? v - box.x : i % 3 === 1 ? v - box.y : v)) }
}

/** Writes a line's present ends into its own numbers, so it stays put when it is no longer joined. */
export function settleLine(line: LineEl, els: Els, keep: (id: string) => boolean = () => false): LineEl {
  const { a, b } = lineEnds(line, els)
  return {
    ...line, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y,
    from: line.from && keep(line.from) ? line.from : null, to: line.to && keep(line.to) ? line.to : null,
  }
}
