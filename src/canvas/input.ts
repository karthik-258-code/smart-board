import { LINE } from '../draw/text.ts'
import { player } from '../lang/player.ts'
import { pageEls, topZ } from '../model/doc.ts'
import { boundsOf, boundsOfAll, centreOf, contains, cutStroke, hits, lineEnds, overlaps, packStroke, rectFrom, rotate, scaleEl, settleLine, strokePoints, toBoard, zoomAt } from '../model/geometry.ts'
import { newId } from '../model/ids.ts'
import { recognise } from '../model/recognise.ts'
import type { El, LineEl, Point, Rect, ShapeEl, TextEl } from '../model/types.ts'
import { addEls, copyable, duplicate, fitTextBox, make, mayEdit, removeIds, selectedEls } from '../ui/actions.ts'
import { board, currentPage, draft, EMPTY_DRAFT, RULER, ui, type Tool } from '../ui/state.ts'
import { frameOf, handlesOf, keepsShape, placeOf, type HandleName } from './frame.ts'

/** Turns pointer, pen and touch input into changes on the board. */
type Gesture = { move?: (p: Point, e: PointerEvent) => void; up?: (p: Point, e: PointerEvent) => void; cancel?: () => void }

export const hooks: { pointer: ((p: Point, laser: boolean) => void) | null } = { pointer: null }
const JOINABLE = new Set<El['type']>(['shape', 'text', 'note', 'image', 'data', 'code', 'plot', 'quiz'])
const TAP = 5
const TOLERANCE = 7

let count = 0
const stepKey = (name: string) => `${name}:${(count += 1)}`
const prefs = () => ui.get().prefs
const zoom = () => ui.get().view.zoom
const pageList = () => pageEls(board.doc, currentPage().id)
const resetDraft = () => draft.set({ ...EMPTY_DRAFT, trail: draft.get().trail })

/** The object under a point, the topmost first. */
export function pick(p: Point, filter: (el: El) => boolean = () => true): El | null {
  const list = pageList()
  for (let i = list.length - 1; i >= 0; i -= 1) if (filter(list[i]) && hits(list[i], p, TOLERANCE / zoom(), board.doc.els)) return list[i]
  return null
}
const joinTarget = (p: Point, not?: string | null) => pick(p, (el) => JOINABLE.has(el.type) && !el.locked && el.id !== not)
const withGroup = (el: El): string[] => (el.group ? pageList().filter((other) => other.group === el.group).map((other) => other.id) : [el.id])
const snapped = (p: Point, e: PointerEvent): Point => (prefs().snap && !e.ctrlKey ? { x: Math.round(p.x / 20) * 20, y: Math.round(p.y / 20) * 20 } : p)

export function act(id: string, action: string) {
  const el = board.doc.els[id]
  if (el?.type === 'quiz') { ui.set({ popover: `quiz:${id}` }); return }
  if (el?.type !== 'code') return
  const step = player.get(el)?.step ?? 0
  if (action === 'run') player.start(el)
  else if (action === 'play') player.toggle(el)
  else player.go(el, action === 'first' ? 0 : step + (action === 'next' ? 1 : -1))
}

export function startEditing(el: El) {
  if (el.locked || !mayEdit()) return
  if (el.type === 'text' || el.type === 'note' || el.type === 'shape' || el.type === 'line') ui.set({ editing: el.id, selected: [el.id], tool: 'select', popover: null })
  else if (el.type !== 'stroke' && el.type !== 'image') ui.set({ selected: [el.id], tool: 'select', panel: 'edit' })
}

function pan(sx: number, sy: number): Gesture {
  const { view } = ui.get()
  draft.set({ cursor: 'grabbing' })
  return {
    move: (_, e) => { const s = local(e); ui.set({ view: { ...view, x: view.x - (s.x - sx) / view.zoom, y: view.y - (s.y - sy) / view.zoom } }) },
    up: resetDraft, cancel: resetDraft,
  }
}

// Drawing

