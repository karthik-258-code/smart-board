import { MAX_PDF_PAGES, readImage, readPdf, type Picture } from '../io/images.ts'
import { switchTo } from '../io/session.ts'
import { fromFile } from '../io/share.ts'
import { newId } from '../model/ids.ts'
import { newPage, sortedPages } from '../model/doc.ts'
import type { El, Page, Point } from '../model/types.ts'
import { addEls, addPage, freeSpot, make, mayEdit, showAll } from './actions.ts'
import { board, currentPage, say, ui } from './state.ts'

export function chooseFile(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.onchange = () => resolve([...(input.files ?? [])])
    input.oncancel = () => resolve([])
    input.click()
  })
}
const picture = (p: Picture, at: Point, size: number): El => {
  const scale = Math.min(1, size / Math.max(p.w, p.h))
  return make({ type: 'image', src: p.src, name: p.name, w: p.w * scale, h: p.h * scale }, at)
}

/** Opens whatever was chosen, dropped or pasted: pictures, PDFs and board files. */
export async function openFiles(files: File[], at?: Point): Promise<void> {
  for (const file of files) {
    try {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) await openPdf(file)
      else if (file.type.startsWith('image/')) {
        if (!mayEdit()) return
        const p = await readImage(file)
        const size = Math.min(900, (ui.get().size.w / ui.get().view.zoom) * 0.7)
        const scale = Math.min(1, size / Math.max(p.w, p.h))
        addEls([picture(p, at ? { x: at.x - (p.w * scale) / 2, y: at.y - (p.h * scale) / 2 } : freeSpot(p.w * scale, p.h * scale), size)])
      } else await openBoardFile(file)
    } catch (error) { say((error as Error).message, true) }
  }
}
async function openPdf(file: File) {
  if (!mayEdit()) return
  say('Opening the PDF…')
  const { pages, skipped } = await readPdf(file, (done, total) => say(`Opening the PDF: page ${done} of ${total}`))
  const start = currentPage()
  for (const [i, p] of pages.entries()) {
    // Each PDF page becomes a locked background on a page of its own, ready to be written on.
    const page: Page = { ...newPage(1), id: newId(), name: pages.length > 1 ? `${file.name.replace(/\.pdf$/i, '')} ${i + 1}`.slice(0, 120) : file.name.slice(0, 120), surface: 'white', pattern: 'blank' }
    if (!addPage([{ ...picture(p, { x: 0, y: 0 }, 1400), locked: true, z: 1 }], page)) break
  }
  const all = sortedPages(board.doc)
  const first = all[all.findIndex((page) => page.id === start.id) + 1]
  if (first) { ui.set({ page: first.id }); showAll() }
  say(skipped ? `Only the first ${MAX_PDF_PAGES} pages were opened. ${skipped} were left out.` : `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} added.`, !!skipped)
}
async function openBoardFile(file: File) {
  const loaded = fromFile(await file.text())
  if (!loaded) throw new Error(`${file.name} is not a board file, picture or PDF.`)
  await switchTo(loaded.doc)
  if (loaded.dropped) say(`${loaded.dropped} objects in this file could not be read and were left out.`, true)
}
