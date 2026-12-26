import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { drawData, parseGraph, parsePointers, parseTree } from '../src/draw/data.tsx'
import { ElView } from '../src/draw/elements.tsx'
import { fitText, LINE, wrapText } from '../src/draw/text.ts'
import { THEMES } from '../src/draw/theme.ts'
import { drawRun } from '../src/draw/trace.tsx'
import { runCode } from '../src/lang/interpreter.ts'
import { SAMPLES } from '../src/lang/samples.ts'
import type { DataKind } from '../src/model/types.ts'
import { sampleLesson, TEMPLATES } from '../src/ui/templates.ts'

const t = THEMES.white
const draw = (kind: DataKind, src: string, more: { pointers?: string; marks?: string[] } = {}) => drawData({ kind, src, title: '', pointers: '', marks: [], ...more }, t)
const markup = (figure: { node: React.ReactNode }) => renderToStaticMarkup(<svg>{figure.node}</svg>)
/** Boxes of all tree or graph nodes, read back from the drawing. */
const nodes = (html: string) => [...html.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" rx="22"/g)].map(([, x, y, w, h]) => ({ x: Number(x), y: Number(y), w: Number(w), h: Number(h) }))

describe('data structures', () => {
  it('never draws two tree or graph nodes on top of each other', () => {
    const full = Array.from({ length: 31 }, (_, i) => String(i * 1000)).join(', ')
    for (const [kind, src] of [['tree', full], ['heap', full], ['tree', '1, 2, 3, 4, -, -, 5, -, 6, 7'], ['trie', 'car, cat, dog, do, zebra, zoo, a'], ['graph', Array.from({ length: 24 }, (_, i) => `node${i}-node${i + 1}`).join(', ')]] as Array<[DataKind, string]>) {
      const figure = draw(kind, src)
      const boxes = nodes(markup(figure))
      expect(boxes.length).toBeGreaterThan(5)
      for (const [i, a] of boxes.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(-1); expect(a.x + a.w).toBeLessThanOrEqual(figure.w + 1); expect(a.y + a.h).toBeLessThanOrEqual(figure.h + 1)
        for (const b of boxes.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${kind}: ${JSON.stringify([a, b])}`).toBe(true)
      }
    }
  })
  it('reads trees level by level with gaps', () => {
    expect(parseTree('1, 2, 3, -, 4')).toEqual({ cells: ['1', '2', '3', '4'], children: [[1, 2], [null, 3], [null, null], [null, null]] })
    expect(parseTree('-').cells).toEqual([])
  })
  it('reads graphs, weights and lonely nodes', () => {
    expect(parseGraph('A-B:4, B-C, D', false)).toEqual({ nodes: ['A', 'B', 'C', 'D'], edges: [{ from: 'A', to: 'B', label: '4' }, { from: 'B', to: 'C', label: undefined }] })
    expect(parseGraph('A>B:4', true).edges).toEqual([{ from: 'A', to: 'B', label: '4' }])
  })
  it('reads pointers and ranges', () => {
    expect(parsePointers('i=0, window = 1..3, nonsense')).toEqual([{ name: 'i', at: '0' }, { name: 'window', at: '1', to: '3' }])
    expect(markup(draw('array', '1, 2, 3', { pointers: 'i=1, w=0..1, far=99' }))).toContain('>i<')
  })
  it('survives strange contents', () => {
    for (const kind of ['array', 'table', 'stack', 'queue', 'list', 'tree', 'heap', 'graph', 'digraph', 'map', 'trie'] as DataKind[]) for (const src of ['', ',,,', '-', 'constructor', '<b>&', 'A-A', 'x'.repeat(500), '\n\n', '__proto__: 1']) {
      const figure = draw(kind, src, { pointers: 'a=1, constructor=__proto__', marks: ['0'] })
      expect(Number.isFinite(figure.w) && Number.isFinite(figure.h), `${kind} ${src}`).toBe(true)
      expect(markup(figure)).not.toMatch(/NaN|<b>/)
    }
  })
})

describe('program pictures', () => {
  for (const sample of SAMPLES) it(`draws every step of ${sample.title}`, () => {
    const run = runCode(sample.code)
    for (let i = 0; i < run.steps.length; i += 1) {
      const figure = drawRun(run, i, t, 600)
      expect(Number.isFinite(figure.w + figure.h)).toBe(true)
      // Drawing is only checked now and then: turning each step into text is the slow part.
      if (i % 25 === 0 || i === run.steps.length - 1) expect(markup(figure)).not.toContain('NaN')
    }
  })
  it('shows index variables as pointers under their array', () => {
    const run = runCode('const list = [5, 6, 7]\nlet i = 2\nlist[i]')
    expect(markup(drawRun(run, run.steps.length - 1, t, 600))).toMatch(/font-weight="650"[^>]*>i</)
  })
  it('stops at rings instead of looping for ever', () => {
    const ring = runCode('const a = { value: 1, next: null }\nconst b = { value: 2, next: a }\na.next = b')
    expect(markup(drawRun(ring, ring.steps.length - 1, t, 600))).not.toContain('>null<')
    const tree = runCode('const a = { value: 1, left: null, right: null }\na.left = a\na.right = a')
    expect(() => drawRun(tree, tree.steps.length - 1, t, 600)).not.toThrow()
  })
})

describe('text', () => {
  it('wraps long words and keeps every letter', () => {
    const text = 'short Donaudampfschifffahrtsgesellschaft end'
    const lines = wrapText(text, 20, 100)
    expect(lines.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''))
    expect(lines.length).toBeGreaterThan(3)
  })
  it('shrinks a long note until it fits', () => {
    const { size, lines } = fitText('words and more words '.repeat(15), 26, 172, 172)
    expect(lines.length * size * LINE).toBeLessThanOrEqual(172)
  })
})

describe('ready-made layouts', () => {
  for (const { name, make } of [...TEMPLATES, ...sampleLesson().map(({ name, els }) => ({ name: `sample: ${name}`, make: () => els }))]) it(name, () => {
    const els = make()
    const all = Object.fromEntries(els.map((el) => [el.id, el]))
    expect(Object.keys(all)).toHaveLength(els.length)
    expect(renderToStaticMarkup(<svg>{els.map((el) => <ElView key={el.id} el={el} els={all} t={t} play={null} editing={false} />)}</svg>)).not.toMatch(/NaN|undefined/)
  })
})
