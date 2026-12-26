import { lazy, Suspense, useEffect, useState } from 'react'
import { Board } from './canvas/Board.tsx'
import { dropPoint } from './canvas/input.ts'
import { pageEls } from './model/doc.ts'
import { useLive } from './sync/live.ts'
import { attachClipboard } from './ui/clipboard.ts'
import { openFiles } from './ui/files.ts'
import { Icon } from './ui/Icon.tsx'
import { onKey } from './ui/keys.ts'
import { BoardsPanel, HelpPanel, openSample, PagesPanel, PickerDialog, PrintPages, QuizDialog, SharePanel } from './ui/Panels.tsx'
import { SelectionBar } from './ui/SelectionBar.tsx'
import { showAll, viewShowsNothing } from './ui/actions.ts'
import { stopReplay } from './ui/replay.ts'
import { ui, useDoc, useDraft, useUi } from './ui/state.ts'
import { PageTurner, present, TopBar } from './ui/TopBar.tsx'
import { Tray } from './ui/Tray.tsx'
import { Curtain, Protractor, Ruler, Spotlight, Timer } from './ui/Widgets.tsx'

const EditPanel = lazy(() => import('./ui/EditPanel.tsx').then((module) => ({ default: module.EditPanel })))

export function App() {
  const state = useUi((s) => s)
  const { theme } = state.prefs
  const live = useLive()
  const [dropping, setDropping] = useState(false)

  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    addEventListener('keydown', onKey)
    // Leaving full screen with Escape should also end the presentation.
    let was = false
    const screen = () => { const now = !!document.fullscreenElement; if (was && !now && ui.get().presenting) present(false); was = now }
    document.addEventListener('fullscreenchange', screen)
    const detach = attachClipboard()
    return () => { removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', screen); detach() }
  }, [])

  const { panel, popover, presenting } = state
  return <div className={`app${presenting ? ' presenting' : ''}`}
    onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true) } }}
    onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false) }}
    onDrop={(e) => { e.preventDefault(); setDropping(false); void openFiles([...e.dataTransfer.files], dropPoint(e)) }}>
    {!presenting && <TopBar />}
    <main className="stage">
      <Board />
      <Hints />
      {state.ruler && <Ruler />}
      {state.protractor && <Protractor />}
      <SelectionBar />
      {state.curtain && <Curtain />}
      {state.spotlight && <Spotlight />}
      {state.timer && <Timer />}
      {panel === 'pages' && <PagesPanel />}
      {panel === 'boards' && <BoardsPanel />}
      {panel === 'share' && <SharePanel />}
      {panel === 'help' && <HelpPanel />}
      {panel === 'edit' && <Suspense><EditPanel /></Suspense>}
      {presenting && <div className="floating-row present-row" data-ui><PageTurner /><button type="button" className="button" onClick={() => present(false)}>Stop presenting</button></div>}
      {live.locked && !live.host && <p className="notice" role="status">The host has paused editing. You can still look around.</p>}
      {dropping && <div className="drop">Drop pictures, PDFs or board files here</div>}
      {state.toast && <div key={state.toast.at} className={`toast${state.toast.bad ? ' bad' : ''}`} data-ui role={state.toast.bad ? 'alert' : 'status'}>{state.toast.text}<button type="button" aria-label="Dismiss" onClick={() => ui.set({ toast: null })}><Icon name="close" size={16} /></button></div>}
    </main>
    <Tray />
    {panel === 'picker' && <PickerDialog />}
    {popover?.startsWith('quiz:') && <QuizDialog key={popover} id={popover.slice(5)} />}
    <PrintPages />
  </div>
}

function Hints() {
  const doc = useDoc()
  const { page, replay, editing, presenting } = useUi((s) => s)
  const draft = useDraft()
  if (replay !== null) return <button type="button" data-ui className="button back-button" onClick={stopReplay}>Stop drawing again</button>
  const empty = pageEls(doc, page).length === 0
  if (empty && Object.keys(doc.pages).length === 1 && !draft.stroke && !draft.el && !editing && !presenting) return <div className="empty">
    <p>Pick up a marker and start.</p>
    <button type="button" data-ui className="button" onClick={openSample}>Open the sample lesson</button>
  </div>
  if (!empty && viewShowsNothing()) return <button type="button" data-ui className="button back-button" onClick={showAll}>Back to what is on this page</button>
  return null
}
