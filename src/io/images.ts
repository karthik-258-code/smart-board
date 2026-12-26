const MAX_SIDE = 2000

export type Picture = { src: string; w: number; h: number; name: string }

function pack(canvas: HTMLCanvasElement, keepClear: boolean): string {
  const webp = canvas.toDataURL('image/webp', 0.86)
  // Browsers that cannot write WebP answer with a PNG instead.
  if (webp.startsWith('data:image/webp')) return webp
  return keepClear ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.86)
}
function blank(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w))
  canvas.height = Math.max(1, Math.round(h))
  return [canvas, canvas.getContext('2d')!]
}

/** Redraws a picture at a sensible size. This also removes scripts from SVG files and location data from photos. */
export async function readImage(file: Blob & { name?: string }): Promise<Picture> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const w = image.naturalWidth || 600
    const h = image.naturalHeight || 400
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
    const [canvas, context] = blank(w * scale, h * scale)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { src: pack(canvas, file.type !== 'image/jpeg'), w: canvas.width, h: canvas.height, name: file.name ?? 'Picture' }
  } catch {
    throw new Error(`${file.name ?? 'This picture'} could not be opened as a picture.`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const MAX_PDF_PAGES = 60
/** Turns every page of a PDF into a picture. The PDF reader is large, so it loads only when it is needed. */
export async function readPdf(file: Blob & { name?: string }, progress: (done: number, total: number) => void): Promise<{ pages: Picture[]; skipped: number }> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
  try {
    const pdf = await task.promise
    const total = Math.min(pdf.numPages, MAX_PDF_PAGES)
    const pages: Picture[] = []
    for (let n = 1; n <= total; n += 1) {
      const page = await pdf.getPage(n)
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 1600 / Math.max(size.width, size.height) })
      const [canvas] = blank(viewport.width, viewport.height)
      await page.render({ canvas, viewport }).promise
      pages.push({ src: pack(canvas, false), w: canvas.width, h: canvas.height, name: `${file.name ?? 'PDF'} page ${n}` })
      page.cleanup()
      progress(n, total)
    }
    return { pages, skipped: pdf.numPages - total }
  } catch (error) {
    throw new Error((error as Error).name === 'PasswordException' ? 'This PDF needs a password. Save a copy without one first.' : 'This file could not be opened as a PDF.')
  } finally {
    await task.destroy()
  }
}
