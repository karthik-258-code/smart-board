import { MARKER_COLOURS, present, togglePanel } from './TopBar.tsx'
import { duplicate, group, nudge, order, remove, selectAll, showAll, turnPage, zoomBy } from './actions.ts'
import { startEditing } from '../canvas/input.ts'
import { stopReplay } from './replay.ts'
import { board, setPrefs, ui, type Tool } from './state.ts'
import { tidyUi } from './actions.ts'

const TOOLS: Record<string, Tool> = { v: 'select', h: 'hand', p: 'pen', i: 'highlighter', e: 'eraser', s: 'shape', l: 'line', t: 'text', n: 'note', k: 'laser' }

export function onKey(e: KeyboardEvent) {
  const target = e.target as Element
  if (target.closest?.('input, textarea, select, dialog, [contenteditable]')) return
  const state = ui.get()
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  const done = () => e.preventDefault()
  if (e.ctrlKey || e.metaKey) {
    if (e.altKey) return
    if (key === 'z') { done(); if (e.shiftKey) board.redo(); else board.undo(); tidyUi() }
    else if (key === 'y') { done(); board.redo(); tidyUi() }
    else if (key === 'd') { done(); duplicate() }
    else if (key === 'g') { done(); if (state.selected.length > 1) group() }
    else if (key === 'a') { done(); selectAll() }
    return
  }
  if (e.altKey) return
  if (key === 'Escape') {
    if (state.replay !== null) stopReplay()
    else if (state.popover) ui.set({ popover: null })
    else if (state.selected.length) ui.set({ selected: [] })
    else if (state.panel) ui.set({ panel: null })
    else if (state.spotlight) ui.set({ spotlight: false })
    else if (state.presenting) present(false)
    else ui.set({ tool: 'select' })
    return
  }
  if (key === 'F5' && !e.shiftKey) { done(); if (!state.presenting) present(true); return }
  if (key === 'PageDown') { done(); turnPage(1); return }
  if (key === 'PageUp') { done(); turnPage(-1); return }
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  if (arrows[key]) {
    if (target.closest?.('[role="slider"], .instrument')) return
    if (state.selected.length) { done(); const by = e.shiftKey ? 20 : 2; nudge(arrows[key][0] * by, arrows[key][1] * by) }
    else if (state.presenting && arrows[key][0]) { done(); turnPage(arrows[key][0] as -1 | 1) }
    return
  }
  // A focused button keeps Enter and Space for itself.
  if (target.closest?.('button') && (key === 'Enter' || key === ' ')) return
  if (key === 'Delete' || key === 'Backspace') { done(); remove(); return }
  if (key === 'Enter' && state.selected.length === 1) { const el = board.doc.els[state.selected[0]]; if (el) { done(); startEditing(el) } return }
  if (key === '?') { done(); togglePanel('help'); return }
  if (key === '0') { showAll(); return }
  if (key === '+' || key === '=') { zoomBy(1.25); return }
  if (key === '-') { zoomBy(1 / 1.25); return }
  if (key === ']') { order('front'); return }
  if (key === '[') { order('back'); return }
  const colour = MARKER_COLOURS[Number(key) - 1]
  if (colour) { setPrefs({ penColor: colour }); ui.set({ tool: 'pen', popover: null, selected: [] }); return }
  if (Object.hasOwn(TOOLS, key)) { done(); ui.set({ tool: TOOLS[key], popover: null, ...(key === 'v' ? {} : { selected: [] }) }) }
}
