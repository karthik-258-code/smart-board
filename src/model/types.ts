export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

/** 'ink' follows the page: dark on light surfaces, light on dark ones. Anything else is #rrggbb. */
export type Color = string

type Base = Rect & {
  id: string
  page: string
  /** Radians, around the centre. Lines ignore it. */
  rot: number
  /** Drawing order. Fractions are allowed so one change can place an object between two others. */
  z: number
  opacity: number
  locked: boolean
  group: string | null
}

export const SHAPES = ['rect', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud', 'cylinder'] as const
export type ShapeKind = (typeof SHAPES)[number]
export const DASHES = ['solid', 'dashed', 'dotted'] as const
export type Dash = (typeof DASHES)[number]
export const HEADS = ['none', 'end', 'both'] as const
export type Heads = (typeof HEADS)[number]
export const DATA_KINDS = ['array', 'table', 'stack', 'queue', 'list', 'tree', 'heap', 'graph', 'digraph', 'map', 'trie'] as const
export type DataKind = (typeof DATA_KINDS)[number]

/** pts is flat: x, y, pressure, relative to the object's top left corner. */
export type StrokeEl = Base & { type: 'stroke'; pts: number[]; color: Color; size: number; pen: 'pen' | 'highlighter' }
export type ShapeEl = Base & { type: 'shape'; shape: ShapeKind; color: Color; fill: Color | 'none'; size: number; dash: Dash; text: string; font: number }
/** Runs from (x, y) to (x + w, y + h); w and h may be negative. from/to are ids of joined objects. */
export type LineEl = Base & { type: 'line'; color: Color; size: number; dash: Dash; heads: Heads; bend: number; from: string | null; to: string | null; text: string }
export type TextEl = Base & { type: 'text'; text: string; color: Color; font: number; align: 'left' | 'center' | 'right' }
export type NoteEl = Base & { type: 'note'; text: string; paper: Color; font: number }
export type ImageEl = Base & { type: 'image'; src: string; name: string }
/** A data structure drawn by hand. src is plain text such as "4, 8, 12"; marks are highlighted cells. */
export type DataEl = Base & { type: 'data'; kind: DataKind; src: string; title: string; pointers: string; marks: string[] }
export type CodeEl = Base & { type: 'code'; code: string; title: string; showCode: boolean }
export type PlotEl = Base & { type: 'plot'; src: string; x0: number; x1: number; y0: number; y1: number }
export type QuizEl = Base & { type: 'quiz'; prompt: string; answer: string; hint: string }

export type El = StrokeEl | ShapeEl | LineEl | TextEl | NoteEl | ImageEl | DataEl | CodeEl | PlotEl | QuizEl

export const SURFACES = ['white', 'cream', 'black', 'green'] as const
export type Surface = (typeof SURFACES)[number]
export const PATTERNS = ['blank', 'dots', 'grid', 'lines', 'staves'] as const
export type Pattern = (typeof PATTERNS)[number]
export type Page = { id: string; name: string; order: number; surface: Surface; pattern: Pattern }

export type Doc = { id: string; title: string; pages: Record<string, Page>; els: Record<string, El> }

/** One object's value before and after. null means it does not exist. */
export type Change =
  | { kind: 'page'; id: string; before: Page | null; after: Page | null }
  | { kind: 'el'; id: string; before: El | null; after: El | null }

export type View = { x: number; y: number; zoom: number }
