import { describe, expect, it, vi } from 'vitest'
import { baseEl, cloneEls, newDoc, newPage, sortedPages } from '../src/model/doc.ts'
import { boundsOf, cutStroke, fitView, hits, lineEnds, packStroke, scaleEl, settleLine, toBoard, toScreen, zoomAt } from '../src/model/geometry.ts'
import { recognise } from '../src/model/recognise.ts'
import { BoardStore } from '../src/model/store.ts'
import type { El, LineEl, NoteEl, ShapeEl, StrokeEl } from '../src/model/types.ts'
import { cleanDoc, cleanEl } from '../src/model/validate.ts'

const doc = newDoc()
const page = sortedPages(doc)[0].id
const shape = (x: number, y: number, more: Partial<ShapeEl> = {}): ShapeEl => ({ ...baseEl(page, 1), type: 'shape', shape: 'rect', color: 'ink', fill: 'none', size: 4, dash: 'solid', text: '', font: 24, x, y, w: 100, h: 60, ...more })
const line = (more: Partial<LineEl>): LineEl => ({ ...baseEl(page, 2), type: 'line', color: 'ink', size: 4, dash: 'solid', heads: 'end', bend: 0, from: null, to: null, text: '', x: 0, y: 0, w: 10, h: 10, ...more })
const note = (text = ''): NoteEl => ({ ...baseEl(page, 1), type: 'note', text, paper: '#ffe07a', font: 26, x: 0, y: 0, w: 200, h: 200 })

describe('undo', () => {
  it('goes back and forward through separate changes', () => {
    const store = new BoardStore(doc)
    const a = shape(0, 0), b = shape(200, 0)
    store.setEls([a])
    store.setEls([b])
    store.undo()
    expect(Object.keys(store.doc.els)).toEqual([a.id])
    store.redo()
    expect(store.doc.els[b.id]).toBe(b)
    store.undo(); store.undo(); store.undo()
    expect(store.doc.els).toEqual({})
    expect(store.canUndo).toBe(false)
  })
  it('treats one drag and one burst of typing as one step', () => {
    vi.useFakeTimers()
    const store = new BoardStore(doc)
    const el = note()
    store.setEls([el])
    for (let i = 1; i <= 49; i += 1) { vi.advanceTimersByTime(100); store.setEls([{ ...el, text: 'x'.repeat(i) }], `type:${el.id}`) }
    store.undo()
    expect(store.doc.els[el.id]).toBe(el)
    store.redo()
    vi.advanceTimersByTime(5000)
    store.setEls([{ ...el, text: 'later' }], `type:${el.id}`)
    store.undo()
    expect((store.doc.els[el.id] as NoteEl).text).toHaveLength(49)
    vi.useRealTimers()
  })
  it('leaves other people alone', () => {
    const store = new BoardStore(doc)
    const mine = shape(0, 0), theirs = shape(500, 0)
    store.setEls([mine])
    store.applyRemote([{ kind: 'el', id: theirs.id, before: null, after: theirs }])
    store.undo()
    expect(Object.keys(store.doc.els)).toEqual([theirs.id])
  })
  it('does not bring objects back onto a page somebody else deleted', () => {
    const store = new BoardStore(doc)
    const second = newPage(2)
    store.setPage(second)
    const el = { ...shape(0, 0), page: second.id }
    store.setEls([el])
    store.removeEls([el.id])
    store.applyRemote([{ kind: 'page', id: second.id, before: second, after: null }])
    store.undo()
    expect(store.doc.els).toEqual({})
  })
})

