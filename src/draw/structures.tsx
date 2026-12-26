import type { ReactNode } from 'react'
import { MONO, SANS, type Theme } from './theme.ts'
import { textWidth } from './text.ts'

export type Figure = { w: number; h: number; node: ReactNode }
export type CellState = 'read' | 'write' | 'mark' | undefined
export type Cell = { text: string; key: string; state?: CellState }
export type Pointer = { name: string; at: number; to?: number }

const H = 44
const colours = (state: CellState, t: Theme) => ({
  fill: state === 'read' ? t.readFill : state === 'write' ? t.writeFill : state === 'mark' ? t.markFill : t.cell,
  stroke: state === 'read' ? t.read : state === 'write' ? t.write : state === 'mark' ? t.mark : t.edge,
  width: state ? 2.5 : 1.25,
})
const cellWidth = (cells: Cell[], least = 46) => Math.min(170, Math.max(least, ...cells.map((cell) => textWidth(cell.text, 18) + 20)))
const clip = (text: string, size: number, width: number) => {
  if (textWidth(text, size) <= width) return text
  let n = text.length
  while (n > 1 && textWidth(`${text.slice(0, n)}…`, size) > width) n -= 1
  return `${text.slice(0, n)}…`
}

export function Label({ x, y, text, size = 18, fill, anchor = 'middle', mono, weight }: { x: number; y: number; text: string; size?: number; fill: string; anchor?: 'start' | 'middle' | 'end'; mono?: boolean; weight?: number }) {
  return <text x={x} y={y} dy="0.35em" fontSize={size} fontFamily={mono ? MONO : SANS} fontWeight={weight} fill={fill} textAnchor={anchor} xmlSpace="preserve">{text}</text>
}
function Box({ cell, x, y, w, h = H, t, r = 0 }: { cell: Cell; x: number; y: number; w: number; h?: number; t: Theme; r?: number }) {
  const c = colours(cell.state, t)
  return <g data-cell={cell.key}>
    <rect x={x} y={y} width={w} height={h} rx={r} fill={c.fill} stroke={c.stroke} strokeWidth={c.width} />
    <Label x={x + w / 2} y={y + h / 2} text={clip(cell.text, 18, w - 8)} fill={t.ink} />
  </g>
}
function Head({ x, y, angle, fill, size = 9 }: { x: number; y: number; angle: number; fill: string; size?: number }) {
  return <path d={`M0 0L${-size} ${-size * 0.55}L${-size} ${size * 0.55}Z`} fill={fill} transform={`translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`} />
}

