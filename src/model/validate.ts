import { clamp } from './geometry.ts'
import { DASHES, DATA_KINDS, HEADS, PATTERNS, SHAPES, SURFACES, type Doc, type El, type Page } from './types.ts'

export const MAX_ELS = 5000
export const MAX_PAGES = 200
const MAX_IMAGE = 8_000_000

type Raw = Record<string, unknown>
const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
// Ids are used as object keys, so names every object already has ("constructor", "__proto__") are refused.
const isId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,40}$/.test(value) && !(value in {})
const num = (value: unknown, fallback: number, low = -1e6, high = 1e6) => (typeof value === 'number' && Number.isFinite(value) ? clamp(value, low, high) : fallback)
const str = (value: unknown, limit: number, fallback = '') => (typeof value === 'string' ? value.slice(0, limit) : fallback)
const color = (value: unknown, fallback = 'ink') => (typeof value === 'string' && (value === 'ink' || /^#[0-9a-f]{6}$/i.test(value)) ? value : fallback)
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback)

export function cleanPage(value: unknown): Page | null {
  if (!isRaw(value) || !isId(value.id)) return null
  return {
    id: value.id, name: str(value.name, 120), order: num(value.order, 1),
    surface: oneOf(value.surface, SURFACES, 'white'), pattern: oneOf(value.pattern, PATTERNS, 'blank'),
  }
}

/**
 * Boards arrive from files, links and other people. Every field is rebuilt from known types here,
 * so nothing unexpected (a remote image address, a script, a broken number) reaches the page.
 */
export function cleanEl(value: unknown): El | null {
  if (!isRaw(value) || !isId(value.id) || !isId(value.page)) return null
  const line = value.type === 'line'
  const base = {
    id: value.id, page: value.page,
    x: num(value.x, 0), y: num(value.y, 0),
    w: num(value.w, 100, line ? -1e6 : 0), h: num(value.h, 100, line ? -1e6 : 0),
    rot: num(value.rot, 0, -100, 100), z: num(value.z, 1), opacity: num(value.opacity, 1, 0.05, 1),
    locked: value.locked === true, group: isId(value.group) ? value.group : null,
  }
  const size = num(value.size, 4, 0.5, 200)
  const font = num(value.font, 24, 4, 400)
  switch (value.type) {
    case 'stroke': {
      if (!Array.isArray(value.pts) || value.pts.length < 3 || value.pts.length > 60_000 || value.pts.length % 3) return null
      if (!value.pts.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
      return { ...base, type: 'stroke', pts: value.pts as number[], color: color(value.color), size, pen: value.pen === 'highlighter' ? 'highlighter' : 'pen' }
    }
    case 'shape':
      return { ...base, type: 'shape', shape: oneOf(value.shape, SHAPES, 'rect'), color: color(value.color), fill: value.fill === 'none' ? 'none' : color(value.fill, 'none'), size, dash: oneOf(value.dash, DASHES, 'solid'), text: str(value.text, 5000), font }
    case 'line':
      return { ...base, type: 'line', color: color(value.color), size, dash: oneOf(value.dash, DASHES, 'solid'), heads: oneOf(value.heads, HEADS, 'none'), bend: num(value.bend, 0), from: isId(value.from) ? value.from : null, to: isId(value.to) ? value.to : null, text: str(value.text, 500) }
    case 'text':
      return { ...base, type: 'text', text: str(value.text, 20_000), color: color(value.color), font, align: oneOf(value.align, ['left', 'center', 'right'] as const, 'left') }
    case 'note':
      return { ...base, type: 'note', text: str(value.text, 5000), paper: color(value.paper, '#ffe07a'), font }
    case 'image': {
      const src = value.src
      if (typeof src !== 'string' || src.length > MAX_IMAGE || !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return null
      return { ...base, type: 'image', src, name: str(value.name, 200) }
    }
    case 'data':
      return { ...base, type: 'data', kind: oneOf(value.kind, DATA_KINDS, 'array'), src: str(value.src, 4000), title: str(value.title, 120), pointers: str(value.pointers, 400), marks: Array.isArray(value.marks) ? value.marks.filter((mark): mark is string => typeof mark === 'string' && mark.length < 60).slice(0, 500) : [] }
    case 'code':
      return { ...base, type: 'code', code: str(value.code, 20_000), title: str(value.title, 120), showCode: value.showCode !== false }
    case 'plot': {
      const x0 = num(value.x0, -10)
      const y0 = num(value.y0, -10)
      const x1 = num(value.x1, 10)
      const y1 = num(value.y1, 10)
      return { ...base, type: 'plot', src: str(value.src, 1000), x0, x1: x1 > x0 ? x1 : x0 + 1, y0, y1: y1 > y0 ? y1 : y0 + 1 }
    }
    case 'quiz':
      return { ...base, type: 'quiz', prompt: str(value.prompt, 2000), answer: str(value.answer, 500), hint: str(value.hint, 1000) }
    default:
      return null
  }
}

export type Loaded = { doc: Doc; dropped: number }

export function cleanDoc(value: unknown): Loaded | null {
  if (!isRaw(value) || !isId(value.id) || !isRaw(value.pages) || !isRaw(value.els)) return null
  const doc: Doc = { id: value.id, title: str(value.title, 120, 'Untitled board'), pages: {}, els: {} }
  let dropped = 0
  for (const raw of Object.values(value.pages).slice(0, MAX_PAGES)) {
    const page = cleanPage(raw)
    if (page) doc.pages[page.id] = page
    else dropped += 1
  }
  if (Object.keys(doc.pages).length === 0) return null
  const list = Object.values(value.els)
  dropped += Math.max(0, list.length - MAX_ELS)
  for (const raw of list.slice(0, MAX_ELS)) {
    const el = cleanEl(raw)
    if (el && doc.pages[el.page]) doc.els[el.id] = el
    else dropped += 1
  }
  return { doc, dropped }
}
