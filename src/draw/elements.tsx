import { getStroke } from 'perfect-freehand'
import { memo, type ReactNode } from 'react'
import { formula } from '../lang/formula.ts'
import type { Playback } from '../lang/player.ts'
import { lineEnds } from '../model/geometry.ts'
import type { CodeEl, DataEl, El, LineEl, PlotEl, QuizEl, ShapeEl, StrokeEl } from '../model/types.ts'
import { drawData } from './data.tsx'
import { Label, type Figure } from './structures.tsx'
import { fitText, LINE, textWidth, wrapText } from './text.ts'
import { MONO, paint, SANS, textOn, type Theme } from './theme.ts'
import { drawRun } from './trace.tsx'

export const PLOT_COLOURS = ['#1f5fd0', '#d6322d', '#12805c', '#e07b00', '#8a3fb5']

export function strokePath(pts: number[], size: number, pen: StrokeEl['pen'], done = true): string {
  const input: number[][] = []
  for (let i = 0; i + 2 < pts.length; i += 3) input.push([pts[i], pts[i + 1], pts[i + 2]])
  const flat = pen === 'highlighter'
  const outline = getStroke(input, { size, thinning: flat ? 0 : 0.55, smoothing: 0.55, streamline: 0.35, simulatePressure: !flat && input.every((p) => p[2] === 0.5), last: done })
  if (outline.length < 3) return ''
  const f = (n: number) => n.toFixed(2)
  let path = `M${f(outline[0][0])} ${f(outline[0][1])}Q`
  for (let i = 0; i < outline.length; i += 1) {
    const a = outline[i]
    const b = outline[(i + 1) % outline.length]
    path += `${f(a[0])} ${f(a[1])} ${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)} `
  }
  return `${path}Z`
}

const dashOf = (dash: ShapeEl['dash'], size: number) => (dash === 'dashed' ? `${size * 3 + 4} ${size * 2 + 4}` : dash === 'dotted' ? `0.1 ${size * 2.2 + 2}` : undefined)

export function shapePath(shape: ShapeEl['shape'], w: number, h: number): string {
  const poly = (points: number[][]) => `M${points.map(([x, y]) => `${x * w} ${y * h}`).join('L')}Z`
  switch (shape) {
    case 'rect': { const r = Math.min(10, w / 4, h / 4); return `M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z` }
    case 'ellipse': return `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 1 0 ${h / 2}Z`
    case 'diamond': return poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]])
    case 'triangle': return poly([[0.5, 0], [1, 1], [0, 1]])
    case 'hexagon': return poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]])
    case 'star': return poly(Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - Math.PI / 2; const r = i % 2 ? 0.21 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r] }))
    case 'cloud': return `M${0.25 * w} ${0.85 * h}C${-0.06 * w} ${0.88 * h} ${-0.04 * w} ${0.45 * h} ${0.17 * w} ${0.46 * h}C${0.14 * w} ${0.12 * h} ${0.46 * w} ${0.02 * h} ${0.55 * w} ${0.26 * h}C${0.7 * w} ${0.1 * h} ${0.9 * w} ${0.24 * h} ${0.83 * w} ${0.44 * h}C${1.07 * w} ${0.48 * h} ${1.04 * w} ${0.88 * h} ${0.77 * w} ${0.85 * h}Z`
    case 'cylinder': { const r = Math.min(h * 0.14, 30); return `M0 ${r}A${w / 2} ${r} 0 0 1 ${w} ${r}V${h - r}A${w / 2} ${r} 0 0 1 0 ${h - r}ZM0 ${r}A${w / 2} ${r} 0 0 0 ${w} ${r}` }
  }
}
/** The part of a shape that text may use. */
export function textArea(shape: ShapeEl['shape']): [number, number] {
  return shape === 'rect' ? [0.92, 0.92] : shape === 'ellipse' ? [0.72, 0.7] : shape === 'diamond' || shape === 'triangle' ? [0.5, 0.5] : shape === 'star' ? [0.4, 0.36] : shape === 'cloud' ? [0.7, 0.5] : [0.72, 0.72]
}

function Lines({ lines, x, y, size, fill, anchor = 'start', weight }: { lines: string[]; x: number; y: number; size: number; fill: string; anchor?: 'start' | 'middle' | 'end'; weight?: number }) {
  return <text x={x} y={y} fontSize={size} fontFamily={SANS} fontWeight={weight} fill={fill} textAnchor={anchor} xmlSpace="preserve">
    {lines.map((line, i) => <tspan key={i} x={x} y={y + (i + 0.5) * size * LINE} dy="0.35em">{line || ' '}</tspan>)}
  </text>
}

