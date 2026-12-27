import { dataBox } from '../draw/elements.tsx'
import { LINE, textWidth, wrapText } from '../draw/text.ts'
import { THEMES } from '../draw/theme.ts'
import { baseEl, cloneEls, newPage, pageEls, sortedPages, topZ } from '../model/doc.ts'
import { boundsOf, boundsOfAll, centreOf, fitView, overlaps, settleLine, toBoard, zoomAt } from '../model/geometry.ts'
import { newId } from '../model/ids.ts'
import type { Change, El, Page, Point, Rect, TextEl } from '../model/types.ts'
import { MAX_ELS, MAX_PAGES } from '../model/validate.ts'
import { board, canEdit, currentPage, pageMargin, say, showPage, ui } from './state.ts'

export const selectedEls = (): El[] => ui.get().selected.flatMap((id) => board.doc.els[id] ?? [])
export const centreOfView = (): Point => { const { view, size } = ui.get(); return toBoard(view, size.w / 2, size.h / 2) }

export function mayEdit(): boolean {
  if (!canEdit.now) say('The host has paused editing for everybody else.', true)
  return canEdit.now
}
const room = (count: number) => {
  if (Object.keys(board.doc.els).length + count <= MAX_ELS) return true
  say(`A board can hold ${MAX_ELS} objects. Start a new board, or erase something first.`, true)
  return false
}
export function addEls(els: El[], select = true) {
  if (els.length === 0 || !mayEdit() || !room(els.length)) return
  board.setEls(els)
  if (select) ui.set({ tool: 'select', selected: els.map((el) => el.id), popover: null })
}

/** A free place near the middle of the view, so new objects do not land on top of each other. */
export function freeSpot(w: number, h: number): Point {
  const c = centreOfView()
  const taken = pageEls(board.doc, currentPage().id).map((el) => boundsOf(el, board.doc.els))
  const start = { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) }
  for (let i = 0; i < 12; i += 1) {
    const spot: Rect = { x: start.x + i * 28, y: start.y + i * 28, w, h }
    if (!taken.some((box) => Math.abs(box.x - spot.x) < 14 && Math.abs(box.y - spot.y) < 14)) return spot
  }
  return start
}
type Fresh = El extends infer T ? (T extends El ? Omit<T, 'id' | 'page' | 'z' | 'rot' | 'opacity' | 'locked' | 'group' | 'x' | 'y'> : never) : never
export function make(fields: Fresh, at: Point, z = topZ(board.doc, currentPage().id)): El {
  return { ...baseEl(currentPage().id, z), x: at.x, y: at.y, ...fields } as El
}
/** Objects bigger than the screen are zoomed out to, so a new one is always seen whole. */
export function insert(fields: Fresh): El {
  const el = make(fields, freeSpot(fields.w, fields.h))
  addEls([el])
  const { view, size } = ui.get()
  const seen: Rect = { x: view.x, y: view.y, w: size.w / view.zoom, h: size.h / view.zoom }
  if (el.w > seen.w * 0.95 || el.h > seen.h * 0.85) showBox(el)
  return el
}

export function edit(change: (el: El) => El, key: string | null = null, els = selectedEls()) {
  if (!mayEdit()) return
  board.setEls(els.map((el) => fitContent(change(el), el)), key)
}
/** Keeps an object's box true to its contents after the contents change. */
export function fitContent(el: El, old: El): El {
  if (el.type === 'text' && old.type === 'text') {
    if (el.text === old.text && el.font === old.font && el.w === old.w) return el
    return fitTextBox(el, isLoose(old))
  }
  if (el.type === 'data' && old.type === 'data' && (el.src !== old.src || el.kind !== old.kind || el.title !== old.title || el.pointers !== old.pointers)) {
    const t = THEMES[currentPage().surface]
    const before = dataBox(old, t)
    const after = dataBox(el, t)
    const scale = Math.min(old.w / before.w, old.h / before.h) || 1
    return { ...el, w: after.w * scale, h: after.h * scale }
  }
  return el
}
const naturalWidth = (el: TextEl) => Math.max(el.font * 0.6, ...el.text.split('\n').map((line) => textWidth(line, el.font))) + 2
/** A text nobody has narrowed by hand keeps growing sideways as it is typed. */
export const isLoose = (el: TextEl) => el.text === '' || Math.abs(naturalWidth(el) - el.w) < 1
export function fitTextBox(el: TextEl, loose: boolean): TextEl {
  const w = loose ? Math.min(naturalWidth(el), Math.max(700, el.font * 18)) : el.w
  const x = el.align === 'center' ? el.x + (el.w - w) / 2 : el.align === 'right' ? el.x + el.w - w : el.x
  return { ...el, x, w, h: wrapText(el.text, el.font, w).length * el.font * LINE }
}