/** A line that begins next to the ruler runs along its edge. */
function alongRuler(start: Point): (p: Point) => Point {
  const { ruler, rulerPose, view } = ui.get()
  if (!ruler) return (p) => p
  const c = toBoard(view, rulerPose.x, rulerPose.y)
  const s = rotate(start, c, -rulerPose.angle)
  const half = RULER.width / 2 / view.zoom
  const side = s.y < c.y ? -1 : 1
  if (Math.abs(s.x - c.x) > RULER.length / 2 / view.zoom || Math.abs(s.y - c.y - side * half) > 24 / view.zoom) return (p) => p
  const edge = c.y + side * (half + prefs().penSize / 2)
  return (p) => rotate({ x: rotate(p, c, -rulerPose.angle).x, y: edge }, c, rulerPose.angle)
}

function drawStroke(start: Point, e: PointerEvent): Gesture {
  const { penColor, penSize, highlighterColor, highlighterSize, tidy } = prefs()
  const highlighter = ui.get().tool === 'highlighter'
  const style = { color: highlighter ? highlighterColor : penColor, size: (highlighter ? highlighterSize : penSize), pen: highlighter ? 'highlighter' as const : 'pen' as const }
  const pressure = (event: PointerEvent) => (event.pointerType === 'pen' && event.pressure > 0 ? Math.round(event.pressure * 100) / 100 : 0.5)
  const guide = alongRuler(start)
  const first = guide(start)
  const pts = [first.x, first.y, pressure(e)]
  const show = () => draft.set({ stroke: { ...style, pts: [...pts] } })
  show()
  return {
    move(_, event) {
      if (event.shiftKey) {
        const at = guide(point(event))
        pts.splice(3, Infinity, at.x, at.y, pts[2])
      } else for (const each of samples(event)) {
        const at = guide(point(each))
        const n = pts.length
        if (Math.hypot(at.x - pts[n - 3], at.y - pts[n - 2]) * zoom() >= 1.2) pts.push(at.x, at.y, pressure(each))
      }
      show()
    },
    up() {
      resetDraft()
      if (!mayEdit()) return
      const guess = tidy && !highlighter ? recognise(strokePoints(pts)) : null
      const z = topZ(board.doc, currentPage().id)
      if (guess?.type === 'line') addEls([make({ type: 'line', color: style.color, size: style.size, dash: 'solid', heads: 'none', bend: 0, from: null, to: null, text: '', w: guess.b.x - guess.a.x, h: guess.b.y - guess.a.y }, guess.a, z)], false)
      else if (guess) addEls([make({ type: 'shape', shape: guess.shape, color: style.color, fill: 'none', size: style.size, dash: 'solid', text: '', font: 24, w: guess.box.w, h: guess.box.h }, guess.box, z)], false)
      else { const { x, y, ...rest } = packStroke(pts); addEls([make({ type: 'stroke', ...style, ...rest }, { x, y }, z)], false) }
    },
    cancel: resetDraft,
  }
}

function erase(start: Point): Gesture {
  const part = prefs().eraser === 'part'
  const r = 14 / zoom()
  const key = stepKey('erase')
  let last = start
  const rub = (to: Point) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - last.x, to.y - last.y) / (r * 0.8)))
    for (let i = 1; i <= steps; i += 1) {
      const p = { x: last.x + ((to.x - last.x) * i) / steps, y: last.y + ((to.y - last.y) * i) / steps }
      const near: Rect = { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }
      const gone: string[] = []
      const pieces: El[] = []
      for (const el of pageList()) {
        if (el.locked || !overlaps(near, grown(boundsOf(el, board.doc.els), el.type === 'stroke' ? el.size : 2))) continue
        if (!part) { if (hits(el, p, r, board.doc.els)) gone.push(el.id); continue }
        if (el.type !== 'stroke') continue
        const left = cutStroke(el, p, r)
        if (!left) continue
        gone.push(el.id)
        for (const pts of left) pieces.push({ ...el, ...packStroke(pts), id: newId(), rot: 0 })
      }
      if (gone.length) { removeIds(gone, key); board.setEls(pieces, key) }
    }
    last = to
    draft.set({ eraser: { at: to, r } })
  }
  if (!mayEdit()) return {}
  rub(start)
  return { move: rub, up: resetDraft, cancel: resetDraft }
}
const grown = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 })

