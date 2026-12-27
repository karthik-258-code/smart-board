import { pngBlob } from '../io/export.tsx'
import { download } from '../io/share.ts'
import { LINE } from '../draw/text.ts'
import { cloneEls, topZ } from '../model/doc.ts'
import { boundsOfAll } from '../model/geometry.ts'
import type { El, TextEl } from '../model/types.ts'
import { cleanEl } from '../model/validate.ts'
import { addEls, copyable, fitTextBox, freeSpot, make, remove, selectedEls } from './actions.ts'
import { openFiles } from './files.ts'
import { board, currentPage, say, ui } from './state.ts'

const TYPE = 'application/x-smart-board'
const typing = (e: Event) => (e.target as Element | null)?.closest?.('input, textarea, select, dialog')
/** Pasting twice should not hide the second copy behind the first. */
let pastes = 0

const words = (el: El): string => ('text' in el ? el.text : el.type === 'data' ? el.src : el.type === 'code' ? el.code : el.type === 'plot' ? el.src : el.type === 'quiz' ? el.prompt : '')
function onCopy(e: ClipboardEvent) {
  const els = selectedEls().sort((a, b) => a.z - b.z)
  if (typing(e) || els.length === 0 || !e.clipboardData) return
  e.preventDefault()
  e.clipboardData.setData(TYPE, JSON.stringify(copyable(els)))
  e.clipboardData.setData('text/plain', els.map(words).filter(Boolean).join('\n'))
  pastes = 0
  if (e.type === 'cut') remove()
}
function onPaste(e: ClipboardEvent) {
  const data = e.clipboardData
  if (typing(e) || !data) return
  const own = data.getData(TYPE)
  const files = [...data.files]
  const text = data.getData('text/plain').slice(0, 20_000)
  e.preventDefault()
  if (own) {
    let els: El[] = []
    try { els = (JSON.parse(own) as unknown[]).flatMap((raw) => cleanEl(raw) ?? []) } catch { /* Not ours after all. */ }
    const box = boundsOfAll(els, Object.fromEntries(els.map((el) => [el.id, el])))
    if (!box) return
    pastes += 1
    const { view, size } = ui.get()
    const seen = box.x < view.x + size.w / view.zoom && box.x + box.w > view.x && box.y < view.y + size.h / view.zoom && box.y + box.h > view.y
    const spot = freeSpot(box.w, box.h)
    const [dx, dy] = seen ? [pastes * 30, pastes * 30] : [spot.x - box.x, spot.y - box.y]
    addEls(cloneEls(els, currentPage().id, topZ(board.doc, currentPage().id), dx, dy))
  } else if (files.length) void openFiles(files)
  else if (text.trim()) {
    const draft = make({ type: 'text', text, color: 'ink', font: 28, align: 'left', w: 10, h: 28 * LINE }, { x: 0, y: 0 }) as TextEl
    const el = fitTextBox(draft, true)
    addEls([{ ...el, ...freeSpot(el.w, el.h) }])
  }
}
export async function copyPicture(): Promise<void> {
  const blob = pngBlob(board.doc, currentPage(), selectedEls().sort((a, b) => a.z - b.z), true)
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    say('Picture copied.')
  } catch {
    try { download(await blob, 'picture.png'); say('Copying is not allowed here, so the picture was downloaded.') } catch { say('The picture could not be made.', true) }
  }
}
export function attachClipboard(): () => void {
  document.addEventListener('copy', onCopy)
  document.addEventListener('cut', onCopy)
  document.addEventListener('paste', onPaste)
  return () => { document.removeEventListener('copy', onCopy); document.removeEventListener('cut', onCopy); document.removeEventListener('paste', onPaste) }
}