/** A row of cells with positions below, named pointers under those, and brackets for ranges. */
export function drawRow(cells: Cell[], t: Theme, options: { pointers?: Pointer[]; indexes?: boolean; ends?: [string, string]; more?: number } = {}): Figure {
  const { pointers = [], indexes = true, ends, more = 0 } = options
  const w = cellWidth(cells)
  const left = ends ? textWidth(ends[0], 14) + 12 : 0
  const right = (ends ? textWidth(ends[1], 14) + 12 : 0) + (more ? 70 : 0)
  if (cells.length === 0) return { w: Math.max(90, left + right + 90), h: H, node: <g><rect x={left} width={90} height={H} rx={4} fill="none" stroke={t.edge} strokeDasharray="5 5" /><Label x={left + 45} y={H / 2} text="empty" size={15} fill={t.soft} />{ends && <Label x={0} y={H / 2} text={ends[0]} size={14} fill={t.soft} anchor="start" />}</g> }
  const stacked = new Map<number, string[]>()
  for (const p of pointers) if (p.to === undefined && p.at >= 0 && p.at < cells.length) stacked.set(p.at, [...(stacked.get(p.at) ?? []), p.name])
  const ranges = pointers.filter((p) => p.to !== undefined && p.at >= 0 && p.to >= p.at && p.to < cells.length)
  const top = ranges.length * 28
  const below = top + H + (indexes ? 20 : 0)
  // Neighbouring names are staggered when they are wider than a cell.
  const wide = [...stacked.values()].some((names) => textWidth(names.join(', '), 16, false, 650) > w - 4)
  const tier = (index: number) => (wide && index % 2 ? 20 : 0)
  return {
    w: left + cells.length * w + right, h: below + (stacked.size ? 34 + (wide ? 20 : 0) : 0),
    node: <g>
      {ends && <><Label x={0} y={top + H / 2} text={ends[0]} size={14} fill={t.soft} anchor="start" /><Label x={left + cells.length * w + 12} y={top + H / 2} text={ends[1]} size={14} fill={t.soft} anchor="start" /></>}
      {ranges.map((range, i) => {
        const x0 = left + range.at * w + 2
        const x1 = left + (range.to! + 1) * w - 2
        const y = top - 6 - i * 28
        return <g key={i}><path d={`M${x0} ${y}v-6H${x1}v6`} fill="none" stroke={t.mark} strokeWidth={2} /><Label x={(x0 + x1) / 2} y={y - 14} text={range.name} size={15} weight={650} fill={t.mark} /></g>
      })}
      {cells.map((cell, i) => <g key={i}>
        <Box cell={cell} x={left + i * w} y={top} w={w} t={t} />
        {indexes && <Label x={left + i * w + w / 2} y={top + H + 11} text={String(i)} size={13} fill={t.soft} />}
      </g>)}
      {cells.map((cell, i) => cell.state && <rect key={`o${i}`} x={left + i * w} y={top} width={w} height={H} fill="none" stroke={colours(cell.state, t).stroke} strokeWidth={2.5} pointerEvents="none" />)}
      {more > 0 && <Label x={left + cells.length * w + 8} y={top + H / 2} text={`+${more} more`} size={14} fill={t.soft} anchor="start" />}
      {[...stacked].map(([i, names]) => {
        const x = left + i * w + w / 2
        return <g key={i}><path d={`M${x} ${below + 2}l-5 8h10z`} fill={t.read} /><Label x={x} y={below + 21 + tier(i)} text={names.join(', ')} size={16} weight={650} fill={t.read} /></g>
      })}
    </g>,
  }
}

export function drawStack(cells: Cell[], t: Theme): Figure {
  const w = cellWidth(cells, 90)
  if (cells.length === 0) return { w, h: H + 8, node: <g><path d={`M0 0V${H + 4}H${w}V0`} fill="none" stroke={t.edge} strokeWidth={2.5} /><Label x={w / 2} y={H / 2} text="empty" size={15} fill={t.soft} /></g> }
  const h = 38
  return {
    w: w + 62, h: cells.length * h + 10,
    node: <g>
      <path d={`M0 0V${cells.length * h + 6}H${w + 8}V0`} fill="none" stroke={t.edge} strokeWidth={2.5} />
      {cells.map((cell, i) => <Box key={i} cell={cell} x={4} y={(cells.length - 1 - i) * h + 2} w={w} h={h - 3} t={t} />)}
      <Label x={w + 16} y={h / 2} text="top" size={15} fill={t.soft} anchor="start" />
    </g>,
  }
}