function drawShape(start: Point, e: PointerEvent): Gesture {
  const { shape, shapeColor, fill, dash, lineSize } = prefs()
  const from = snapped(start, e)
  const el = make({ type: 'shape', shape, color: shapeColor, fill, dash, size: lineSize, text: '', font: 24, w: 0, h: 0 }, from) as ShapeEl
  return {
    move(p, event) {
      const to = snapped(p, event)
      if (event.shiftKey) { const side = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)); to.x = from.x + side * (Math.sign(to.x - from.x) || 1); to.y = from.y + side * (Math.sign(to.y - from.y) || 1) }
      Object.assign(el, rectFrom(from, to))
      draft.set({ el: { ...el } })
    },
    up() {
      resetDraft()
      // A tap places a shape of a useful size instead of an invisible one.
      if (Math.max(el.w, el.h) * zoom() < 8) Object.assign(el, { x: from.x - 80, y: from.y - 55, w: 160, h: 110 })
      addEls([{ ...el, w: Math.max(el.w, 6), h: Math.max(el.h, 6) }])
    },
    cancel: resetDraft,
  }
}

function drawLine(start: Point, e: PointerEvent): Gesture {
  const { shapeColor, dash, lineSize, heads } = prefs()
  const from = joinTarget(start)
  const a = from ? start : snapped(start, e)
  const el = make({ type: 'line', color: shapeColor, size: lineSize, dash, heads, bend: 0, from: from?.id ?? null, to: null, text: '', w: 0, h: 0 }, a) as LineEl
  return {
    move(p, event) { draft.set(placeEnd(el, 'b', p, event)) },
    up() {
      const line = draft.get().el as LineEl | null
      resetDraft()
      if (line && Math.hypot(line.w, line.h) * zoom() > 8) addEls([line])
    },
    cancel: resetDraft,
  }
}
function placeEnd(line: LineEl, end: 'a' | 'b', p: Point, e: PointerEvent): { el: LineEl; target: string | null } {
  const other = end === 'a' ? { x: line.x + line.w, y: line.y + line.h } : { x: line.x, y: line.y }
  const target = e.ctrlKey ? null : joinTarget(p, end === 'a' ? line.to : line.from)
  let at = target ? p : snapped(p, e)
  if (e.shiftKey && !target) {
    const angle = Math.round(Math.atan2(at.y - other.y, at.x - other.x) / (Math.PI / 12)) * (Math.PI / 12)
    const length = Math.hypot(at.x - other.x, at.y - other.y)
    at = { x: other.x + Math.cos(angle) * length, y: other.y + Math.sin(angle) * length }
  }
  const el = end === 'a' ? { ...line, x: at.x, y: at.y, w: other.x - at.x, h: other.y - at.y, from: target?.id ?? null } : { ...line, w: at.x - line.x, h: at.y - line.y, to: target?.id ?? null }
  return { el, target: target?.id ?? null }
}

export function newText(at: Point) {
  if (!mayEdit()) return
  const { font, penColor } = prefs()
  const el = make({ type: 'text', text: '', color: penColor, font, align: 'left', w: font * 0.6, h: font * LINE }, { x: at.x, y: at.y - (font * LINE) / 2 }) as TextEl
  // It joins the board with its first letter, so an abandoned text leaves nothing behind.
  draft.set({ el })
  ui.set({ editing: el.id, selected: [], tool: 'select', popover: null })
}
function newNote(at: Point) {
  const { paper } = prefs()
  const el = make({ type: 'note', text: '', paper, font: 26, w: 200, h: 200 }, { x: at.x - 100, y: at.y - 100 })
  if (!mayEdit()) return
  addEls([el])
  ui.set({ editing: el.id })
}

function laser(start: Point): Gesture {
  const add = (p: Point) => {
    draft.set({ trail: [...draft.get().trail, { ...p, time: performance.now() }] })
    hooks.pointer?.(p, true)
    fade()
  }
  add(start)
  return { move: add }
}
let fading = 0
function fade() {
  if (fading) return
  const tick = () => {
    const trail = draft.get().trail.filter((p) => performance.now() - p.time < 900)
    draft.set({ trail })
    fading = trail.length ? requestAnimationFrame(tick) : 0
  }
  fading = requestAnimationFrame(tick)
}

// Selecting and changing