/** Shows a drawing of any size inside a fixed box. */
function Fit({ figure, x, y, w, h, most = 1.5, left = false }: { figure: Figure; x: number; y: number; w: number; h: number; most?: number; left?: boolean }) {
  if (figure.w <= 0 || figure.h <= 0 || w <= 0 || h <= 0) return null
  const scale = Math.min(w / figure.w, h / figure.h, most)
  return <g transform={`translate(${x + (left ? 0 : (w - figure.w * scale) / 2)} ${y + (left ? 0 : (h - figure.h * scale) / 2)}) scale(${scale})`}>{figure.node}</g>
}

function LineView({ el, els, t, hideText }: { el: LineEl; els: Record<string, El>; t: Theme; hideText: boolean }) {
  const { a, b, mid, control } = lineEnds(el, els)
  const stroke = paint(el.color, t)
  const head = 8 + el.size * 2.6
  const angleB = Math.atan2(b.y - (el.bend ? control.y : a.y), b.x - (el.bend ? control.x : a.x))
  const angleA = Math.atan2(a.y - (el.bend ? control.y : b.y), a.x - (el.bend ? control.x : b.x))
  const back = (p: { x: number; y: number }, angle: number, on: boolean) => (on ? { x: p.x - Math.cos(angle) * head * 0.7, y: p.y - Math.sin(angle) * head * 0.7 } : p)
  const start = back(a, angleA, el.heads === 'both')
  const end = back(b, angleB, el.heads !== 'none')
  const tip = (p: { x: number; y: number }, angle: number) => <path d={`M0 0L${-head} ${-head * 0.45}L${-head * 0.78} 0L${-head} ${head * 0.45}Z`} fill={stroke} strokeLinejoin="round" transform={`translate(${p.x} ${p.y}) rotate(${(angle * 180) / Math.PI})`} />
  return <>
    <path d={el.bend ? `M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}` : `M${start.x} ${start.y}L${end.x} ${end.y}`} fill="none" stroke={stroke} strokeWidth={el.size} strokeLinecap="round" strokeDasharray={dashOf(el.dash, el.size)} />
    {el.heads !== 'none' && tip(b, angleB)}
    {el.heads === 'both' && tip(a, angleA)}
    {el.text && !hideText && <><rect x={mid.x - textWidth(el.text, 20) / 2 - 7} y={mid.y - 15} width={textWidth(el.text, 20) + 14} height={30} rx={5} fill={t.surface} /><Label x={mid.x} y={mid.y} text={el.text} size={20} fill={t.ink} /></>}
  </>
}