describe('places on the board', () => {
  it('turns screen points into board points and back at any zoom', () => {
    for (const zoom of [0.1, 0.5, 1, 3]) {
      const view = { x: -37, y: 91, zoom }
      const p = toScreen(view, toBoard(view, 612, 344))
      expect(p.x).toBeCloseTo(612); expect(p.y).toBeCloseTo(344)
    }
  })
  it('keeps the point under the pointer still while zooming', () => {
    const view = { x: 10, y: 20, zoom: 1 }
    const before = toBoard(view, 300, 200)
    const after = toBoard(zoomAt(view, 300, 200, 2.7), 300, 200)
    expect(after.x).toBeCloseTo(before.x); expect(after.y).toBeCloseTo(before.y)
  })
  it('fits everything inside the window', () => {
    const view = fitView({ x: 100, y: 100, w: 4000, h: 200 }, 1000, 600)
    expect(toScreen(view, { x: 100, y: 0 }).x).toBeGreaterThanOrEqual(0)
    expect(toScreen(view, { x: 4100, y: 0 }).x).toBeLessThanOrEqual(1000)
  })
  it('finds empty shapes by their edge and filled ones anywhere', () => {
    expect(hits(shape(0, 0), { x: 50, y: 30 }, 5, {})).toBe(false)
    expect(hits(shape(0, 0), { x: 1, y: 30 }, 5, {})).toBe(true)
    expect(hits(shape(0, 0, { fill: '#ffffff' }), { x: 50, y: 30 }, 5, {})).toBe(true)
    // Turned by a quarter, a wide box is tall.
    expect(hits(shape(0, 0, { fill: '#ffffff', rot: Math.PI / 2 }), { x: 50, y: -15 }, 2, {})).toBe(true)
    expect(hits(shape(0, 0, { fill: '#ffffff', rot: Math.PI / 2 }), { x: 5, y: 30 }, 2, {})).toBe(false)
  })
  it('keeps lines joined to objects that move, and still when the object goes', () => {
    const a = shape(0, 0), b = shape(400, 0)
    const join = line({ from: a.id, to: b.id })
    const near = lineEnds(join, { [a.id]: a, [b.id]: b })
    expect(near.a.x).toBeGreaterThan(100); expect(near.b.x).toBeLessThan(400)
    const moved = { ...b, x: 800, y: 500 }
    const far = lineEnds(join, { [a.id]: a, [b.id]: moved })
    expect(far.b.y).toBeGreaterThan(300)
    const settled = settleLine(join, { [a.id]: a, [b.id]: moved }, (id) => id === a.id)
    expect(settled).toMatchObject({ from: a.id, to: null })
    expect(settled.x + settled.w).toBeCloseTo(far.b.x)
  })
  it('resizes strokes together with their box', () => {
    const stroke: StrokeEl = { ...baseEl(page, 1), type: 'stroke', color: 'ink', size: 4, pen: 'pen', ...packStroke([10, 10, 0.5, 110, 60, 0.5]) }
    const big = scaleEl(stroke, stroke, { x: 0, y: 0, w: 200, h: 100 }) as StrokeEl
    expect(big.pts).toEqual([0, 0, 0.5, 200, 100, 0.5])
    expect(boundsOf(big, {})).toEqual({ x: 0, y: 0, w: 200, h: 100 })
  })
  it('rubs a hole into a stroke', () => {
    const pts = Array.from({ length: 101 }, (_, i) => [i * 2, 0, 0.5]).flat()
    const stroke: StrokeEl = { ...baseEl(page, 1), type: 'stroke', color: 'ink', size: 4, pen: 'pen', ...packStroke(pts) }
    const pieces = cutStroke(stroke, { x: 100, y: 0 }, 10)!
    expect(pieces).toHaveLength(2)
    expect(pieces[0].at(-3)).toBeLessThan(90); expect(pieces[1][0]).toBeGreaterThan(110)
    expect(cutStroke(stroke, { x: 100, y: 80 }, 10)).toBeNull()
  })
  it('copies groups and joined lines as a separate set', () => {
    const a = shape(0, 0, { group: 'one' }), b = shape(300, 0, { group: 'one' }), other = shape(900, 0)
    const copies = cloneEls([a, b, line({ from: a.id, to: b.id }), line({ from: a.id, to: other.id })], page, 10, 5, 5)
    const [ca, cb, join, loose] = copies as [ShapeEl, ShapeEl, LineEl, LineEl]
    expect(new Set(copies.map((el) => el.id)).size).toBe(4)
    expect(ca.group).toBe(cb.group); expect(ca.group).not.toBe('one')
    expect(join).toMatchObject({ from: ca.id, to: cb.id }); expect(loose.to).toBeNull()
  })
})

