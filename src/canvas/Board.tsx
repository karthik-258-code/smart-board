import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { ElView, MemoEl, strokePath } from '../draw/elements.tsx'
import { PatternDef } from '../draw/pattern.tsx'
import { paint, THEMES } from '../draw/theme.ts'
import { player } from '../lang/player.ts'
import { pageEls } from '../model/doc.ts'
import { boundsOf, corners, overlaps, toScreen } from '../model/geometry.ts'
import type { El, Point } from '../model/types.ts'
import { useLive } from '../sync/live.ts'
import { board, ui, useDoc, useDraft, useUi } from '../ui/state.ts'
import { frameOf, handlesOf } from './frame.ts'
import { attach, cursorAt } from './input.ts'
import { TextEditor } from './TextEditor.tsx'

/** Every program on the page needs to redraw when its step changes. */
let version = 0
player.subscribe(() => { version += 1 })
export const usePlayer = () => useSyncExternalStore(player.subscribe, () => version)

export function Board() {
  const wrap = useRef<HTMLDivElement>(null)
  const doc = useDoc()
  const { page: pageId, view, size, selected, editing, tool, replay } = useUi((state) => state)
  const draft = useDraft()
  usePlayer()
  const [hover, setHover] = useState<string | null>(null)
  const page = doc.pages[pageId] ?? Object.values(doc.pages)[0]
  const t = THEMES[page.surface]

  useEffect(() => attach(wrap.current!), [])
  useLayoutEffect(() => {
    const element = wrap.current!
    const measure = () => {
      const old = ui.get()
      const w = element.offsetWidth, h = element.offsetHeight
      if (!w || !h || (w === old.size.w && h === old.size.h)) return
      // Keep the middle of the board in the middle when the window changes.
      const { zoom } = old.view
      ui.set({ size: { w, h }, view: { zoom, x: old.view.x + (old.size.w - w) / 2 / zoom, y: old.view.y + (old.size.h - h) / 2 / zoom } })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const all = useMemo(() => pageEls(doc, page.id), [doc, page.id])
  let shown: El[] = all
  if (replay !== null) shown = replayed(all, replay)
  else if (all.length > 300) {
    const pad = 100 / view.zoom
    const seen = { x: view.x - pad, y: view.y - pad, w: size.w / view.zoom + pad * 2, h: size.h / view.zoom + pad * 2 }
    shown = all.filter((el) => overlaps(boundsOf(el, doc.els), seen))
  }

  const cursor = draft.cursor ?? (tool === 'hand' ? 'grab' : tool === 'eraser' || tool === 'laser' ? 'none' : tool === 'text' ? 'text' : tool === 'select' ? hover ?? 'default' : 'crosshair')
  const transform = `scale(${view.zoom}) translate(${-view.x} ${-view.y})`
  // Dots and lines too close together turn into grey noise.
  const step = view.zoom < 0.2 ? 8 : view.zoom < 0.45 ? 4 : 1
  return <div ref={wrap} className="board" style={{ background: t.surface, cursor } as CSSProperties} tabIndex={-1} data-testid="board"
    onPointerMove={(e) => { if (tool === 'select' && e.pointerType === 'mouse' && !e.buttons) setHover(cursorAt(e)) }}>
    <svg className="ink" width={size.w} height={size.h} role="img" aria-label={`Board page with ${all.length} ${all.length === 1 ? 'object' : 'objects'}`}>
      <defs><PatternDef id="paper" pattern={page.pattern} t={t} transform={`${transform} scale(${step})`} /></defs>
      {page.pattern !== 'blank' && <rect width={size.w} height={size.h} fill="url(#paper)" />}
      <g transform={transform}>
        {shown.map((el) => <MemoEl key={el.id} el={el} els={doc.els} t={t} play={el.type === 'code' ? player.get(el) : null} editing={editing === el.id} />)}
        {draft.el && editing !== draft.el.id && <ElView el={draft.el} els={doc.els} t={t} play={null} editing={false} />}
        {draft.stroke && <path d={strokePath(draft.stroke.pts, draft.stroke.size, draft.stroke.pen, false)} fill={paint(draft.stroke.color, t)} opacity={draft.stroke.pen === 'highlighter' ? 0.38 : 1} />}
      </g>
    </svg>
    <Overlay />
    {selected.length <= 1 && editing && (doc.els[editing] ?? draft.el) && <TextEditor key={editing} el={doc.els[editing] ?? draft.el!} />}
  </div>
}

function replayed(all: El[], at: number): El[] {
  const whole = Math.floor(at)
  const next = all[whole]
  const list = all.slice(0, whole)
  if (next?.type === 'stroke') {
    const n = Math.max(1, Math.ceil((next.pts.length / 3) * (at - whole))) * 3
    list.push({ ...next, pts: next.pts.slice(0, n) })
  } else if (next) list.push({ ...next, opacity: Math.max(0.05, next.opacity * (at - whole)) })
  return list
}

const path = (points: Point[]) => `M${points.map((p) => `${p.x} ${p.y}`).join('L')}`
function Trail({ points, colour }: { points: Point[]; colour: string }) {
  const last = points.at(-1)
  if (!last) return null
  return <g>
    {points.slice(1).map((p, i) => <path key={i} d={path([points[i], p])} stroke={colour} strokeWidth={2 + (6 * (i + 1)) / points.length} strokeLinecap="round" opacity={0.25 + (0.75 * (i + 1)) / points.length} />)}
    <circle cx={last.x} cy={last.y} r={7} fill={colour} /><circle cx={last.x} cy={last.y} r={3} fill="#ffffff" />
  </g>
}

function Overlay() {
  const doc = useDoc()
  const { page, view, size, selected, editing, tool, replay } = useUi((state) => state)
  const draft = useDraft()
  const { cursors, people, you } = useLive()
  const at = (p: Point) => toScreen(view, p)
  const els = selected.flatMap((id) => (doc.els[id]?.page === page ? doc.els[id] : []))
  const frame = editing || replay !== null ? null : frameOf(els, doc.els)
  const target = draft.target ? board.doc.els[draft.target] : null
  const only = els.length === 1 ? els[0] : null
  return <svg className="overlay" width={size.w} height={size.h} aria-hidden="true">
    {target && <path d={`${path(corners({ ...target, x: target.x - 5, y: target.y - 5, w: target.w + 10, h: target.h + 10 }).map(at))}Z`} fill="none" className="join" />}
    {els.length > 1 && els.map((el) => el.type !== 'line' && <path key={el.id} d={`${path(corners(el).map(at))}Z`} fill="none" className="pick" />)}
    {frame && only?.type !== 'line' && <path d={`${path(corners(frame).map(at))}Z`} fill="none" className={only?.locked ? 'frame locked' : 'frame'} />}
    {frame && !draft.cursor && handlesOf(els, doc.els, view).map((handle) => handle.name === 'rotate'
      ? <g key="rotate" transform={`translate(${handle.at.x} ${handle.at.y})`}><circle r={11} className="handle" /><path d="M5 -1A5.2 5.2 0 1 0 3.6 4M5.6 -5V-0.6H1.2" fill="none" className="turn" /></g>
      : <circle key={handle.name} cx={handle.at.x} cy={handle.at.y} r={handle.name === 'bend' ? 5 : 6.5} className="handle" />)}
    {draft.guides.map((guide, i) => <path key={i} d={path([at(guide.a), at(guide.b)])} className="guide" />)}
    {draft.box && <rect {...(({ x, y }) => ({ x, y }))(at(draft.box))} width={draft.box.w * view.zoom} height={draft.box.h * view.zoom} className="marquee" />}
    {tool === 'eraser' && draft.eraser && <circle cx={at(draft.eraser.at).x} cy={at(draft.eraser.at).y} r={14} className="rubber" />}
    {tool === 'laser' && <Trail points={draft.trail.map(at)} colour="#e5231b" />}
    {people.filter((person) => person.id !== you).map((person) => {
      const cursor = cursors.get(person.id)
      if (!cursor || cursor.page !== page) return null
      const p = at(cursor.at)
      return <g key={person.id}>
        <Trail points={cursor.trail.filter((q) => cursor.time - q.time < 900).map(at)} colour={person.color} />
        <g transform={`translate(${p.x} ${p.y})`}><path d="M0 0l5 15 3-6 6-2z" fill={person.color} stroke="#ffffff" strokeWidth={1.2} /><text x={14} y={24} className="who" fill={person.color}>{person.name}</text></g>
      </g>
    })}
  </svg>
}