/** Deletes objects and leaves the lines that were joined to them where they are. */
export function removeIds(ids: string[], key: string | null = null) {
  const gone = new Set(ids)
  const { els } = board.doc
  const loose = Object.values(els).filter((el) => el.type === 'line' && !gone.has(el.id) && ((el.from && gone.has(el.from)) || (el.to && gone.has(el.to))))
  board.commit([
    ...loose.map((el): Change => ({ kind: 'el', id: el.id, before: el, after: el.type === 'line' ? settleLine(el, els, (id) => !gone.has(id)) : el })),
    ...ids.filter((id) => els[id]).map((id): Change => ({ kind: 'el', id, before: els[id], after: null })),
  ], key)
}
/** Copies that leave their joined object behind keep their present place. */
export function copyable(els: El[]): El[] {
  const ids = new Set(els.map((el) => el.id))
  return els.map((el) => (el.type === 'line' ? settleLine(el, board.doc.els, (id) => ids.has(id)) : el))
}
export function remove() {
  const ids = selectedEls().filter((el) => !el.locked).map((el) => el.id)
  if (ids.length === 0) { if (ui.get().selected.length) say('Unlock this object before you delete it.'); return }
  if (!mayEdit()) return
  removeIds(ids)
  ui.set({ selected: [], editing: null, popover: null })
}
export function duplicate(offset = 30): El[] {
  const els = selectedEls().sort((a, b) => a.z - b.z)
  const copies = cloneEls(copyable(els), currentPage().id, topZ(board.doc, currentPage().id), offset, offset).map((el) => ({ ...el, locked: false }))
  addEls(copies)
  return copies
}
export function selectAll() {
  ui.set({ tool: 'select', selected: pageEls(board.doc, currentPage().id).filter((el) => !el.locked).map((el) => el.id) })
}
export function order(to: 'front' | 'back') {
  if (!mayEdit()) return
  const els = selectedEls().sort((a, b) => a.z - b.z)
  const all = pageEls(board.doc, currentPage().id)
  const start = to === 'front' ? topZ(board.doc, currentPage().id) : (all[0]?.z ?? 1) - els.length
  board.setEls(els.map((el, i) => ({ ...el, z: start + i })))
}
export const isGrouped = (els: El[]) => els.length > 1 && !!els[0].group && els.every((el) => el.group === els[0].group)
export function group() {
  const els = selectedEls()
  const id = isGrouped(els) ? null : newId()
  edit((el) => ({ ...el, group: id }))
}
export function lock() {
  const on = !selectedEls().every((el) => el.locked)
  edit((el) => ({ ...el, locked: on }))
}
export function nudge(dx: number, dy: number) {
  edit((el) => (el.locked ? el : { ...el, x: el.x + dx, y: el.y + dy }), 'type:nudge')
}

export type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom' | 'spread-x' | 'spread-y'
export function align(how: Align) {
  if (!mayEdit()) return
  const els = selectedEls().filter((el) => !el.locked)
  // A group moves as one piece.
  const pieces = [...Map.groupBy(els, (el) => el.group ?? el.id).values()].map((list) => ({ list, box: boundsOfAll(list, board.doc.els)! }))
  const all = boundsOfAll(els, board.doc.els)
  if (!all || pieces.length < 2) return
  const across = how === 'spread-x'
  const start = across ? 'x' : 'y'
  const length = across ? 'w' : 'h'
  const spread = how === 'spread-x' || how === 'spread-y'
  if (spread) pieces.sort((a, b) => a.box[start] - b.box[start])
  const gap = spread ? (all[length] - pieces.reduce((sum, piece) => sum + piece.box[length], 0)) / (pieces.length - 1) : 0
  let at = all[start]
  board.setEls(pieces.flatMap(({ list, box }) => {
    let dx = 0, dy = 0
    if (how === 'left') dx = all.x - box.x
    if (how === 'centre') dx = all.x + all.w / 2 - box.x - box.w / 2
    if (how === 'right') dx = all.x + all.w - box.x - box.w
    if (how === 'top') dy = all.y - box.y
    if (how === 'middle') dy = all.y + all.h / 2 - box.y - box.h / 2
    if (how === 'bottom') dy = all.y + all.h - box.y - box.h
    if (spread) { if (across) dx = at - box.x; else dy = at - box.y; at += box[length] + gap }
    return list.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy }))
  }))
}

