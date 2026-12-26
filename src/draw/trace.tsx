import type { HeapNode, IndexNames, Run, Step, SVal } from '../lang/interpreter.ts'
import { drawGraph, drawGrid, drawList, drawRow, drawTable, drawTree, flow, Label, type Cell, type CellState, type Figure, type GraphEdge, type ListNode, type Pointer, type TreeNode } from './structures.tsx'
import { textWidth } from './text.ts'
import type { Theme } from './theme.ts'

type Heap = Record<number, HeapNode>
const NAMES = ['value', 'val', 'data', 'key', 'name', 'id', 'label']

function field(node: HeapNode | undefined, name: string): SVal | undefined {
  return node?.k === 'object' ? node.fields.find(([key]) => key === name)?.[1] : undefined
}
function brief(value: SVal | undefined, heap: Heap, depth = 0): string {
  if (!value) return ''
  if (value.t !== 'ref') return value.v
  const node = heap[value.id]
  if (!node) return '…'
  if (node.k === 'object') {
    for (const name of NAMES) { const v = field(node, name); if (v && v.t !== 'ref') return v.v }
    return node.cls || '{…}'
  }
  if (depth > 1) return '[…]'
  if (node.k === 'map') return `Map(${node.entries.length})`
  const text = node.items.slice(0, 8).map((item) => brief(item, heap, depth + 1)).join(', ')
  return node.k === 'array' ? `[${text}]` : `{${text}}`
}
const isTree = (node?: HeapNode) => !!field(node, 'left') && !!field(node, 'right')
const isList = (node?: HeapNode) => !!field(node, 'next') && !isTree(node)
const links = (node: HeapNode | undefined) => (node?.k === 'object' ? node.fields.flatMap(([name, v]) => (['left', 'right', 'next'].includes(name) && v.t === 'ref' ? [v.id] : [])) : [])

function reach(start: number, heap: Heap): Set<number> {
  const seen = new Set([start])
  const queue = [start]
  while (queue.length) for (const id of links(heap[queue.pop()!])) if (!seen.has(id)) { seen.add(id); queue.push(id) }
  return seen
}

/** Reads { A: ["B"] }, Map or [[1, 2], [0]] as a graph when every entry names other entries. */
function asGraph(name: string, node: HeapNode, heap: Heap): { nodes: string[]; edges: GraphEdge[]; directed: boolean } | null {
  let rows: Array<[string, SVal]>
  if (node.k === 'object') rows = node.fields
  else if (node.k === 'map') rows = node.entries.map(([k, v]) => [brief(k, heap), v])
  else if (node.k === 'array' && /graph|adj|neighbou?r/i.test(name)) rows = node.items.map((v, i) => [String(i), v])
  else return null
  if (rows.length < 2 || rows.length > 40) return null
  const keys = new Set(rows.map(([key]) => key))
  const edges: GraphEdge[] = []
  for (const [from, value] of rows) {
    const list = value.t === 'ref' ? heap[value.id] : undefined
    if (list?.k !== 'array' && list?.k !== 'set') return null
    for (const item of list.items) {
      const pair = item.t === 'ref' ? heap[item.id] : undefined
      const to = pair?.k === 'array' ? brief(pair.items[0], heap) : brief(item, heap)
      if (!keys.has(to)) return null
      edges.push({ from, to, label: pair?.k === 'array' && pair.items[1] ? brief(pair.items[1], heap) : undefined })
    }
  }
  if (edges.length === 0) return null
  const has = new Set(edges.map((edge) => `${edge.from} ${edge.to}`))
  const directed = edges.some((edge) => !has.has(`${edge.to} ${edge.from}`))
  return { nodes: [...keys], edges: directed ? edges : edges.filter((edge) => edge.from <= edge.to), directed }
}