export function drawGrid(rows: Cell[][], t: Theme, options: { row?: Pointer[]; column?: Pointer[]; indexes?: boolean } = {}): Figure {
  const { row = [], column = [], indexes = true } = options
  const columns = Math.max(1, ...rows.map((cells) => cells.length))
  const w = cellWidth(rows.flat(), 40)
  const h = 38
  const names = (list: Pointer[], i: number) => list.filter((p) => p.at === i).map((p) => p.name).join(', ')
  const left = indexes ? 26 + Math.max(0, ...row.map((p) => textWidth(p.name, 15, false, 650) + 14)) : 0
  const top = indexes ? 22 + (column.length ? 20 : 0) : 0
  return {
    w: left + columns * w + 2, h: top + rows.length * h + 2,
    node: <g>
      {indexes && Array.from({ length: columns }, (_, c) => <g key={c}>
        <Label x={left + c * w + w / 2} y={top - 10} text={String(c)} size={13} fill={t.soft} />
        {names(column, c) && <Label x={left + c * w + w / 2} y={top - 29} text={names(column, c)} size={15} weight={650} fill={t.read} />}
      </g>)}
      {rows.map((cells, r) => <g key={r}>
        {indexes && <Label x={left - 10} y={top + r * h + h / 2} text={String(r)} size={13} fill={t.soft} anchor="end" />}
        {indexes && names(row, r) && <Label x={left - 28} y={top + r * h + h / 2} text={names(row, r)} size={15} weight={650} fill={t.read} anchor="end" />}
        {cells.map((cell, c) => <Box key={c} cell={cell} x={left + c * w} y={top + r * h} w={w} h={h} t={t} />)}
      </g>)}
      {rows.map((cells, r) => cells.map((cell, c) => cell.state && <rect key={`${r}:${c}`} x={left + c * w} y={top + r * h} width={w} height={h} fill="none" stroke={colours(cell.state, t).stroke} strokeWidth={2.5} pointerEvents="none" />))}
    </g>,
  }
}

export type TreeNode = Cell & { children: Array<TreeNode | null>; tags?: string[]; end?: boolean }

/** Every node gets its own column, so branches can never cover each other. */
export function drawTree(root: TreeNode | null, t: Theme, binary = true): Figure {
  if (!root) return { w: 80, h: 40, node: <Label x={40} y={20} text="empty" size={15} fill={t.soft} /> }
  const R = 22
  const gapX = 50
  const gapY = 72
  const placed: Array<{ node: TreeNode; x: number; y: number; parent: number; r: number }> = []
  let column = 0
  let deepest = 0
  const place = (node: TreeNode, depth: number): number => {
    deepest = Math.max(deepest, depth)
    const r = Math.max(R, textWidth(node.text, 18) / 2 + 8)
    const slot = placed.push({ node, x: 0, y: depth * gapY, parent: -1, r }) - 1
    const kids = node.children
    const at: number[] = []
    if (binary) {
      const [left, right] = kids
      if (left) { const i = place(left, depth + 1); placed[i].parent = slot }
      placed[slot].x = column
      column += Math.max(gapX, r * 2 + 8) * (left && right ? 0.8 : 1)
      if (right) { const i = place(right, depth + 1); placed[i].parent = slot }
    } else {
      for (const kid of kids) if (kid) { const i = place(kid, depth + 1); placed[i].parent = slot; at.push(placed[i].x) }
      if (at.length) placed[slot].x = (at[0] + at.at(-1)!) / 2
      else { placed[slot].x = column; column += gapX }
    }
    return slot
  }
  place(root, 0)
  const tagWidth = Math.max(0, ...placed.map((p) => (p.node.tags?.length ? textWidth(p.node.tags.join(', '), 15, false, 650) : 0)))
  const pad = Math.max(...placed.map((p) => p.r), tagWidth / 2) + 4
  const minX = Math.min(...placed.map((p) => p.x))
  const maxX = Math.max(...placed.map((p) => p.x))
  const top = R + (placed.some((p) => p.node.tags?.length) ? 24 : 4)
  const X = (x: number) => x - minX + pad
  return {
    w: maxX - minX + pad * 2, h: top + deepest * gapY + R + 4,
    node: <g>
      {placed.map((p, i) => p.parent >= 0 && <line key={i} x1={X(placed[p.parent].x)} y1={top + placed[p.parent].y} x2={X(p.x)} y2={top + p.y} stroke={t.edge} strokeWidth={2} />)}
      {placed.map((p, i) => {
        const c = colours(p.node.state, t)
        return <g key={i} data-cell={p.node.key}>
          <rect x={X(p.x) - p.r} y={top + p.y - R} width={p.r * 2} height={R * 2} rx={R} fill={c.fill} stroke={c.stroke} strokeWidth={p.node.end ? 4 : c.width + 0.5} />
          <Label x={X(p.x)} y={top + p.y} text={p.node.text} fill={t.ink} />
          {!!p.node.tags?.length && <Label x={X(p.x)} y={top + p.y - R - 12} text={p.node.tags.join(', ')} size={15} weight={650} fill={t.read} />}
        </g>
      })}
    </g>,
  }
}

