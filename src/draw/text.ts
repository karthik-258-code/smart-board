import { MONO, SANS } from './theme.ts'

let context: CanvasRenderingContext2D | null | undefined
let cache = new Map<string, number>()

export function textWidth(text: string, size: number, mono = false, weight = 400): number {
  if (context === undefined) context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext?.('2d') ?? null
  if (!context) return text.length * size * (mono ? 0.6 : 0.52)
  // Measured once at 100px and scaled, so zooming and resizing stay cheap.
  const key = `${mono ? 'm' : 's'}${weight}${text}`
  let width = cache.get(key)
  if (width === undefined) {
    context.font = `${weight} 100px ${mono ? MONO : SANS}`
    width = context.measureText(text).width / 100
    if (cache.size > 20_000) cache = new Map()
    cache.set(key, width)
  }
  return width * size
}
/** Call when a font has finished loading: earlier measurements used a stand-in. */
export function forgetWidths() { cache = new Map() }

export function wrapText(text: string, size: number, width: number, weight = 400): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (!line || textWidth((line + word).trimEnd(), size, false, weight) <= width) { line += word } else { lines.push(line.trimEnd()); line = word }
      while (textWidth(line.trimEnd(), size, false, weight) > width && line.trimEnd().length > 1) {
        let cut = 1
        while (cut < line.length - 1 && textWidth(line.slice(0, cut + 1), size, false, weight) <= width) cut += 1
        lines.push(line.slice(0, cut))
        line = line.slice(cut)
      }
    }
    lines.push(line.trimEnd())
  }
  return lines
}
export const LINE = 1.28

/** The largest size, up to the wanted one, at which text fits a box. */
export function fitText(text: string, size: number, width: number, height: number): { size: number; lines: string[] } {
  let lines = wrapText(text, size, width)
  while (lines.length * size * LINE > height && size > 7) {
    size *= 0.92
    lines = wrapText(text, size, width)
  }
  return { size, lines }
}