describe('tidying drawn shapes', () => {
  const path = (corners: number[][]) => corners.slice(1).flatMap(([x, y], i) => Array.from({ length: 20 }, (_, k) => ({ x: corners[i][0] + ((x - corners[i][0]) * k) / 20 + Math.sin(k * 9) * 1.5, y: corners[i][1] + ((y - corners[i][1]) * k) / 20 + Math.cos(k * 7) * 1.5 })))
  it('knows lines, boxes, triangles, diamonds and circles', () => {
    expect(recognise(path([[0, 0], [300, 120]]))?.type).toBe('line')
    expect(recognise(path([[0, 0], [200, 0], [200, 140], [0, 140], [0, 0]]))).toMatchObject({ shape: 'rect' })
    expect(recognise(path([[100, 0], [200, 180], [0, 180], [100, 0]]))).toMatchObject({ shape: 'triangle' })
    expect(recognise(path([[100, 0], [200, 100], [100, 200], [0, 100], [100, 0]]))).toMatchObject({ shape: 'diamond' })
    expect(recognise(Array.from({ length: 60 }, (_, i) => ({ x: Math.cos((i / 59) * 6.28) * 90, y: Math.sin((i / 59) * 6.28) * 60 })))).toMatchObject({ shape: 'ellipse' })
  })
  it('leaves handwriting alone', () => {
    expect(recognise(Array.from({ length: 80 }, (_, i) => ({ x: i * 3, y: Math.sin(i / 3) * 30 })))).toBeNull()
    expect(recognise(path([[0, 0], [10, 8]]))).toBeNull()
  })
})

describe('boards from elsewhere', () => {
  it('keeps every kind of object unchanged', () => {
    const base = baseEl(page, 3)
    const box = { x: 1, y: 2, w: 30, h: 40 }
    const els: El[] = [
      shape(0, 0), line({ bend: 12 }), note('hi'),
      { ...base, ...box, type: 'text', text: 'a', color: 'ink', font: 20, align: 'center' },
      { ...base, ...box, type: 'stroke', pts: [0, 0, 0.5], color: '#ff0000', size: 3, pen: 'pen' },
      { ...base, ...box, type: 'image', src: 'data:image/png;base64,AAAA', name: 'x' },
      { ...base, ...box, type: 'data', kind: 'heap', src: '1', title: '', pointers: '', marks: ['0'] },
      { ...base, ...box, type: 'code', code: '1', title: '', showCode: false },
      { ...base, ...box, type: 'plot', src: 'x', x0: 0, x1: 1, y0: 0, y1: 1 },
      { ...base, ...box, type: 'quiz', prompt: 'p', answer: 'a', hint: 'h' },
    ]
    for (const el of els) expect(cleanEl(JSON.parse(JSON.stringify(el)))).toEqual(el)
  })
  it('refuses remote images, scripts and broken numbers', () => {
    const image = { ...baseEl(page, 1), type: 'image', x: 0, y: 0, w: 1, h: 1, name: '' }
    for (const src of ['https://example.com/a.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 5]) expect(cleanEl({ ...image, src })).toBeNull()
    expect(cleanEl({ ...shape(0, 0), id: '__proto__' })).toBeNull()
    expect(cleanEl({ ...shape(0, 0), x: Number.NaN, w: Infinity, color: 'url(x)' })).toMatchObject({ x: 0, w: 100, color: 'ink' })
    expect(cleanEl({ type: 'iframe', id: 'a', page: 'b' })).toBeNull()
  })
  it('drops what it cannot read and says how much', () => {
    const good = shape(0, 0)
    const loaded = cleanDoc({ ...doc, els: { a: good, b: { nonsense: true }, c: { ...shape(0, 0), page: 'missing' } } })
    expect(loaded?.dropped).toBe(2)
    expect(Object.keys(loaded!.doc.els)).toEqual([good.id])
    for (const bad of [null, [], {}, { id: 'x', pages: {}, els: {} }]) expect(cleanDoc(bad)).toBeNull()
  })
})