const KEYWORDS = /^(?:const|let|var|function|return|if|else|for|while|do|of|in|break|continue|class|extends|new|this|super|switch|case|default|throw|try|catch|finally|typeof|instanceof|null|true|false|undefined|static|get|delete)$/
export function codeTokens(line: string): Array<{ text: string; kind: 'word' | 'key' | 'text' | 'number' | 'note' }> {
  const tokens = line.match(/\/\/.*|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?|[A-Za-z_$][\w$]*|\d[\w.]*|\s+|./g) ?? []
  return tokens.map((text) => ({ text, kind: text.startsWith('//') ? 'note' : /^["'`]/.test(text) ? 'text' : /^\d/.test(text) ? 'number' : KEYWORDS.test(text) ? 'key' : 'word' }))
}
export const codeColour = (kind: ReturnType<typeof codeTokens>[number]['kind'], t: Theme) => (kind === 'key' ? t.read : kind === 'text' ? t.write : kind === 'number' ? t.mark : kind === 'note' ? t.soft : t.ink)

const Button = ({ x, y, w = 36, name, label, on = true, t, children }: { x: number; y: number; w?: number; name: string; label: string; on?: boolean; t: Theme; children: ReactNode }) =>
  <g data-action={on ? name : undefined} role="button" aria-label={label} opacity={on ? 1 : 0.35} transform={`translate(${x} ${y})`} style={{ cursor: on ? 'pointer' : 'default' }}>
    <rect width={w} height={34} rx={7} fill={t.cell} />{children}
  </g>
const Icon = ({ d, t }: { d: string; t: Theme }) => <path d={d} fill={t.ink} transform="translate(6 5)" />

function CodeView({ el, play, t }: { el: CodeEl; play: Playback | null; t: Theme }) {
  const head = 50
  const lines = el.code.split('\n')
  const step = play?.run.steps[play.step]
  const failed = play?.run.error && play.step >= play.run.steps.length - 1 ? play.run.error : null
  const current = failed ? failed.line : step?.line ?? null
  const widest = Math.max(...lines.map((line) => line.length), 10)
  const hasView = !!step
  const codeW = !el.showCode ? 0 : hasView ? Math.min(el.w * 0.46, widest * 9.4 + 56) : el.w
  const scale = Math.min(1.25, (codeW - 14) / (widest * 9.4 + 44))
  const row = 21
  const foot = play ? 40 : 0
  const room = el.h - head - foot - 12
  const visible = Math.max(1, Math.floor(room / (row * scale)))
  const first = current === null || lines.length <= visible ? 0 : Math.min(Math.max(0, current - 1 - Math.floor(visible / 2)), lines.length - visible)
  const count = play?.run.steps.length ?? 0
  const printed = play ? play.run.output.slice(0, step?.printed ?? play.run.output.length) : []
  const clip = `clip-${el.id}`
  const right = el.w - 12
  return <>
    <defs><clipPath id={clip}><rect width={el.w} height={el.h} rx={10} /></clipPath></defs>
    <rect width={el.w} height={el.h} rx={10} fill={t.card} stroke={t.edge} strokeWidth={1.5} />
    <g clipPath={`url(#${clip})`}>
      <Label x={16} y={head / 2} text={el.title || 'Program'} size={20} weight={650} fill={t.ink} anchor="start" />
      {!play ? <Button x={right - 74} y={8} w={74} name="run" label="Run program" t={t}><Label x={37} y={17} text="Run" size={17} weight={650} fill={t.read} /></Button> : <>
        <Label x={right - 172} y={head / 2} text={`${play.step + 1} of ${count}`} size={15} fill={t.soft} anchor="end" />
        <Button x={right - 160} y={8} name="first" label="Back to the start" on={play.step > 0} t={t}><Icon t={t} d="M4 4h3v16H4zM20 4v16L8 12z" /></Button>
        <Button x={right - 119} y={8} name="back" label="Step back" on={play.step > 0} t={t}><Icon t={t} d="M17 4v16L6 12z" /></Button>
        <Button x={right - 78} y={8} name="play" label={play.playing ? 'Pause' : 'Play'} on={count > 1} t={t}><Icon t={t} d={play.playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M6 3v18l15-9z'} /></Button>
        <Button x={right - 37} y={8} name="next" label="Step forward" on={play.step < count - 1} t={t}><Icon t={t} d="M7 4v16l11-8z" /></Button>
      </>}
      <path d={`M0 ${head}H${el.w}`} stroke={t.edge} strokeWidth={1} opacity={0.5} />
      {el.showCode && <g transform={`translate(8 ${head + 8}) scale(${scale})`}>
        {lines.slice(first, first + visible).map((line, i) => {
          const n = first + i + 1
          let x = 40
          return <g key={n} transform={`translate(0 ${i * row})`}>
            {n === current && <rect x={-8} width={codeW / scale} height={row} fill={failed ? '#c42b26' : t.read} opacity={failed ? 0.28 : 0.2} />}
            <Label x={28} y={row / 2} text={String(n)} size={12} fill={n === current ? t.ink : t.soft} anchor="end" mono />
            {codeTokens(line).map((token, k) => {
              const at = x
              x += token.text.length * 9.4
              return token.text.trim() && <text key={k} x={at} y={row / 2} dy="0.35em" fontFamily={MONO} fontSize={15.5} textLength={token.text.length * 9.4} fill={codeColour(token.kind, t)}>{token.text}</text>
            })}
          </g>
        })}
      </g>}
      {hasView && codeW > 0 && <path d={`M${codeW} ${head}V${el.h - foot}`} stroke={t.edge} strokeWidth={1} opacity={0.5} />}
      {step && play && <Fit figure={drawRun(play.run, play.step, t, Math.max(380, (el.w - codeW) * 0.95))} x={codeW + 18} y={head + 16} w={el.w - codeW - 36} h={room - 16} most={1.3} left />}
      {play && <g transform={`translate(0 ${el.h - foot})`}>
        <rect width={el.w} height={foot} fill={failed ? '#c42b26' : t.cell} />
        <Label x={16} y={foot / 2} text={(failed ? `Line ${failed.line}: ${failed.message}` : printed.length ? printed.slice(-1)[0] : 'Printed output shows here').slice(0, Math.floor(el.w / 8.5))} size={16} fill={failed ? '#ffffff' : printed.length ? t.ink : t.soft} anchor="start" />
      </g>}
    </g>
  </>
}

function PlotView({ el, t }: { el: PlotEl; t: Theme }) {
  const { w, h, x0, x1, y0, y1 } = el
  const X = (x: number) => ((x - x0) / (x1 - x0)) * w
  const Y = (y: number) => h - ((y - y0) / (y1 - y0)) * h
  const tick = (span: number, size: number) => {
    const rough = (span / size) * 60
    const base = 10 ** Math.floor(Math.log10(rough))
    return base * ([1, 2, 5, 10].find((m) => base * m >= rough) ?? 10)
  }
  const marks = (low: number, high: number, by: number) => Array.from({ length: Math.min(200, Math.floor(high / by) - Math.ceil(low / by) + 1) }, (_, i) => (Math.ceil(low / by) + i) * by)
  const text = (v: number) => String(Number(v.toPrecision(6)))
  const dx = tick(x1 - x0, w)
  const dy = tick(y1 - y0, h)
  const ax = Math.min(h - 1, Math.max(1, Y(0)))
  const ay = Math.min(w - 1, Math.max(1, X(0)))
  const clip = `clip-${el.id}`
  const sources = el.src.split('\n').filter((line) => line.trim()).slice(0, 8)
  return <>
    <defs><clipPath id={clip}><rect width={w} height={h} rx={8} /></clipPath></defs>
    <rect width={w} height={h} rx={8} fill={t.card} stroke={t.edge} strokeWidth={1.5} />
    <g clipPath={`url(#${clip})`}>
      {marks(x0, x1, dx).map((v) => <g key={`x${v}`}><path d={`M${X(v)} 0V${h}`} stroke={t.edge} strokeWidth={1} opacity={0.3} />{Math.abs(v) > dx / 2 && X(v) > 14 && X(v) < w - 14 && <Label x={X(v)} y={Math.min(h - 10, ax + 12)} text={text(v)} size={13} fill={t.soft} />}</g>)}
      {marks(y0, y1, dy).map((v) => <g key={`y${v}`}><path d={`M0 ${Y(v)}H${w}`} stroke={t.edge} strokeWidth={1} opacity={0.3} />{Math.abs(v) > dy / 2 && Y(v) > 10 && Y(v) < h - 10 && <Label x={Math.max(30, ay - 6)} y={Y(v)} text={text(v)} size={13} fill={t.soft} anchor="end" />}</g>)}
      <path d={`M0 ${ax}H${w}M${ay} 0V${h}`} stroke={t.ink} strokeWidth={1.75} />
      {sources.map((source, i) => {
        const result = formula(source)
        if (!result.ok) return null
        let path = ''
        let last: number | null = null
        const n = Math.min(1200, Math.max(200, Math.round(w)))
        for (let k = 0; k <= n; k += 1) {
          const x = x0 + ((x1 - x0) * k) / n
          const y = result.fn(x)
          const at = Y(y)
          // A jump right across the graph is a break such as in tan(x), not a line.
          if (!Number.isFinite(at) || Math.abs(at) > h * 20) { last = null; continue }
          path += `${last === null || (Math.abs(at - last) > h && (at < 0 || at > h)) ? 'M' : 'L'}${X(x).toFixed(1)} ${at.toFixed(1)}`
          last = at
        }
        const colour = paint(PLOT_COLOURS[i % PLOT_COLOURS.length], t)
        return <g key={i}>
          <path d={path} fill="none" stroke={colour} strokeWidth={3} strokeLinejoin="round" />
          <rect x={10} y={10 + i * 28} width={textWidth(source, 16) + 36} height={24} rx={5} fill={t.card} opacity={0.9} />
          <path d={`M18 ${22 + i * 28}h14`} stroke={colour} strokeWidth={4} strokeLinecap="round" />
          <Label x={38} y={22 + i * 28} text={source} size={16} fill={t.ink} anchor="start" />
        </g>
      })}
    </g>
  </>
}

function QuizView({ el, t }: { el: QuizEl; t: Theme }) {
  const { size, lines } = fitText(el.prompt || 'Write a question in the panel', 24, el.w - 40, el.h - 90)
  return <>
    <rect width={el.w} height={el.h} rx={10} fill={t.markFill} stroke={t.mark} strokeWidth={2} />
    <Lines lines={lines} x={20} y={16} size={size} fill={el.prompt ? t.ink : t.soft} weight={600} />
    <g data-action="quiz" role="button" aria-label="Answer this question" style={{ cursor: 'pointer' }} transform={`translate(20 ${el.h - 56})`}>
      <rect width={104} height={40} rx={7} fill={t.mark} /><Label x={52} y={20} text="Answer" size={18} weight={650} fill={t.dark ? '#16202b' : '#ffffff'} />
    </g>
  </>
}

export const noteText = (el: { w: number; h: number; text: string; font: number }) => fitText(el.text, el.font, el.w - 28, el.h - 28)
export const dataBox = (el: Pick<DataEl, 'kind' | 'src' | 'title' | 'pointers' | 'marks'>, t: Theme) => { const { w, h } = drawData(el, t); return { w: Math.ceil(w + 8), h: Math.ceil(h + 8) } }

function Body({ el, els, t, play, editing }: Props) {
  switch (el.type) {
    case 'stroke': return <path d={strokePath(el.pts, el.size, el.pen)} fill={paint(el.color, t)} opacity={el.pen === 'highlighter' ? 0.38 : 1} />
    case 'shape': {
      const [tw, th] = textArea(el.shape)
      const fill = el.fill === 'none' ? 'none' : paint(el.fill, t)
      const text = el.text && !editing ? fitText(el.text, el.font, el.w * tw, el.h * th) : null
      const cy = el.shape === 'triangle' ? el.h * 0.66 : el.shape === 'cloud' ? el.h * 0.56 : el.h / 2
      return <>
        <path d={shapePath(el.shape, el.w, el.h)} fill={fill} stroke={paint(el.color, t)} strokeWidth={el.size} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dashOf(el.dash, el.size)} />
        {text && <Lines lines={text.lines} x={el.w / 2} y={cy - (text.lines.length * text.size * LINE) / 2} size={text.size} anchor="middle" fill={fill === 'none' ? t.ink : textOn(fill)} />}
      </>
    }
    case 'line': return <LineView el={el} els={els} t={t} hideText={editing} />
    case 'text': {
      const x = el.align === 'left' ? 0 : el.align === 'center' ? el.w / 2 : el.w
      return editing ? null : <Lines lines={wrapText(el.text, el.font, el.w)} x={x} y={0} size={el.font} fill={paint(el.color, t)} anchor={el.align === 'left' ? 'start' : el.align === 'center' ? 'middle' : 'end'} />
    }
    case 'note': {
      const text = noteText(el)
      const paper = paint(el.paper, t)
      return <>
        <path d={`M0 0H${el.w}V${el.h - 22}L${el.w - 22} ${el.h}H0Z`} fill={paper} />
        <path d={`M${el.w} ${el.h - 22}H${el.w - 22}V${el.h}Z`} fill="#000000" opacity={0.18} />
        {!editing && <Lines lines={text.lines} x={14} y={14} size={text.size} fill={textOn(paper)} />}
      </>
    }
    case 'image': return <image href={el.src} width={el.w} height={el.h} preserveAspectRatio="none" />
    case 'data': return <Fit figure={drawData(el, t)} x={0} y={0} w={el.w} h={el.h} most={20} />
    case 'code': return <CodeView el={el} play={play} t={t} />
    case 'plot': return <PlotView el={el} t={t} />
    case 'quiz': return <QuizView el={el} t={t} />
  }
}

type Props = { el: El; els: Record<string, El>; t: Theme; play: Playback | null; editing: boolean }

export function ElView(props: Props) {
  const { el } = props
  const transform = el.type === 'line' ? undefined : `translate(${el.x} ${el.y})${el.rot ? ` rotate(${(el.rot * 180) / Math.PI} ${el.w / 2} ${el.h / 2})` : ''}`
  return <g data-id={el.id} transform={transform} opacity={el.opacity === 1 ? undefined : el.opacity}><Body {...props} /></g>
}

/** Skips redrawing unless something this object shows has changed. */
export const MemoEl = memo(ElView, (a, b) =>
  a.el === b.el && a.t === b.t && a.play === b.play && a.editing === b.editing
  && (a.el.type !== 'line' || (a.els[a.el.from ?? ''] === b.els[a.el.from ?? ''] && a.els[a.el.to ?? ''] === b.els[a.el.to ?? ''])))

export function describe(el: El): string {
  switch (el.type) {
    case 'stroke': return el.pen === 'highlighter' ? 'Highlight' : 'Drawing'
    case 'shape': return `${el.shape}${el.text ? `: ${el.text}` : ''}`
    case 'line': return el.heads === 'none' ? 'Line' : 'Arrow'
    case 'text': return `Text: ${el.text}`
    case 'note': return `Note: ${el.text}`
    case 'image': return `Image ${el.name}`
    case 'data': return `${el.kind} ${el.title || el.src}`
    case 'code': return `Program ${el.title}`
    case 'plot': return `Graph of ${el.src}`
    case 'quiz': return `Question: ${el.prompt}`
  }
}