export type ListNode = Cell & { tags?: string[] }
export function drawList(nodes: ListNode[], t: Theme, end: 'null' | number = 'null'): Figure {
  const w = cellWidth(nodes, 48)
  const step = w + 54
  const tagged = nodes.some((node) => node.tags?.length)
  const top = tagged ? 26 : 0
  const loop = typeof end === 'number'
  return {
    w: nodes.length * step + (loop ? 0 : 40), h: top + H + (loop ? 34 : 0) + 2,
    node: <g>
      {nodes.map((node, i) => {
        const last = i === nodes.length - 1
        const x = i * step
        const y = top + H / 2
        return <g key={i}>
          <Box cell={node} x={x} y={top} w={w} t={t} r={8} />
          {!!node.tags?.length && <Label x={x + w / 2} y={top - 13} text={node.tags.join(', ')} size={15} weight={650} fill={t.read} />}
          {!(last && loop) && <><line x1={x + w + 3} y1={y} x2={x + step - 10} y2={y} stroke={t.edge} strokeWidth={2} /><Head x={x + step - 3} y={y} angle={0} fill={t.edge} /></>}
        </g>
      })}
      {loop ? <><path d={`M${(nodes.length - 1) * step + w / 2} ${top + H + 2}v20H${end * step + w / 2}v-14`} fill="none" stroke={t.edge} strokeWidth={2} /><Head x={end * step + w / 2} y={top + H + 2} angle={-Math.PI / 2} fill={t.edge} /></>
        : <Label x={nodes.length * step + 2} y={top + H / 2} text="null" size={15} fill={t.soft} anchor="start" />}
    </g>,
  }
}

export type GraphEdge = { from: string; to: string; label?: string }
export function drawGraph(nodes: Array<Cell & { tags?: string[] }>, edges: GraphEdge[], directed: boolean, t: Theme): Figure {
  const R = Math.max(22, ...nodes.map((node) => Math.min(60, textWidth(node.text, 18) / 2 + 8)))
  if (nodes.length === 0) return { w: 80, h: 40, node: <Label x={40} y={20} text="empty" size={15} fill={t.soft} /> }
  const radius = nodes.length === 1 ? 0 : Math.max(70, (nodes.length * (R * 2 + 26)) / (2 * Math.PI))
  const rx = radius * 1.35
  const top = nodes.some((node) => node.tags?.length) ? 24 : 0
  const at = new Map(nodes.map((node, i) => {
    const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2 - (nodes.length % 2 ? 0 : Math.PI / nodes.length)
    return [node.key, { x: rx + R + 4 + Math.cos(angle) * rx, y: top + radius + R + 4 + Math.sin(angle) * radius }]
  }))
  const both = new Set(edges.map((edge) => `${edge.from} ${edge.to}`))
  return {
    w: rx * 2 + R * 2 + 8, h: top + radius * 2 + R * 2 + 8,
    node: <g>
      {edges.map((edge, i) => {
        const a = at.get(edge.from)
        const b = at.get(edge.to)
        if (!a || !b) return null
        if (edge.from === edge.to) return <circle key={i} cx={a.x} cy={a.y - R} r={12} fill="none" stroke={t.edge} strokeWidth={2} />
        const angle = Math.atan2(b.y - a.y, b.x - a.x)
        const side = directed && both.has(`${edge.to} ${edge.from}`) ? 7 : 0
        const ox = -Math.sin(angle) * side
        const oy = Math.cos(angle) * side
        const x1 = a.x + Math.cos(angle) * R + ox, y1 = a.y + Math.sin(angle) * R + oy
        const x2 = b.x - Math.cos(angle) * (R + 2) + ox, y2 = b.y - Math.sin(angle) * (R + 2) + oy
        const mx = x1 + (x2 - x1) * 0.32
        const my = y1 + (y2 - y1) * 0.32
        return <g key={i}>
          <line x1={x1} y1={y1} x2={directed ? x2 - Math.cos(angle) * 6 : x2} y2={directed ? y2 - Math.sin(angle) * 6 : y2} stroke={t.edge} strokeWidth={2} />
          {directed && <Head x={x2} y={y2} angle={angle} fill={t.edge} size={11} />}
          {edge.label && <><rect x={mx - textWidth(edge.label, 15) / 2 - 5} y={my - 11} width={textWidth(edge.label, 15) + 10} height={22} rx={4} fill={t.card} /><Label x={mx} y={my} text={edge.label} size={15} fill={t.ink} /></>}
        </g>
      })}
      {nodes.map((node) => {
        const p = at.get(node.key)!
        const c = colours(node.state, t)
        return <g key={node.key} data-cell={node.key}>
          <rect x={p.x - R} y={p.y - 22} width={R * 2} height={44} rx={22} fill={c.fill} stroke={c.stroke} strokeWidth={c.width + 0.5} />
          <Label x={p.x} y={p.y} text={clip(node.text, 18, R * 2 - 8)} fill={t.ink} />
          {!!node.tags?.length && <Label x={p.x} y={p.y - 34} text={node.tags.join(', ')} size={15} weight={650} fill={t.read} />}
        </g>
      })}
    </g>,
  }
}