export function drawStep(step: Step, before: Step | undefined, indexNames: IndexNames, t: Theme, width: number): Figure {
  const heap = step.heap
  const states = new Map<string, CellState>()
  for (const touch of step.touched) {
    const key = `${touch.id}:${touch.key}`
    if (touch.write || !states.has(key)) states.set(key, touch.write ? 'write' : 'read')
  }
  const last = step.frames.length - 1
  const shown = last === 0 ? [step.frames[0]] : [step.frames[last], step.frames[0]]
  // The function that is running hides names of the main program, as it does in the language.
  const visible = new Map<string, SVal>()
  for (const frame of shown) for (const [name, value] of frame.vars) if (!visible.has(name)) visible.set(name, value)

  const labels = new Map<number, string[]>()
  const plain: Array<{ name: string; text: string; changed: boolean }> = []
  const old = new Map([...(before?.frames[0]?.vars ?? []), ...(before && before.frames.length === step.frames.length ? before.frames[last].vars : [])])
  for (const [name, value] of visible) {
    if (value.t === 'ref') labels.set(value.id, [...(labels.get(value.id) ?? []), name])
    else {
      const was = old.get(name)
      plain.push({ name, text: value.t === 'str' ? JSON.stringify(value.v) : value.v, changed: !was || was.t === 'ref' || was.v !== value.v })
    }
  }
  const pointers = (names: string[], use: 'index' | 'row' | 'column', length: number): Pointer[] => {
    const found = new Map<string, Pointer>()
    for (const name of names) for (const index of indexNames[name]?.[use] ?? []) {
      const value = visible.get(index)
      if (value?.t === 'num' && Number.isInteger(Number(value.v)) && Number(value.v) >= 0 && Number(value.v) < length) found.set(index, { name: index, at: Number(value.v) })
    }
    return [...found.values()]
  }

  const figures: Array<Figure & { title?: string }> = []
  const linked = [...labels.keys()].filter((id) => isTree(heap[id]) || isList(heap[id]))
  const reached = new Map(linked.map((id) => [id, reach(id, heap)]))
  const roots = linked.filter((id, i) => !linked.some((other, j) => other !== id && reached.get(other)!.has(id) && !(reached.get(id)!.has(other) && i < j)))
  const tags = (id: number) => labels.get(id)
  for (const root of roots) {
    if (isTree(heap[root])) {
      const seen = new Set<number>()
      const build = (value: SVal | undefined): TreeNode | null => {
        if (value?.t !== 'ref' || seen.has(value.id) || !isTree(heap[value.id])) return null
        seen.add(value.id)
        const id = value.id
        const written = ['left', 'right', ...NAMES].some((name) => states.get(`${id}:${name}`) === 'write')
        return { text: brief(value, heap), key: String(id), state: written ? 'write' : NAMES.some((name) => states.has(`${id}:${name}`)) ? 'read' : undefined, tags: tags(id), children: [build(field(heap[id], 'left')), build(field(heap[id], 'right'))] }
      }
      figures.push(drawTree(build({ t: 'ref', id: root }), t))
    } else {
      const nodes: ListNode[] = []
      const order: number[] = []
      let value: SVal | undefined = { t: 'ref', id: root }
      while (value?.t === 'ref' && isList(heap[value.id]) && !order.includes(value.id)) {
        const id: number = value.id
        order.push(id)
        nodes.push({ text: brief(value, heap), key: String(id), tags: tags(id), state: states.get(`${id}:next`) === 'write' ? 'write' : NAMES.some((name) => states.has(`${id}:${name}`)) ? 'read' : undefined })
        value = field(heap[id], 'next')
      }
      figures.push(drawList(nodes, t, value?.t === 'ref' && order.includes(value.id) ? order.indexOf(value.id) : 'null'))
    }
  }

  for (const [id, names] of labels) {
    const node = heap[id]
    if (!node || linked.includes(id)) continue
    const title = names.join(', ')
    const graph = names.map((name) => asGraph(name, node, heap)).find(Boolean)
    if (graph) {
      const at = plain.filter((p) => !['true', 'false'].includes(p.text))
      figures.push({ ...drawGraph(graph.nodes.map((name) => ({ text: name, key: name, state: states.get(`${id}:${name}`), tags: at.filter((p) => p.text === name || p.text === JSON.stringify(name)).map((p) => p.name) })), graph.edges, graph.directed, t), title })
      continue
    }
    if (node.k === 'array') {
      const rows = node.items.map((item) => (item.t === 'ref' && heap[item.id]?.k === 'array' ? heap[item.id] : null))
      if (rows.length > 0 && rows.every(Boolean)) {
        const grid = rows.map((row, r): Cell[] => (row!.k === 'array' ? row!.items : []).slice(0, 40).map((item, c) => ({ text: brief(item, heap), key: `${r}:${c}`, state: states.get(`${(node.items[r] as { id: number }).id}:${c}`) })))
        const columns = Math.max(0, ...grid.map((row) => row.length))
        figures.push({ ...drawGrid(grid, t, { row: pointers(names, 'row', grid.length), column: pointers(names, 'column', columns) }), title })
      } else figures.push({ ...drawRow(node.items.slice(0, 60).map((item, i) => ({ text: brief(item, heap), key: String(i), state: states.get(`${id}:${i}`) })), t, { pointers: pointers(names, 'index', node.items.length), more: node.more + Math.max(0, node.items.length - 60) }), title })
    } else if (node.k === 'set') figures.push({ ...drawRow(node.items.map((item, i) => ({ text: brief(item, heap), key: String(i), state: item.t === 'ref' ? undefined : states.get(`${id}:${item.v}`) })), t, { indexes: false }), title })
    else {
      const entries = node.k === 'map' ? node.entries.map(([k, v]) => ({ key: brief(k, heap), value: brief(v, heap) })) : node.fields.map(([k, v]) => ({ key: k, value: brief(v, heap) }))
      figures.push({ ...drawTable(entries.map((entry) => ({ ...entry, id: entry.key, state: states.get(`${id}:${entry.key}`) })), t), title })
    }
  }

  const chips = drawChips(plain, t, width)
  const parts = [drawCalls(step.frames.map((frame) => frame.name), t, width), chips, flow(figures, t, width)].filter((figure) => figure.h > 0)
  return flow(parts, t, 1, 20)
}