function marquee(start: Point, add: string[]): Gesture {
  return {
    move(p) {
      const box = rectFrom(start, p)
      const inside = pageList().filter((el) => !el.locked && (['stroke', 'line'].includes(el.type) ? contains(box, boundsOf(el, board.doc.els)) || touches(el, box) : overlaps(box, boundsOf(el, board.doc.els)) && !contains(boundsOf(el, board.doc.els), box)))
      draft.set({ box })
      ui.set({ selected: [...new Set([...add, ...inside.flatMap(withGroup)])] })
    },
    up: resetDraft, cancel: resetDraft,
  }
}
function touches(el: El, box: Rect): boolean {
  if (el.type === 'line') { const { a, b, mid } = lineEnds(el, board.doc.els); return [a, b, mid].some((p) => contains(box, { ...p, w: 0, h: 0 })) }
  return el.type === 'stroke' && strokePoints(el.pts).some((p) => contains(box, { ...rotate({ x: p.x + el.x, y: p.y + el.y }, centreOf(el), el.rot), w: 0, h: 0 }))
}

function drag(start: Point, copy: boolean): Gesture {
  if (!mayEdit()) return {}
  if (copy) duplicate(0)
  const key = stepKey('drag')
  const ids = new Set(ui.get().selected)
  const own = copyable(selectedEls().filter((el) => !el.locked)).map((el, i) => {
    // A line whose objects move along with it, or that is not dragged on its own, stays joined.
    const original = selectedEls().filter((each) => !each.locked)[i]
    return el.type === 'line' && original.type === 'line' && (!original.from || ids.has(original.from)) && (!original.to || ids.has(original.to)) ? original : el
  })
  const before = boundsOfAll(own, board.doc.els)
  const others = pageList().filter((el) => !ids.has(el.id) && el.type !== 'line' && el.type !== 'stroke').map((el) => boundsOf(el, board.doc.els))
  if (!before) return {}
  return {
    move(p, e) {
      let dx = p.x - start.x
      let dy = p.y - start.y
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      const guides: Array<{ a: Point; b: Point }> = []
      if (prefs().snap && !e.ctrlKey) { dx = Math.round((before.x + dx) / 20) * 20 - before.x; dy = Math.round((before.y + dy) / 20) * 20 - before.y } else if (!e.ctrlKey && !e.shiftKey) {
        const box = { ...before, x: before.x + dx, y: before.y + dy }
        const sx = lineUp(box, others, 'x')
        const sy = lineUp(box, others, 'y')
        dx += sx?.by ?? 0
        dy += sy?.by ?? 0
        if (sx) guides.push({ a: { x: sx.at, y: Math.min(box.y, sx.with.y) }, b: { x: sx.at, y: Math.max(box.y + box.h, sx.with.y + sx.with.h) } })
        if (sy) guides.push({ a: { x: Math.min(box.x, sy.with.x), y: sy.at }, b: { x: Math.max(box.x + box.w, sy.with.x + sy.with.w), y: sy.at } })
      }
      draft.set({ guides, cursor: 'grabbing' })
      board.setEls(own.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy })), key)
    },
    up: resetDraft,
    cancel() { resetDraft(); board.setEls(own, key) },
  }
}
function lineUp(box: Rect, others: Rect[], axis: 'x' | 'y') {
  const size = axis === 'x' ? 'w' : 'h'
  const spots = (r: Rect) => [r[axis], r[axis] + r[size] / 2, r[axis] + r[size]]
  let best: { by: number; at: number; with: Rect } | null = null
  let reach = 6 / zoom()
  for (const other of others) for (const a of spots(box)) for (const b of spots(other)) {
    if (Math.abs(b - a) < reach) { reach = Math.abs(b - a); best = { by: b - a, at: b, with: other } }
  }
  return best
}

