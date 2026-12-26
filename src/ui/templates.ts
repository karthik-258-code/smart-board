import { baseEl } from '../model/doc.ts'
import { newId } from '../model/ids.ts'
import { LINE, textWidth } from '../draw/text.ts'
import type { Doc, El, LineEl, NoteEl, Page, ShapeEl, TextEl } from '../model/types.ts'
import { SAMPLES } from '../lang/samples.ts'

/** Ready-made layouts. Every one is made of ordinary objects that can be changed freely afterwards. */
type Kit = {
  els: El[]
  text: (x: number, y: number, text: string, font?: number, align?: TextEl['align']) => TextEl
  box: (x: number, y: number, w: number, h: number, more?: Partial<ShapeEl>) => ShapeEl
  line: (x: number, y: number, w: number, h: number, more?: Partial<LineEl>) => LineEl
  note: (x: number, y: number, text: string, paper: string, side?: number) => NoteEl
}
function kit(): Kit {
  const els: El[] = []
  const add = <T extends El>(fields: Omit<T, 'id' | 'page' | 'z' | 'rot' | 'opacity' | 'locked' | 'group'>): T => { const el = { ...baseEl('', els.length + 1), ...fields } as unknown as T; els.push(el); return el }
  return {
    els,
    text: (x, y, text, font = 30, align = 'left') => {
      const w = Math.max(...text.split('\n').map((line) => textWidth(line, font))) + 2
      return add<TextEl>({ type: 'text', x: align === 'center' ? x - w / 2 : x, y, w, h: text.split('\n').length * font * LINE, text, font, align, color: 'ink' })
    },
    box: (x, y, w, h, more) => add<ShapeEl>({ type: 'shape', x, y, w, h, shape: 'rect', color: 'ink', fill: 'none', size: 3, dash: 'solid', text: '', font: 24, ...more }),
    line: (x, y, w, h, more) => add<LineEl>({ type: 'line', x, y, w, h, color: 'ink', size: 3, dash: 'solid', heads: 'none', bend: 0, from: null, to: null, text: '', ...more }),
    note: (x, y, text, paper, side = 170) => add<NoteEl>({ type: 'note', x, y, w: side, h: side, text, paper, font: 24 }),
  }
}
const columns = (names: string[], width: number, height: number) => ({ text, line }: Kit) => {
  names.forEach((name, i) => { text(i * width + width / 2, 0, name, 30, 'center'); if (i) line(i * width, 0, 0, height) })
  line(0, 54, names.length * width, 0)
}

const LAYOUTS: Array<{ name: string; build: (k: Kit) => void }> = [
  { name: 'T-chart', build: columns(['For', 'Against'], 420, 560) },
  { name: 'Know, wonder, learned', build: columns(['What we know', 'What we wonder', 'What we learned'], 380, 560) },
  {
    name: 'Venn diagram', build: ({ box, text }) => {
      box(0, 60, 520, 520, { shape: 'ellipse', color: '#1f5fd0' }); box(320, 60, 520, 520, { shape: 'ellipse', color: '#d6322d' })
      text(170, 0, 'First', 30, 'center'); text(670, 0, 'Second', 30, 'center'); text(420, 300, 'Both', 26, 'center')
    },
  },
  {
    name: 'Mind map', build: ({ box, line }) => {
      const middle = box(340, 240, 260, 120, { shape: 'ellipse', text: 'Main idea', fill: '#ffe07a', font: 30 })
      for (const [i, [x, y]] of [[0, 0], [360, 0], [720, 0], [0, 500], [360, 500], [720, 500]].entries()) {
        const idea = box(x, y, 220, 90, { text: `Idea ${i + 1}`, color: ['#1f5fd0', '#d6322d', '#12805c', '#8a3fb5', '#e07b00', '#0c8a99'][i] })
        line(470, 300, x + 110 - 470, y + 45 - 300, { from: middle.id, to: idea.id, color: idea.color })
      }
    },
  },
  {
    name: 'Flowchart', build: ({ box, line }) => {
      const start = box(200, 0, 200, 80, { shape: 'ellipse', text: 'Start' })
      const check = box(180, 150, 240, 150, { shape: 'diamond', text: 'Ready?' })
      const yes = box(200, 380, 200, 90, { text: 'Go ahead' })
      const no = box(540, 180, 200, 90, { text: 'Prepare' })
      const join = (a: ShapeEl, b: ShapeEl, text = '', bend = 0) => line(a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2, { from: a.id, to: b.id, heads: 'end', text, bend })
      join(start, check); join(check, yes, 'Yes'); join(check, no, 'No'); join(no, start, '', 60)
    },
  },
  {
    name: 'Weekly plan', build: ({ box, text, line }) => {
      const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
      box(0, 0, 1100, 620)
      days.forEach((day, i) => { text(i * 220 + 110, 14, day, 26, 'center'); if (i) line(i * 220, 0, 0, 620) })
      line(0, 62, 1100, 0); line(0, 341, 1100, 0, { dash: 'dashed', size: 2 })
    },
  },
  {
    name: 'Timeline', build: ({ line, box, text }) => {
      line(0, 200, 1080, 0, { heads: 'end', size: 5 })
      for (let i = 0; i < 5; i += 1) { box(80 + i * 210 - 11, 189, 22, 22, { shape: 'ellipse', fill: '#1f5fd0', color: '#1f5fd0' }); text(80 + i * 210, i % 2 ? 235 : 130, `Event ${i + 1}`, 26, 'center') }
    },
  },
  {
    name: 'Four squares', build: ({ box, text }) => {
      ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'].forEach((name, i) => { const x = (i % 2) * 460, y = Math.floor(i / 2) * 320; box(x, y, 440, 300, { color: ['#12805c', '#d6322d', '#1f5fd0', '#e07b00'][i] }); text(x + 18, y + 14, name, 26) })
    },
  },
  {
    name: 'Task board', build: (k) => {
      columns(['To do', 'Doing', 'Done'], 300, 560)(k)
      k.note(65, 90, 'First task', '#ffe07a'); k.note(65, 290, 'Second task', '#ffb8cf'); k.note(365, 90, 'Under way', '#a9d8ff')
    },
  },
  {
    name: 'Exit ticket', build: ({ box, text }) => {
      text(0, 0, 'Before you go', 40);
      ['One thing I learned', 'One question I still have', 'How sure am I, from 1 to 5?'].forEach((name, i) => { text(0, 80 + i * 170, name, 26); box(0, 120 + i * 170, 720, 110, { size: 2 }) })
    },
  },
]
export const TEMPLATES = LAYOUTS.map(({ name, build }) => ({ name, make: () => { const k = kit(); build(k); return k.els } }))