// Looking around

export function zoomBy(factor: number) {
  const { view, size } = ui.get()
  ui.set({ view: zoomAt(view, size.w / 2, size.h / 2, view.zoom * factor) })
}
export function showBox(box: Rect | null, maxZoom = 1.5) {
  const { size } = ui.get()
  ui.set({ view: fitView(box, size.w, size.h, pageMargin(size.w), maxZoom) })
}
export const showAll = () => showBox(boundsOfAll(pageEls(board.doc, currentPage().id), board.doc.els))
export function viewShowsNothing(): boolean {
  const { view, size } = ui.get()
  const seen = { x: view.x, y: view.y, w: size.w / view.zoom, h: size.h / view.zoom }
  const els = pageEls(board.doc, currentPage().id)
  return els.length > 0 && !els.some((el) => overlaps(boundsOf(el, board.doc.els), seen))
}
export const middleOf = (els: El[]) => { const box = boundsOfAll(els, board.doc.els); return box ? centreOf(box) : { x: 0, y: 0 } }

// Pages

export function addPage(els: El[] = [], page?: Page): Page | null {
  const pages = sortedPages(board.doc)
  if (!mayEdit() || !room(els.length)) return null
  if (pages.length >= MAX_PAGES) { say(`A board can hold ${MAX_PAGES} pages.`, true); return null }
  const here = pages.findIndex((p) => p.id === currentPage().id)
  const next = pages[here + 1]
  const order = next ? (pages[here].order + next.order) / 2 : pages[here].order + 1
  const fresh = page ? { ...page, order } : newPage(order, currentPage())
  board.commit([{ kind: 'page', id: fresh.id, before: null, after: fresh }, ...els.map((el): Change => ({ kind: 'el', id: el.id, before: null, after: { ...el, page: fresh.id } }))])
  showPage(fresh.id)
  return fresh
}
export function copyPage(id: string) {
  const page = board.doc.pages[id]
  showPage(id)
  const view = ui.get().view
  const added = addPage(cloneEls(pageEls(board.doc, id), id, 1, 0, 0), { ...page, id: newId() })
  if (added) ui.set({ view })
}
export function deletePage(id: string) {
  const pages = sortedPages(board.doc)
  if (pages.length < 2 || !mayEdit()) return
  const at = pages.findIndex((page) => page.id === id)
  if (ui.get().page === id) showPage((pages[at + 1] ?? pages[at - 1]).id)
  board.commit([...pageEls(board.doc, id).map((el): Change => ({ kind: 'el', id: el.id, before: el, after: null })), { kind: 'page', id, before: board.doc.pages[id], after: null }])
  say('Page deleted. Undo brings it back.')
}
export function movePage(id: string, by: -1 | 1) {
  const pages = sortedPages(board.doc)
  const at = pages.findIndex((page) => page.id === id)
  const other = pages[at + by]
  if (!other || !mayEdit()) return
  const beyond = pages[at + by * 2]
  board.setPage({ ...pages[at], order: beyond ? (other.order + beyond.order) / 2 : other.order + by })
}
export function turnPage(by: -1 | 1): boolean {
  const pages = sortedPages(board.doc)
  const next = pages[pages.findIndex((page) => page.id === currentPage().id) + by]
  if (next) showPage(next.id)
  return !!next
}
export function clearPage() {
  if (!mayEdit()) return
  board.removeEls(pageEls(board.doc, currentPage().id).filter((el) => !el.locked).map((el) => el.id))
  ui.set({ selected: [], editing: null, popover: null })
}
/** After an undo or somebody else's edit, the open page or selected objects may be gone. */
export function tidyUi() {
  const { doc } = board
  const state = ui.get()
  if (!doc.pages[state.page]) showPage(sortedPages(doc)[0].id)
  const selected = state.selected.filter((id) => doc.els[id])
  if (selected.length !== state.selected.length) ui.set({ selected })
  if (state.editing && !doc.els[state.editing]) ui.set({ editing: null })
}