function moveHandle(name: HandleName, start: Point): Gesture {
  if (!mayEdit()) return {}
  const els = selectedEls()
  const key = stepKey('resize')
  const all = board.doc.els
  const cancel = () => { resetDraft(); board.setEls(els, key) }
  const only = els.length === 1 ? els[0] : null
  if (only?.type === 'line') {
    if (name === 'bend') return {
      move(p) {
        const { a, b } = lineEnds({ ...only, bend: 0 }, all)
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const bend = ((p.y - (a.y + b.y) / 2) * (b.x - a.x) - (p.x - (a.x + b.x) / 2) * (b.y - a.y)) / length
        board.setEls([{ ...only, bend: Math.abs(bend) * zoom() < 7 ? 0 : bend }], key)
      },
      up: resetDraft, cancel,
    }
    const loose = settleLine(only, all, (id) => id === (name === 'a' ? only.to : only.from))
    return { move(p, e) { const { el, target } = placeEnd(loose, name as 'a' | 'b', p, e); draft.set({ target }); board.setEls([el], key) }, up: resetDraft, cancel }
  }
  const frame = frameOf(els, all)!
  const c = centreOf(frame)
  if (name === 'rotate') {
    const from = Math.atan2(start.y - c.y, start.x - c.x)
    return {
      move(p, e) {
        let turn = Math.atan2(p.y - c.y, p.x - c.x) - from
        const step = Math.PI / 12
        const total = frame.rot + turn
        const quarter = Math.round(total / (Math.PI / 2)) * (Math.PI / 2)
        if (e.shiftKey) turn = Math.round(total / step) * step - frame.rot
        else if (Math.abs(total - quarter) < 0.05) turn = quarter - frame.rot
        draft.set({ cursor: 'grabbing' })
        board.setEls(els.map((el): El => {
          if (el.type === 'line') { const a = rotate(el, c, turn); const b = rotate({ x: el.x + el.w, y: el.y + el.h }, c, turn); return { ...el, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y } }
          const at = rotate(centreOf(el), c, turn)
          return { ...el, x: at.x - el.w / 2, y: at.y - el.h / 2, rot: Math.atan2(Math.sin(el.rot + turn), Math.cos(el.rot + turn)) }
        }), key)
      },
      up: resetDraft, cancel,
    }
  }
  const [fx, fy] = placeOf(name)
  return {
    move(p, e) {
      // Work in the object's own upright frame, with the opposite corner held still.
      const at = rotate(snapped(p, e), c, -frame.rot)
      let w = fx === 0.5 ? frame.w : Math.max(10, fx ? at.x - frame.x : frame.x + frame.w - at.x)
      let h = fy === 0.5 ? frame.h : Math.max(10, fy ? at.y - frame.y : frame.y + frame.h - at.y)
      const side = fx === 0.5 || fy === 0.5
      if (!side && (keepsShape(els) || e.shiftKey)) { const k = Math.max(w / Math.max(frame.w, 1), h / Math.max(frame.h, 1)); w = frame.w * k; h = frame.h * k }
      const box = { x: fx ? frame.x : frame.x + frame.w - w, y: fy ? frame.y : frame.y + frame.h - h, w, h }
      if (fx === 0.5) box.x = frame.x
      if (fy === 0.5) box.y = frame.y
      const next = els.map((el): El => {
        if (el.type === 'text' && side) return fitTextBox({ ...el, x: box.x, w }, false)
        return scaleEl(el, frame, box)
      })
      if (only && frame.rot) {
        const centre = rotate(centreOf(next[0]), c, frame.rot)
        next[0] = { ...next[0], x: centre.x - next[0].w / 2, y: centre.y - next[0].h / 2 }
      }
      board.setEls(next, key)
    },
    up: resetDraft, cancel,
  }
}

function select(p: Point, e: PointerEvent, target: Element | null): Gesture {
  const { selected } = ui.get()
  const handle = handleAt(local(e), e.pointerType !== 'mouse')
  if (handle) return whenMoved(p, () => moveHandle(handle, p), () => undefined)
  const el = pick(p)
  if (!el) {
    if (!e.shiftKey) ui.set({ selected: [] })
    return marquee(p, e.shiftKey ? selected : [])
  }
  const ids = withGroup(el)
  const was = selected.includes(el.id)
  if (el.locked) return whenMoved(p, () => { ui.set({ selected: [] }); return marquee(p, []) }, () => ui.set({ selected: ids }))
  if (e.shiftKey) { ui.set({ selected: was ? selected.filter((id) => !ids.includes(id)) : [...selected, ...ids] }); return {} }
  if (!was) ui.set({ selected: ids })
  const cell = target?.closest('[data-cell]')?.getAttribute('data-cell')
  return whenMoved(p, () => drag(p, e.altKey), () => {
    if (selected.length > 1) ui.set({ selected: ids })
    else if (was && el.type === 'data' && cell && mayEdit()) board.setEls([{ ...el, marks: el.marks.includes(cell) ? el.marks.filter((mark) => mark !== cell) : [...el.marks, cell] }])
  })
}
function handleAt(s: Point, finger: boolean): HandleName | null {
  const { editing, view } = ui.get()
  if (editing) return null
  const reach = finger ? 22 : 11
  let best: HandleName | null = null
  let near = reach
  for (const handle of handlesOf(selectedEls(), board.doc.els, view)) {
    const d = Math.hypot(handle.at.x - s.x, handle.at.y - s.y)
    if (d <= near) { near = d; best = handle.name }
  }
  return best
}
/** Holds back until the pointer has really moved, so a shaky tap does not shift anything. */
function whenMoved(start: Point, begin: () => Gesture, tap: () => void): Gesture {
  let going: Gesture | null = null
  return {
    move(p, e) {
      if (!going && Math.hypot(p.x - start.x, p.y - start.y) * zoom() < TAP) return
      going ??= begin()
      going.move?.(p, e)
    },
    up(p, e) { if (going) going.up?.(p, e); else tap() },
    cancel() { going?.cancel?.() },
  }
}