/** The lesson behind "Open the sample lesson". */
export function sampleLesson(): { name: string; surface?: 'green'; els: El[] }[] {
  const code = SAMPLES[0]
  const one = kit()
  one.text(0, 0, 'Binary search', 56)
  one.text(0, 76, 'Halve the list each time. Press Run, then step through it.', 28)
  one.els.push({ ...baseEl('', 90), type: 'code', x: 0, y: 140, w: 1120, h: 500, code: code.code, title: 'Find 38 in the list', showCode: true })
  one.note(1160, 150, 'Why must the list be sorted first?', '#ffe07a', 210)
  one.els.push({ ...baseEl('', 92), type: 'quiz', x: 1160, y: 400, w: 330, h: 240, prompt: 'A sorted list has 1000 numbers. At most how many steps does binary search need?', answer: '10', hint: 'How often can you halve 1000 before 1 is left?' })
  const two = kit()
  two.text(0, 0, 'Pictures of data', 52)
  const data = (x: number, y: number, w: number, h: number, fields: { kind: 'tree' | 'digraph' | 'array'; src: string; title: string; pointers?: string; marks?: string[] }) => two.els.push({ ...baseEl('', two.els.length + 1), type: 'data', x, y, w, h, pointers: '', marks: [], ...fields })
  data(0, 110, 380, 300, { kind: 'tree', src: '8, 3, 11, 1, 6, -, 14', title: 'Binary tree', marks: ['0', '1', '4'] })
  data(470, 110, 420, 300, { kind: 'digraph', src: 'A>B:4, A>C:1, C>B:2, B>D:5, C>D:8', title: 'Shortest path' })
  data(0, 470, 600, 150, { kind: 'array', src: '2, 1, 5, 1, 3, 9, 4, 2', title: 'Sliding window', pointers: 'window=3..5' })
  two.els.push({ ...baseEl('', 95), type: 'plot', x: 960, y: 110, w: 480, h: 360, src: 'y = x^2 / 4 - 3\ny = 2 sin(x)', x0: -8, x1: 8, y0: -6, y1: 6 })
  return [{ name: 'Binary search', els: one.els }, { name: 'Pictures of data', els: two.els }]
}
export function sampleBoard(): Doc {
  const doc: Doc = { id: newId(), title: 'Sample lesson', pages: {}, els: {} }
  sampleLesson().forEach(({ name, els }, i) => {
    const page: Page = { id: newId(), name, order: i + 1, surface: 'white', pattern: 'dots' }
    doc.pages[page.id] = page
    for (const el of els) doc.els[el.id] = { ...el, page: page.id }
  })
  return doc
}
