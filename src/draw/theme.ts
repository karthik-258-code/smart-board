import type { Color, Surface } from '../model/types.ts'

export const SANS = "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible', system-ui, sans-serif"
export const MONO = "'Atkinson Hyperlegible Mono Variable', ui-monospace, Consolas, monospace"

export type Theme = {
  dark: boolean; surface: string; ink: string; soft: string; rule: string
  card: string; cell: string; edge: string
  read: string; readFill: string; write: string; writeFill: string; mark: string; markFill: string
}
const light = {
  dark: false, ink: '#16202b', soft: '#56636f', card: '#ffffff', cell: '#f3f6f9', edge: '#8996a3',
  read: '#1f5fd0', readFill: '#dbe7ff', write: '#0f7a55', writeFill: '#cdf1e0', mark: '#a85f00', markFill: '#ffe3ac',
}
const dark = {
  dark: true, ink: '#f4f6f8', soft: '#b4c0ca', cell: '#33404b', edge: '#8796a3',
  read: '#9cc2ff', readFill: '#264a80', write: '#7fe3b8', writeFill: '#17583f', mark: '#ffd07a', markFill: '#6b4a10',
}
export const THEMES: Record<Surface, Theme> = {
  white: { ...light, surface: '#ffffff', rule: '#d6dde4' },
  cream: { ...light, surface: '#fbf6e4', rule: '#dfd7bd' },
  black: { ...dark, surface: '#1b2229', rule: '#36424d', card: '#242e37' },
  green: { ...dark, surface: '#1d4638', rule: '#356354', card: '#28503f', cell: '#356350' },
}
/** The marker colours. On dark pages the deep ones are swapped for a lighter twin that can be read. */
export const COLOURS: Array<{ name: string; color: Color; onDark?: Color }> = [
  { name: 'Ink', color: 'ink' }, { name: 'Blue', color: '#1f5fd0', onDark: '#78a9ff' }, { name: 'Red', color: '#d6322d', onDark: '#ff8078' }, { name: 'Green', color: '#12805c', onDark: '#4fd1a0' },
  { name: 'Orange', color: '#e07b00' }, { name: 'Yellow', color: '#f2c200' }, { name: 'Purple', color: '#8a3fb5', onDark: '#cf94f0' }, { name: 'Pink', color: '#e0559a' },
  { name: 'Teal', color: '#0c8a99', onDark: '#4cc8d6' }, { name: 'Brown', color: '#8a5a3b', onDark: '#d4a27c' }, { name: 'Grey', color: '#7b8794' }, { name: 'White', color: '#ffffff' },
]
const ON_DARK = new Map(COLOURS.flatMap(({ color, onDark }) => (onDark ? [[color, onDark]] : [])))
export const paint = (color: Color, theme: Theme): string => (color === 'ink' ? theme.ink : theme.dark ? ON_DARK.get(color) ?? color : color)

/** Dark or light text, whichever reads better on a colour. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(color.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#16202b' : '#ffffff'
}
