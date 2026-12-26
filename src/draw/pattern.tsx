import type { Pattern } from '../model/types.ts'
import type { Theme } from './theme.ts'

export const GRID = 40
/** The printed background of a page. The id must be unique among the drawings on screen. */
export function PatternDef({ id, pattern, t, transform }: { id: string; pattern: Pattern; t: Theme; transform?: string }) {
  const tall = pattern === 'staves' ? GRID * 4 : GRID
  return <pattern id={id} width={GRID} height={tall} patternUnits="userSpaceOnUse" patternTransform={transform}>
    {pattern === 'dots' && <circle cx={GRID / 2} cy={GRID / 2} r={1.6} fill={t.rule} />}
    {pattern === 'grid' && <path d={`M${GRID} 0H0V${GRID}`} fill="none" stroke={t.rule} strokeWidth={1.2} />}
    {pattern === 'lines' && <path d={`M0 ${GRID - 1}H${GRID}`} stroke={t.rule} strokeWidth={1.4} />}
    {pattern === 'staves' && [0, 1, 2, 3, 4].map((i) => <path key={i} d={`M0 ${40 + i * 16}H${GRID}`} stroke={t.rule} strokeWidth={1.6} />)}
  </pattern>
}