function drawChips(items: Array<{ name: string; text: string; changed: boolean }>, t: Theme, width: number): Figure {
  if (items.length === 0) return { w: 0, h: 0, node: null }
  let x = 0, y = 0, widest = 0
  const placed = items.map((item) => {
    const nw = textWidth(item.name, 17, false, 650)
    const w = nw + textWidth(item.text, 17) + 34
    if (x > 0 && x + w > width) { x = 0; y += 42 }
    const spot = { item, x, y, w, nw }
    x += w + 10
    widest = Math.max(widest, x - 10)
    return spot
  })
  return {
    w: widest, h: y + 34,
    node: <g>{placed.map((p) => <g key={p.item.name} transform={`translate(${p.x} ${p.y})`}>
      <rect width={p.w} height={34} rx={6} fill={p.item.changed ? t.writeFill : t.cell} stroke={p.item.changed ? t.write : 'none'} strokeWidth={2} />
      <Label x={12} y={17} text={p.item.name} size={17} weight={650} fill={t.ink} anchor="start" />
      <Label x={22 + p.nw} y={17} text={p.item.text} size={17} fill={t.ink} anchor="start" />
    </g>)}</g>,
  }
}

function drawCalls(names: string[], t: Theme, width: number): Figure {
  if (names.length < 2) return { w: 0, h: 0, node: null }
  let list = names
  const size = (all: string[]) => all.reduce((sum, name) => sum + textWidth(name, 16) + 34, 0)
  while (list.length > 3 && size(list) > width) list = [list[0], '…', ...list.slice(list[1] === '…' ? 3 : 2)]
  let x = 0
  const spots = list.map((name, i) => { const spot = { name, x, w: textWidth(name, 16) + 20, top: i === list.length - 1 }; x += spot.w + 14; return spot })
  return {
    w: x, h: 30,
    node: <g>{spots.map((spot, i) => <g key={i}>
      {i > 0 && <path d={`M${spot.x - 11} 10l6 5l-6 5`} fill="none" stroke={t.edge} strokeWidth={2} />}
      <rect x={spot.x} width={spot.w} height={30} rx={15} fill={spot.top ? t.readFill : t.cell} />
      <Label x={spot.x + spot.w / 2} y={15} text={spot.name} size={16} fill={t.ink} />
    </g>)}</g>,
  }
}

export const drawRun = (run: Run, index: number, t: Theme, width: number): Figure => drawStep(run.steps[index], run.steps[index - 1], run.indexNames, t, width)
