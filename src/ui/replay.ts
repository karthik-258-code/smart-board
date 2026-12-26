import { pageEls } from '../model/doc.ts'
import { board, currentPage, say, ui } from './state.ts'
import { showAll } from './actions.ts'

let frame = 0
/** Draws the page again in the order it was made. Long pages go faster, so it never takes more than half a minute. */
export function startReplay() {
  const els = pageEls(board.doc, currentPage().id)
  if (els.length === 0) { say('There is nothing on this page to draw again.'); return }
  stopReplay()
  ui.set({ selected: [], editing: null })
  showAll()
  const lengths = els.map((el) => (el.type === 'stroke' ? Math.min(1600, 250 + (el.pts.length / 3) * 12) : el.locked ? 50 : 450))
  const total = lengths.reduce((a, b) => a + b, 0)
  const speed = Math.max(1, total / 30_000)
  const start = performance.now()
  const tick = (now: number) => {
    let left = Math.max(0, now - start) * speed
    let i = 0
    while (i < lengths.length && left >= lengths[i]) { left -= lengths[i]; i += 1 }
    if (i >= lengths.length) { stopReplay(); return }
    ui.set({ replay: i + left / lengths[i] })
    frame = requestAnimationFrame(tick)
  }
  ui.set({ replay: 0 })
  frame = requestAnimationFrame(tick)
}
export function stopReplay() { cancelAnimationFrame(frame); if (ui.get().replay !== null) ui.set({ replay: null }) }
