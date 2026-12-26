import monoUrl from '@fontsource-variable/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-wght-normal.woff2?url'
import sansUrl from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url'
import { ElView } from '../draw/elements.tsx'
import { PatternDef } from '../draw/pattern.tsx'
import { THEMES } from '../draw/theme.ts'
import { player } from '../lang/player.ts'
import { pageEls } from '../model/doc.ts'
import { boundsOfAll } from '../model/geometry.ts'
import type { Doc, El, Page } from '../model/types.ts'

const MARGIN = 40

export function PageSvg({ doc, page, els = pageEls(doc, page.id), fonts, clear = false }: { doc: Doc; page: Page; els?: El[]; fonts?: string; clear?: boolean }) {
  const t = THEMES[page.surface]
  const box = boundsOfAll(els, doc.els) ?? { x: 0, y: 0, w: 1200, h: 700 }
  const x = box.x - MARGIN, y = box.y - MARGIN, w = Math.ceil(box.w + MARGIN * 2), h = Math.ceil(box.h + MARGIN * 2)
  const id = `paper-${page.id}`
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox={`${x} ${y} ${w} ${h}`} width={w} height={h}>
    {fonts && <style>{fonts}</style>}
    {!clear && <>
      <defs><PatternDef id={id} pattern={page.pattern} t={t} /></defs>
      <rect x={x} y={y} width={w} height={h} fill={t.surface} />
      {page.pattern !== 'blank' && <rect x={x} y={y} width={w} height={h} fill={`url(#${id})`} />}
    </>}
    {els.map((el) => <ElView key={el.id} el={el} els={doc.els} t={t} play={el.type === 'code' ? player.get(el) : null} editing={false} />)}
  </svg>
}

let fontCss: Promise<string> | null = null
/** A picture file cannot use the page's fonts, so they are placed inside it. */
function embeddedFonts(): Promise<string> {
  fontCss ??= Promise.all([['Atkinson Hyperlegible Next Variable', sansUrl], ['Atkinson Hyperlegible Mono Variable', monoUrl]].map(async ([family, url]) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
    return `@font-face{font-family:'${family}';font-weight:200 800;src:url(data:font/woff2;base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}) format('woff2')}`
  })).then((css) => css.join('')).catch((error) => { fontCss = null; throw error })
  return fontCss
}

export async function svgText(doc: Doc, page: Page, els?: El[], clear = false): Promise<string> {
  const [{ renderToStaticMarkup }, fonts] = await Promise.all([import('react-dom/server.browser'), embeddedFonts()])
  return renderToStaticMarkup(<PageSvg doc={doc} page={page} els={els} fonts={fonts} clear={clear} />)
}

export async function pngBlob(doc: Doc, page: Page, els?: El[], clear = false): Promise<Blob> {
  const text = await svgText(doc, page, els, clear)
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    // Sharp enough to print, within what every browser can draw.
    const scale = Math.min(2, 8000 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The picture could not be made.')
    return blob
  } finally {
    URL.revokeObjectURL(url)
  }
}