export function drawTable(entries: Array<{ key: string; value: string; id: string; state?: CellState }>, t: Theme): Figure {
  if (entries.length === 0) return { w: 90, h: 34, node: <g><rect width={90} height={34} rx={4} fill="none" stroke={t.edge} strokeDasharray="5 5" /><Label x={45} y={17} text="empty" size={15} fill={t.soft} /></g> }
  const h = 32
  const kw = Math.min(180, Math.max(44, ...entries.map((entry) => textWidth(entry.key, 17) + 20)))
  const vw = Math.min(260, Math.max(56, ...entries.map((entry) => textWidth(entry.value, 17) + 20)))
  return {
    w: kw + vw, h: entries.length * h,
    node: <g>{entries.map((entry, i) => {
      const c = colours(entry.state, t)
      return <g key={i} data-cell={entry.id}>
        <rect y={i * h} width={kw} height={h} fill={t.card} stroke={t.edge} strokeWidth={1.25} />
        <rect x={kw} y={i * h} width={vw} height={h} fill={c.fill} stroke={c.stroke} strokeWidth={c.width} />
        <Label x={kw / 2} y={i * h + h / 2} text={clip(entry.key, 17, kw - 8)} size={17} fill={t.ink} />
        <Label x={kw + vw / 2} y={i * h + h / 2} text={clip(entry.value, 17, vw - 8)} size={17} fill={t.ink} />
      </g>
    })}</g>,
  }
}

/** Puts figures next to each other and starts a new row when a row is full. */
export function flow(figures: Array<Figure & { title?: string }>, t: Theme, width: number, gap = 26): Figure {
  let x = 0, y = 0, rowHeight = 0, widest = 0
  const placed = figures.map((figure) => {
    const w = Math.max(figure.w, figure.title ? textWidth(figure.title, 17, false, 650) : 0)
    const h = figure.h + (figure.title ? 26 : 0)
    if (x > 0 && x + w > width) { x = 0; y += rowHeight + gap; rowHeight = 0 }
    const spot = { figure, x, y }
    x += w + gap
    widest = Math.max(widest, x - gap)
    rowHeight = Math.max(rowHeight, h)
    return spot
  })
  return {
    w: widest, h: y + rowHeight,
    node: <g>{placed.map(({ figure, x: px, y: py }, i) => <g key={i} transform={`translate(${px} ${py})`}>
      {figure.title && <Label x={0} y={10} text={figure.title} size={17} weight={650} fill={t.ink} anchor="start" />}
      <g transform={`translate(0 ${figure.title ? 26 : 0})`}>{figure.node}</g>
    </g>)}</g>,
  }
}
