import { useEffect, useState } from 'react'
import { rename } from '../io/session.ts'
import { sortedPages } from '../model/doc.ts'
import { useLive } from '../sync/live.ts'
import { addPage, showAll, turnPage, zoomBy } from './actions.ts'
import { Icon } from './Icon.tsx'
import { IconButton } from './parts.tsx'
import { board, ui, useDoc, useUi, type Panel } from './state.ts'

export const MARKER_COLOURS = ['ink', '#1f5fd0', '#d6322d', '#12805c']
export const togglePanel = (panel: Panel) => ui.set({ panel: ui.get().panel === panel ? null : panel, popover: null })
export function present(on: boolean) {
  ui.set({ presenting: on, panel: null, popover: null, selected: [], editing: null, tool: on ? 'laser' : 'select' })
  // Full screen is a bonus: phones and embedded pages may refuse it, and presenting still works.
  if (on) document.documentElement.requestFullscreen?.().catch(() => undefined)
  else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  if (on) setTimeout(showAll, 250)
}

export function PageTurner() {
  const doc = useDoc()
  const page = useUi((state) => state.page)
  const pages = sortedPages(doc)
  const at = pages.findIndex((each) => each.id === page)
  return <div className="page-turner" role="group" aria-label="Pages">
    <IconButton icon="previous" label="Previous page" keys="Page Up" disabled={at <= 0} onClick={() => turnPage(-1)} />
    <button type="button" className="page-count" onClick={() => togglePanel('pages')} title="Show all pages" aria-label={`Page ${at + 1} of ${pages.length}. Show all pages`}>{at + 1} of {pages.length}</button>
    <IconButton icon="next" label="Next page" keys="Page Down" disabled={at >= pages.length - 1} onClick={() => turnPage(1)} />
  </div>
}

export function TopBar() {
  const doc = useDoc()
  const { saved, view, panel, recording } = useUi((state) => state)
  const live = useLive()
  const [title, setTitle] = useState(doc.title)
  useEffect(() => setTitle(doc.title), [doc.title, doc.id])
  const status = live.status === 'lost' ? 'Reconnecting' : saved === 'failed' ? 'Not saved' : saved === 'no' ? 'Saving' : 'Saved'
  return <header className="top-bar" data-ui>
    <button type="button" className="icon-button labelled" aria-pressed={panel === 'boards'} onClick={() => togglePanel('boards')}><Icon name="boards" /><span className="wide-only">Boards</span></button>
    <input className="title" aria-label="Board name" value={title} maxLength={120} onFocus={(e) => { if (board.doc.title === 'Untitled board') e.target.select() }} onChange={(e) => setTitle(e.target.value)} onBlur={() => { rename(title); setTitle(board.doc.title) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} />
    <span className={`saved ${status === 'Saved' ? '' : 'busy'}`} role="status">{status}</span>
    {recording && <span className="recording" role="status">Recording</span>}
    <div className="spacer" />
    <PageTurner />
    <IconButton className="add-page" icon="plus" label="Add a page" onClick={() => addPage()} />
    <div className="spacer" />
    <div className="zoom" role="group" aria-label="Zoom">
      <IconButton icon="minus" label="Zoom out" keys="-" onClick={() => zoomBy(1 / 1.25)} />
      <button type="button" className="page-count" title="Show everything (0)" aria-label={`Zoom ${Math.round(view.zoom * 100)} percent. Show everything`} onClick={showAll}>{Math.round(view.zoom * 100)}%</button>
      <IconButton icon="plus" label="Zoom in" keys="+" onClick={() => zoomBy(1.25)} />
    </div>
    <button type="button" className={`icon-button labelled${live.status === 'on' ? ' live' : ''}`} aria-pressed={panel === 'share'} onClick={() => togglePanel('share')}><Icon name={live.status === 'on' ? 'people' : 'share'} /><span className="wide-only">{live.status === 'on' ? `${live.people.length} here` : 'Share'}</span></button>
    <button type="button" className="icon-button labelled primary" onClick={() => present(true)}><Icon name="present" /><span className="wide-only">Present</span></button>
    <IconButton icon="help" label="Help and settings" keys="?" on={panel === 'help'} onClick={() => togglePanel('help')} />
  </header>
}