// Wiring

let surface: HTMLElement | null = null
/** Position inside the drawing area. It is measured each time, so bars, scrolling and scaling cannot shift the pen. */
function local(e: { clientX: number; clientY: number }): Point {
  const box = surface!.getBoundingClientRect()
  return { x: ((e.clientX - box.left) * surface!.offsetWidth) / (box.width || 1), y: ((e.clientY - box.top) * surface!.offsetHeight) / (box.height || 1) }
}
const point = (e: { clientX: number; clientY: number }): Point => { const s = local(e); return toBoard(ui.get().view, s.x, s.y) }
const samples = (e: PointerEvent): PointerEvent[] => { const list = e.getCoalescedEvents?.() ?? []; return list.length ? list : [e] }

export function attach(element: HTMLElement): () => void {
  surface = element
  let gesture: Gesture | null = null
  let owner = -1
  let space = false
  let sawPen = 0
  let down = { x: 0, y: 0, time: 0, action: null as { id: string; name: string } | null }
  let lastTap = { x: 0, y: 0, time: 0 }
  const fingers = new Map<number, Point>()
  let pinch: { distance: number; at: Point; zoom: number; board: Point } | null = null

  const stop = (cancelled: boolean, e?: PointerEvent) => {
    const active = gesture
    gesture = null
    owner = -1
    if (cancelled || !e) active?.cancel?.()
    else active?.up?.(point(e), e)
  }
  const startPinch = () => {
    const [a, b] = [...fingers.values()]
    const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, at, zoom: zoom(), board: toBoard(ui.get().view, at.x, at.y) }
  }

  const onDown = (e: PointerEvent) => {
    const target = e.target as Element
    if (target.closest('[data-ui]')) return
    if (e.pointerType === 'mouse' && e.button > 1) return
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur()
    if (ui.get().popover) ui.set({ popover: null })
    const s = local(e)
    if (e.pointerType === 'pen') sawPen = Date.now()
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, s)
      if (fingers.size === 2) { stop(true); startPinch(); return }
      if (fingers.size > 2) return
    }
    if (gesture) return
    try { element.setPointerCapture(e.pointerId) } catch { /* The pointer may be gone already. */ }
    owner = e.pointerId
    const p = point(e)
    const { tool } = ui.get()
    const button = target.closest('[data-action]')
    down = { ...s, time: Date.now(), action: button ? { id: button.closest('[data-id]')!.getAttribute('data-id')!, name: button.getAttribute('data-action')! } : null }
    // While somebody works with a pen, a resting hand or finger moves the board instead of drawing on it.
    const palm = e.pointerType === 'touch' && Date.now() - sawPen < 60_000 && ['pen', 'highlighter', 'eraser', 'shape', 'line', 'note', 'text'].includes(tool)
    if (space || e.button === 1 || tool === 'hand' || palm) gesture = pan(s.x, s.y)
    // The other end of many pens is an eraser.
    else if (e.pointerType === 'pen' && (e.buttons & 32)) gesture = erase(p)
    else if (down.action) gesture = whenMoved(p, () => begin(tool, p, e, target), () => undefined)
    else gesture = begin(tool, p, e, target)
  }
  const begin = (tool: Tool, p: Point, e: PointerEvent, target: Element): Gesture => {
    switch (tool) {
      case 'pen': case 'highlighter': return drawStroke(p, e)
      case 'eraser': return erase(p)
      case 'shape': return drawShape(p, e)
      case 'line': return drawLine(p, e)
      case 'laser': return laser(p)
      case 'text': return { up: (at) => { const el = pick(at, (each) => each.type === 'text' && !each.locked); if (el) startEditing(el); else newText(at) } }
      case 'note': return { up: newNote }
      default: return select(p, e, target)
    }
  }
  const onMove = (e: PointerEvent) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, local(e))
    if (pinch) {
      if (fingers.size < 2) return
      const [a, b] = [...fingers.values()]
      const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const next = zoomAt({ x: 0, y: 0, zoom: pinch.zoom }, 0, 0, (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance).zoom
      ui.set({ view: { x: pinch.board.x - at.x / next, y: pinch.board.y - at.y / next, zoom: next } })
      return
    }
    if (e.pointerId === owner) gesture?.move?.(point(e), e)
    else if (!gesture && ui.get().tool === 'eraser') draft.set({ eraser: { at: point(e), r: 14 / zoom() } })
    if (ui.get().tool !== 'laser' || !gesture) hooks.pointer?.(point(e), false)
  }
  const onUp = (e: PointerEvent) => {
    fingers.delete(e.pointerId)
    if (pinch) { if (fingers.size === 0) pinch = null; return }
    if (e.pointerId !== owner) return
    const s = local(e)
    const tapped = Math.hypot(s.x - down.x, s.y - down.y) < TAP * 2
    stop(false, e)
    if (!tapped) return
    if (down.action) { act(down.action.id, down.action.name); return }
    const twice = Date.now() - lastTap.time < 400 && Math.hypot(s.x - lastTap.x, s.y - lastTap.y) < 20
    lastTap = twice ? { x: 0, y: 0, time: 0 } : { ...s, time: Date.now() }
    if (twice && ui.get().tool === 'select' && !e.shiftKey) { const el = pick(point(e)); if (el) startEditing(el); else newText(point(e)) }
  }
  const onCancel = (e: PointerEvent) => {
    fingers.delete(e.pointerId)
    if (pinch && fingers.size === 0) pinch = null
    if (e.pointerId === owner) stop(true)
  }
  const onLeave = () => { if (!gesture && draft.get().eraser) draft.set({ eraser: null }) }
  const onWheel = (e: WheelEvent) => {
    if ((e.target as Element).closest('[data-ui]')) return
    e.preventDefault()
    const { view } = ui.get()
    const s = local(e)
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1
    if (e.ctrlKey || e.metaKey) ui.set({ view: zoomAt(view, s.x, s.y, view.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.008)) })
    else {
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
      ui.set({ view: { ...view, x: view.x + (dx * unit) / view.zoom, y: view.y + (dy * unit) / view.zoom } })
    }
  }
  const typing = (e: Event) => (e.target as Element).closest?.('input, textarea, select, button, [contenteditable]')
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space' && !typing(e)) { e.preventDefault(); space = e.type === 'keydown'; if (!gesture) draft.set({ cursor: space ? 'grab' : null }) }
    if (e.type === 'keydown' && e.key === 'Escape' && gesture) { e.stopImmediatePropagation(); stop(true) }
  }
  const onBlur = () => { space = false; fingers.clear(); pinch = null; if (gesture) stop(true); draft.set({ cursor: null }) }
  const still = (e: Event) => e.preventDefault()

  element.addEventListener('pointerdown', onDown)
  element.addEventListener('pointermove', onMove)
  element.addEventListener('pointerup', onUp)
  element.addEventListener('pointercancel', onCancel)
  element.addEventListener('pointerleave', onLeave)
  element.addEventListener('wheel', onWheel, { passive: false })
  element.addEventListener('contextmenu', still)
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKey)
  window.addEventListener('blur', onBlur)
  return () => {
    element.removeEventListener('pointerdown', onDown)
    element.removeEventListener('pointermove', onMove)
    element.removeEventListener('pointerup', onUp)
    element.removeEventListener('pointercancel', onCancel)
    element.removeEventListener('pointerleave', onLeave)
    element.removeEventListener('wheel', onWheel)
    element.removeEventListener('contextmenu', still)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('keyup', onKey)
    window.removeEventListener('blur', onBlur)
  }
}
export const dropPoint = point
/** For hover cursors. */
export const cursorAt = (e: { clientX: number; clientY: number }): string | null => {
  const s = local(e)
  const found = handlesOf(selectedEls(), board.doc.els, ui.get().view).find((handle) => Math.hypot(handle.at.x - s.x, handle.at.y - s.y) <= 11)
  return found?.cursor ?? (pick(point(e)) ? 'move' : null)
}
