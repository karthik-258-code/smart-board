import { useSyncExternalStore } from 'react'
import { newDoc, pageEls, sortedPages } from '../model/doc.ts'
import { boundsOfAll, fitView } from '../model/geometry.ts'
import { BoardStore } from '../model/store.ts'
import type { Color, Dash, El, Heads, Page, Point, Rect, ShapeKind, View } from '../model/types.ts'

export type Tool = 'select' | 'hand' | 'pen' | 'highlighter' | 'eraser' | 'shape' | 'line' | 'text' | 'note' | 'laser'
export type Panel = 'pages' | 'boards' | 'share' | 'help' | 'picker' | 'edit' | null

/** Remembered between visits. */
export type Prefs = {
  theme: 'system' | 'light' | 'dark'
  penColor: Color; penSize: number; tidy: boolean
  highlighterColor: Color; highlighterSize: number
  eraser: 'object' | 'part'
  shape: ShapeKind; shapeColor: Color; fill: Color | 'none'; dash: Dash; lineSize: number
  heads: Heads; paper: Color; font: number
  snap: boolean; name: string; names: string
}
const DEFAULTS: Prefs = {
  theme: 'system', penColor: 'ink', penSize: 5, tidy: false, highlighterColor: '#ffd21f', highlighterSize: 26, eraser: 'object',
  shape: 'rect', shapeColor: 'ink', fill: 'none', dash: 'solid', lineSize: 4, heads: 'end', paper: '#ffe07a', font: 32, snap: false, name: '', names: '',
}

export type Pose = { x: number; y: number; angle: number }
export const RULER = { length: 620, width: 78 }

export type Ui = {
  ready: boolean
  tool: Tool; page: string; view: View; size: { w: number; h: number }
  selected: string[]
  editing: string | null
  panel: Panel
  popover: string | null
  presenting: boolean
  spotlight: boolean; curtain: boolean; ruler: boolean; protractor: boolean; timer: boolean; recording: boolean
  /** How many objects of the page have been drawn again so far, with a fraction for the one in progress. */
  replay: number | null
  toast: { text: string; bad: boolean; at: number } | null
  saved: 'yes' | 'no' | 'failed'
  /** Middle of the ruler on screen and its angle in radians. */
  rulerPose: Pose; protractorPose: Pose
  prefs: Prefs
}

const PREFS_KEY = 'smart-board-settings'
function readPrefs(): Prefs {
  const prefs = { ...DEFAULTS }
  try {
    const stored = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')
    for (const key of Object.keys(DEFAULTS) as Array<keyof Prefs>) if (typeof stored[key] === typeof DEFAULTS[key]) Object.assign(prefs, { [key]: stored[key] })
  } catch { /* Damaged or blocked storage: start with the defaults. */ }
  return prefs
}

export function createStore<T extends object>(value: T) {
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(patch: Partial<T>) {
      value = { ...value, ...patch }
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}

const first = newDoc()
export const board = new BoardStore(first)
export const ui = createStore<Ui>({
  ready: false, tool: 'pen', page: sortedPages(first)[0].id, view: { x: -600, y: -400, zoom: 1 }, size: { w: 1200, h: 800 },
  selected: [], editing: null, panel: null, popover: null, presenting: false, spotlight: false, curtain: false, ruler: false, protractor: false, timer: false, recording: false, replay: null, rulerPose: { x: 420, y: 260, angle: 0 }, protractorPose: { x: 460, y: 380, angle: 0 }, toast: null, saved: 'yes', prefs: readPrefs(),
})

/** Things that move with the pointer and are never saved. */
export type Draft = {
  stroke: { pts: number[]; color: Color; size: number; pen: 'pen' | 'highlighter' } | null
  el: El | null
  box: Rect | null
  guides: Array<{ a: Point; b: Point }>
  target: string | null
  eraser: { at: Point; r: number } | null
  trail: Array<Point & { time: number }>
  cursor: 'grab' | 'grabbing' | null
}
export const EMPTY_DRAFT: Draft = { stroke: null, el: null, box: null, guides: [], target: null, eraser: null, trail: [], cursor: null }
export const draft = createStore<Draft>(EMPTY_DRAFT)

export const useDoc = () => useSyncExternalStore(board.subscribe, board.getDoc)
export const useUi = <T,>(pick: (state: Ui) => T): T => useSyncExternalStore(ui.subscribe, () => pick(ui.get()))
export const useDraft = () => useSyncExternalStore(draft.subscribe, draft.get)

export function setPrefs(patch: Partial<Prefs>) {
  const prefs = { ...ui.get().prefs, ...patch }
  ui.set({ prefs })
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* Private windows may refuse; the choice still holds until the tab closes. */ }
}
let toastTimer: ReturnType<typeof setTimeout>
export function say(text: string, bad = false) {
  ui.set({ toast: { text, bad, at: Date.now() } })
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ui.set({ toast: null }), bad ? 8000 : 3500)
}

/** Each page remembers where it was last looked at. */
const views = new Map<string, View>()
export function currentPage(): Page {
  const pages = board.doc.pages
  return pages[ui.get().page] ?? sortedPages(board.doc)[0]
}
export function showPage(id: string, view?: View) {
  const state = ui.get()
  views.set(state.page, state.view)
  ui.set({ page: id, selected: [], editing: null, view: view ?? views.get(id) ?? wholePage(id) })
}
export const pageMargin = (width: number) => Math.min(60, width * 0.05)
function wholePage(id: string): View {
  const { w, h } = ui.get().size
  return fitView(boundsOfAll(pageEls(board.doc, id), board.doc.els), w, h, pageMargin(w))
}
export function forgetViews() { views.clear() }
export const canEdit = { now: true }
