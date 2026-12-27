import type { DataEl, DataKind } from '../model/types.ts'
import { drawGraph, drawGrid, drawList, drawRow, drawStack, drawTable, drawTree, flow, type Cell, type Figure, type GraphEdge, type Pointer, type TreeNode } from './structures.tsx'
import type { Theme } from './theme.ts'

export const DATA_HELP: Record<DataKind, { name: string; hint: string; start: string }> = {
  array: { name: 'Array', hint: 'Values separated by commas', start: '4, 8, 15, 16, 23' },
  table: { name: 'Table', hint: 'One row per line, cells separated by commas', start: '0, 0, 0\n0, 1, 1\n0, 1, 2' },
  stack: { name: 'Stack', hint: 'Values separated by commas; the last one is on top', start: '3, 7, 12' },
  queue: { name: 'Queue', hint: 'Values separated by commas; the first one is at the front', start: 'A, B, C' },
  list: { name: 'Linked list', hint: 'Values separated by commas', start: '4, 8, 12' },
  tree: { name: 'Binary tree', hint: 'Values level by level; use - for a gap', start: '8, 3, 11, 1, 6, -, 14' },
  heap: { name: 'Heap', hint: 'Values separated by commas, in array order', start: '1, 3, 5, 7, 9, 8' },
  graph: { name: 'Graph', hint: 'Links such as A-B, B-C:4 (4 is a weight)', start: 'A-B, A-C, B-D, C-D, D-E' },
  digraph: { name: 'Directed graph', hint: 'Arrows such as A>B, B>C:4 (4 is a weight)', start: 'A>B, A>C, B>D, C>D' },
  map: { name: 'Hash map', hint: 'One key: value per line', start: 'apple: 3\npear: 5' },
  trie: { name: 'Trie', hint: 'Words separated by commas', start: 'car, cat, dog, do' },
}

const values = (src: string) => src.split(/[,\n]/).map((part) => part.trim()).filter(Boolean).slice(0, 200)

export function parsePointers(text: string): Array<{ name: string; at: string; to?: string }> {
  return text.split(/[,\n]/).flatMap((part) => {
    const match = /^\s*([^=]+?)\s*=\s*(.+?)(?:\s*\.\.\s*(.+?))?\s*$/.exec(part)
    return match ? [{ name: match[1], at: match[2], ...(match[3] === undefined ? {} : { to: match[3] }) }] : []
  })
}
export function parseGraph(src: string, directed: boolean): { nodes: string[]; edges: GraphEdge[] } {
  const nodes: string[] = []
  const edges: GraphEdge[] = []
  const add = (name: string) => { if (!nodes.includes(name) && nodes.length < 60) nodes.push(name); return name }
  for (const part of values(src)) {
    const match = (directed ? /^(.+?)\s*-?>\s*([^:]+?)(?:\s*:\s*(.+))?$/ : /^(.+?)\s*-+\s*([^:]+?)(?:\s*:\s*(.+))?$/).exec(part)
    if (match) edges.push({ from: add(match[1]), to: add(match[2]), label: match[3] })
    else add(part)
  }
  return { nodes, edges }
}
/** Level order with gaps, the way tree exercises are usually written. */
export function parseTree(src: string): { cells: string[]; children: Array<[number | null, number | null]> } {
  const parts = values(src)
  const cells: string[] = []
  const children: Array<[number | null, number | null]> = []
  const gap = (part: string | undefined) => part === undefined || part === '-' || part.toLowerCase() === 'null'
  if (gap(parts[0])) return { cells, children }
  cells.push(parts[0]); children.push([null, null])
  let next = 1
  for (let parent = 0; parent < cells.length && next < parts.length; parent += 1) {
    for (const side of [0, 1] as const) {
      const part = parts[next++]
      if (gap(part)) continue
      children[parent][side] = cells.push(part) - 1
      children.push([null, null])
    }
  }
  return { cells, children }
}

export function drawData(el: Pick<DataEl, 'kind' | 'src' | 'title' | 'pointers' | 'marks'>, t: Theme): Figure {
  const marks = new Set(el.marks)
  const cell = (text: string, key: string): Cell => ({ text, key, state: marks.has(key) ? 'mark' : undefined })
  const cells = () => values(el.src).map((text, i) => cell(text, String(i)))
  const named = parsePointers(el.pointers)
  const positions: Pointer[] = named.map((p) => ({ name: p.name, at: Number(p.at), ...(p.to === undefined ? {} : { to: Number(p.to) }) }))
  const tagsAt = (key: string) => named.filter((p) => p.at === key).map((p) => p.name)
  let figure: Figure
  switch (el.kind) {
    case 'array': figure = drawRow(cells(), t, { pointers: positions }); break
    case 'queue': figure = drawRow(cells(), t, { pointers: positions, indexes: false, ends: ['front', 'back'] }); break
    case 'stack': figure = drawStack(cells(), t); break
    case 'table': figure = drawGrid(el.src.split('\n').filter((line) => line.trim()).slice(0, 60).map((line, r) => line.split(',').slice(0, 60).map((text, c) => cell(text.trim(), `${r}:${c}`))), t); break
    case 'list': figure = drawList(cells().map((c) => ({ ...c, tags: tagsAt(c.key) })), t); break
    case 'tree': {
      const { cells: texts, children } = parseTree(el.src)
      const build = (i: number | null): TreeNode | null => (i === null ? null : { ...cell(texts[i], String(i)), tags: tagsAt(texts[i]), children: children[i].map(build) })
      figure = drawTree(texts.length ? build(0) : null, t)
      break
    }
    case 'heap': {
      const row = cells()
      const build = (i: number): TreeNode | null => (i >= row.length ? null : { ...row[i], children: [build(2 * i + 1), build(2 * i + 2)] })
      figure = flow([drawTree(build(0), t), drawRow(row, t, { pointers: positions })], t, 1, 18)
      break
    }
    case 'graph': case 'digraph': {
      const { nodes, edges } = parseGraph(el.src, el.kind === 'digraph')
      figure = drawGraph(nodes.map((name) => ({ ...cell(name, name), tags: tagsAt(name) })), edges, el.kind === 'digraph', t)
      break
    }
    case 'map': {
      const entries = el.src.split('\n').filter((line) => line.trim()).slice(0, 100).map((line) => {
        const at = line.indexOf(':')
        const key = (at < 0 ? line : line.slice(0, at)).trim()
        return { key, value: at < 0 ? '' : line.slice(at + 1).trim(), id: key, state: marks.has(key) ? 'mark' as const : undefined }
      })
      figure = drawTable(entries, t)
      break
    }
    case 'trie': {
      const root: TreeNode = { ...cell('', ''), children: [] }
      for (const word of values(el.src)) {
        let node = root
        for (const letter of word) {
          let child = node.children.find((c) => c!.text === letter)
          if (!child) { child = { ...cell(letter, node.key + letter), children: [] }; node.children.push(child) }
          node = child
        }
        node.end = true
      }
      figure = drawTree(root, t, false)
      break
    }
  }
  return el.title ? flow([{ ...figure, title: el.title }], t, Infinity) : figure
}
