import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { noteText, textArea } from '../draw/elements.tsx'
import { fitText, LINE, textWidth } from '../draw/text.ts'
import { paint, SANS, textOn, THEMES } from '../draw/theme.ts'
import { centreOf, lineEnds, toScreen } from '../model/geometry.ts'
import type { El, Rect } from '../model/types.ts'
import { fitContent } from '../ui/actions.ts'
import { board, currentPage, draft, ui, useUi } from '../ui/state.ts'

/** A real text field laid exactly over the drawn text, so phones, spell checkers and every language work. */
export function TextEditor({ el }: { el: El }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const view = useUi((state) => state.view)
  const t = THEMES[currentPage().surface]
  useLayoutEffect(() => {
    const input = field.current!
    input.focus({ preventScroll: true })
    input.select()
  }, [])
  // Typing can grow an object past the edge of the screen; follow it.
  useLayoutEffect(() => {
    const { size } = ui.get()
    const end = toScreen(view, { x: el.x + el.w, y: el.y + el.h })
    const over = el.type === 'text' && document.activeElement === field.current ? { x: Math.max(0, end.x + 40 - size.w), y: Math.max(0, end.y + 30 - size.h) } : { x: 0, y: 0 }
    if ((over.x && el.w * view.zoom < size.w - 80) || (over.y && el.h * view.zoom < size.h - 80)) ui.set({ view: { ...view, x: view.x + over.x / view.zoom, y: view.y + over.y / view.zoom } })
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [el.w, el.h])
  if (!('text' in el)) return null

  let box: Rect = el
  let size = 'font' in el ? el.font : 20
  let colour = t.ink
  let align: CSSProperties['textAlign'] = 'left'
  if (el.type === 'text') { colour = paint(el.color, t); align = el.align }
  if (el.type === 'note') { size = noteText(el).size; box = { x: el.x + 14, y: el.y + 14, w: el.w - 28, h: el.h - 28 }; colour = textOn(paint(el.paper, t)) }
  if (el.type === 'shape') {
    const [w, h] = textArea(el.shape)
    const text = fitText(el.text || 'A', el.font, el.w * w, el.h * h)
    size = text.size
    const cy = el.shape === 'triangle' ? el.h * 0.66 : el.shape === 'cloud' ? el.h * 0.56 : el.h / 2
    const tall = text.lines.length * size * LINE
    box = { x: el.x + (el.w * (1 - w)) / 2, y: el.y + cy - tall / 2, w: el.w * w, h: tall }
    align = 'center'
    if (el.fill !== 'none') colour = textOn(paint(el.fill, t))
  }
  if (el.type === 'line') {
    const { mid } = lineEnds(el, board.doc.els)
    const w = Math.max(120, textWidth(el.text, 20) + 30)
    box = { x: mid.x - w / 2, y: mid.y - 13, w, h: 26 }
    align = 'center'
  }
  const at = toScreen(view, box)
  const c = centreOf(el)
  const rot = el.type === 'line' ? 0 : el.rot
  const change = (text: string) => {
    if (el.type === 'line') text = text.replace(/\n/g, ' ')
    const next = fitContent({ ...el, text } as El, el)
    if (draft.get().el?.id === el.id) {
      if (!text) { draft.set({ el: next }); return }
      draft.set({ el: null })
    }
    board.setEls([next], `type:${el.id}`)
  }
  const close = () => {
    if (ui.get().editing !== el.id) return
    const now = board.doc.els[el.id]
    if (now?.type === 'text' && !now.text.trim()) board.removeEls([el.id], `type:${el.id}`)
    if (draft.get().el?.id === el.id) draft.set({ el: null })
    ui.set({ editing: null, selected: board.doc.els[el.id] ? [el.id] : [] })
  }
  return <textarea ref={field} data-ui className="text-editor" aria-label="Text on the board" value={el.text} spellCheck maxLength={el.type === 'text' ? 20_000 : el.type === 'line' ? 500 : 5000}
    onChange={(e) => change(e.target.value)} onBlur={close}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || el.type === 'line') && !e.nativeEvent.isComposing)) { e.preventDefault(); close() } }}
    style={{
      left: at.x, top: at.y, width: box.w + (el.type === 'text' ? size * 0.4 : 0), height: Math.max(box.h, size * LINE), fontFamily: SANS, fontSize: size, lineHeight: LINE, color: colour, textAlign: align, caretColor: colour,
      marginLeft: el.type === 'text' && align !== 'left' ? (align === 'center' ? -size * 0.2 : -size * 0.4) * view.zoom : 0,
      transform: `${rot ? `rotate(${rot}rad) ` : ''}scale(${view.zoom})`,
      transformOrigin: rot ? `${c.x - box.x}px ${c.y - box.y}px` : '0 0',
      ...(rot ? { left: at.x - (c.x - box.x) * (1 - view.zoom), top: at.y - (c.y - box.y) * (1 - view.zoom) } : {}),
    }} />
}
