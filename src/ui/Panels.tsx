import { useDeferredValue, useEffect, useState, type KeyboardEvent } from 'react'
import { renderSVG } from 'uqr'
import { ElView } from '../draw/elements.tsx'
import { THEMES } from '../draw/theme.ts'
import { listBoards, type BoardInfo } from '../io/db.ts'
import { PageSvg, pngBlob, svgText } from '../io/export.tsx'
import { copyBoard, discard, save, switchTo } from '../io/session.ts'
import { download, fileName, toFile, toLink } from '../io/share.ts'
import { newDoc, pageEls, sortedPages } from '../model/doc.ts'
import { boundsOfAll } from '../model/geometry.ts'
import { PATTERNS, SURFACES, type Doc, type Page } from '../model/types.ts'
import { bringEveryone, leave, serverInfo, setLock, startRoom, useLive } from '../sync/live.ts'
import { addPage, copyPage, deletePage, movePage } from './actions.ts'
import { chooseFile, openFiles } from './files.ts'
import { Icon } from './Icon.tsx'
import { Choice, Drawer, IconButton, Modal } from './parts.tsx'
import { board, currentPage, say, setPrefs, showPage, ui, useDoc, useUi, type Prefs } from './state.ts'
import { sampleBoard } from './templates.ts'

const close = () => ui.set({ panel: null })

// Pages

function Thumbnail({ doc, page }: { doc: Doc; page: Page }) {
  const late = useDeferredValue(doc)
  const els = pageEls(late, page.id)
  const box = boundsOfAll(els, late.els) ?? { x: 0, y: 0, w: 800, h: 500 }
  const t = THEMES[page.surface]
  return <svg className="thumbnail" viewBox={`${box.x - 20} ${box.y - 20} ${Math.max(box.w + 40, 400)} ${Math.max(box.h + 40, 250)}`} style={{ background: t.surface }} aria-hidden="true">
    {els.slice(0, 400).map((el) => <ElView key={el.id} el={el.type === 'plot' || el.type === 'code' ? { ...el, id: `${el.id}-small` } : el} els={late.els} t={t} play={null} editing={false} />)}
  </svg>
}
export function PagesPanel() {
  const doc = useDoc()
  const open = useUi((state) => state.page)
  const pages = sortedPages(doc)
  const page = currentPage()
  return <Drawer title="Pages" onClose={close}>
    <h3>Background of this page</h3>
    <Choice label="Colour of the page" value={page.surface} onPick={(surface) => board.setPage({ ...page, surface })} options={SURFACES.map((surface) => ({ value: surface, label: { white: 'White', cream: 'Cream', black: 'Black', green: 'Green' }[surface] }))} />
    <Choice label="Pattern of the page" value={page.pattern} onPick={(pattern) => board.setPage({ ...page, pattern })} options={PATTERNS.map((pattern) => ({ value: pattern, label: { blank: 'Plain', dots: 'Dots', grid: 'Squares', lines: 'Lines', staves: 'Music' }[pattern] }))} />
    <ol className="page-list">{pages.map((each, i) => <li key={each.id} aria-current={each.id === open ? 'page' : undefined}>
      <button type="button" className="page-open" aria-label={`Open page ${i + 1}`} onClick={() => showPage(each.id)}><Thumbnail doc={doc} page={each} /></button>
      <div className="page-row">
        <span>{i + 1}</span>
        <input aria-label={`Name of page ${i + 1}`} placeholder="Name" value={each.name} maxLength={120} onChange={(e) => board.setPage({ ...each, name: e.target.value }, `type:name:${each.id}`)} />
        <IconButton icon="up" label={`Move page ${i + 1} up`} disabled={i === 0} onClick={() => movePage(each.id, -1)} />
        <IconButton icon="down" label={`Move page ${i + 1} down`} disabled={i === pages.length - 1} onClick={() => movePage(each.id, 1)} />
        <IconButton icon="copy" label={`Copy page ${i + 1}`} onClick={() => copyPage(each.id)} />
        <IconButton icon="delete" label={`Delete page ${i + 1}`} disabled={pages.length === 1} onClick={() => deletePage(each.id)} />
      </div>
    </li>)}</ol>
    <button type="button" className="button" onClick={() => addPage()}><Icon name="plus" size={18} />Add a page</button>
  </Drawer>
}

// Boards

export const openSample = () => { void switchTo(sampleBoard()).then(save) }
export function BoardsPanel() {
  const doc = useDoc()
  const [boards, setBoards] = useState<BoardInfo[] | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const refresh = () => listBoards().then(setBoards, () => setFailed(true))
  useEffect(() => { void save().then(refresh) }, [doc.id, doc.title])
  return <Drawer title="Boards" onClose={close}>
    <div className="row">
      <button type="button" className="button primary" onClick={() => { void switchTo(newDoc()) }}><Icon name="plus" size={18} />New board</button>
      <button type="button" className="button" onClick={() => { void chooseFile('.board,.json,application/json').then((files) => openFiles(files)) }}>Open a file</button>
      <button type="button" className="button" onClick={openSample}>Sample lesson</button>
    </div>
    {failed && <p className="problem">This browser does not let the app keep boards. Save them as files from Share.</p>}
    <ul className="board-list">{boards?.map((each) => <li key={each.id} aria-current={each.id === doc.id ? 'true' : undefined}>
      {asking === each.id ? <div className="ask"><p>Delete “{each.title}” for good? This cannot be undone.</p><div className="row"><button type="button" className="button danger" onClick={() => { setAsking(null); void discard(each.id).then(refresh, () => say('The board could not be deleted.', true)) }}>Delete</button><button type="button" className="button" onClick={() => setAsking(null)}>Keep it</button></div></div> : <>
        <button type="button" className="board-open" onClick={() => { if (each.id === doc.id) close(); else void switchTo(each.id) }}><strong>{each.title}</strong><small>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(each.updated)}</small></button>
        <IconButton icon="copy" label={`Copy ${each.title}`} onClick={() => { void copyBoard(each.id).then(refresh, () => say('The board could not be copied.', true)) }} />
        <IconButton icon="delete" label={`Delete ${each.title}`} onClick={() => setAsking(each.id)} />
      </>}
    </li>)}</ul>
    {boards?.length === 0 && <p className="hint">Boards appear here as soon as there is something on them. They are kept in this browser only.</p>}
  </Drawer>
}

// Share

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); say('Link copied.') } catch { say('Copying is not allowed here. Select the link and copy it by hand.', true) }
}
function LinkBox({ link }: { link: string }) {
  return <div className="link-box"><input readOnly aria-label="Link" value={link} onFocus={(e) => e.target.select()} /><button type="button" className="button" onClick={() => { void copyText(link) }}>Copy link</button></div>
}
export function SharePanel() {
  const doc = useDoc()
  const live = useLive()
  const name = useUi((state) => state.prefs.name)
  const [server, setServer] = useState<{ addresses: string[] } | null | 'checking'>('checking')
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void serverInfo().then(setServer) }, [])
  useEffect(() => setLink(null), [doc])
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const address = server && server !== 'checking' && server.addresses[0]
  const origin = local && address ? `${location.protocol}//${address}${location.port ? `:${location.port}` : ''}` : location.origin
  const roomLink = `${origin}${location.pathname}#room=${live.room}`
  const picture = (kind: 'png' | 'svg') => async () => {
    setBusy(true)
    try { download(kind === 'png' ? await pngBlob(board.doc, currentPage()) : new Blob([await svgText(board.doc, currentPage())], { type: 'image/svg+xml' }), fileName(board.doc.title, kind)) } catch (error) { console.error(error); say('The picture could not be made.', true) } finally { setBusy(false) }
  }
  return <Drawer title="Share" onClose={close}>
    <h3>Work together live</h3>
    {live.status === 'on' || live.status === 'lost' ? <>
      <div className="qr" role="img" aria-label="QR code with the link to this room" dangerouslySetInnerHTML={{ __html: renderSVG(roomLink, { border: 2 }) }} />
      <LinkBox link={roomLink} />
      {local && !address && <p className="hint">This link works only on this computer, because it is not connected to a network.</p>}
      <p>{live.status === 'lost' ? 'The connection was lost. Trying again. You can keep working.' : live.people.length === 1 ? 'Nobody else is here yet.' : `${live.people.length} people are here.`}</p>
      <ul className="people">{live.people.map((person) => <li key={person.id}><span className="dot" style={{ background: person.color }} />{person.name}{person.id === live.you ? ' (you)' : ''}</li>)}</ul>
      <div className="row">
        {live.host && <button type="button" className="button" onClick={bringEveryone}>Bring everyone here</button>}
        {live.host && <button type="button" className="button" aria-pressed={live.locked} onClick={() => setLock(!live.locked)}>{live.locked ? 'Let others edit' : 'Only I can edit'}</button>}
        <button type="button" className="button" onClick={leave}>Leave the room</button>
      </div>
    </> : server === null ? <p className="hint">Live rooms need the Smart Board server. Download the project, run “npm start” and open the address it shows.</p> : <>
      <label className="field">Your name<input value={name} maxLength={40} placeholder="Guest" onChange={(e) => setPrefs({ name: e.target.value })} /></label>
      <button type="button" className="button primary" disabled={server === 'checking' || live.status === 'joining'} onClick={startRoom}><Icon name="people" size={18} />{live.status === 'joining' ? 'Starting…' : 'Start a live room'}</button>
      <p className="hint">Anybody with the link can see and edit this board while the room is open.</p>
    </>}
    <h3>Send a copy</h3>
    {link ? <LinkBox link={link} /> : <button type="button" className="button" onClick={() => { void toLink(board.doc, location.href).then((made) => { if (made) setLink(made); else say('This board is too big for a link, usually because of its pictures. Save it as a file instead.', true) }) }}>Make a link with this board inside</button>}
    <button type="button" className="button" onClick={() => download(toFile(board.doc), fileName(board.doc.title, 'board'))}>Save as a board file</button>
    <h3>Save this page as</h3>
    <div className="row">
      <button type="button" className="button" disabled={busy} onClick={() => { void picture('png')() }}>PNG picture</button>
      <button type="button" className="button" disabled={busy} onClick={() => { void picture('svg')() }}>SVG picture</button>
    </div>
    <h3>All pages</h3>
    <button type="button" className="button" onClick={() => print()}>Print or save as PDF</button>
  </Drawer>
}
/** Hidden on screen; the print styles show it instead of the app, one board page per sheet. */
export function PrintPages() {
  const doc = useDoc()
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    const media = matchMedia('print')
    const before = () => setPrinting(true)
    const after = () => setPrinting(false)
    const both = () => setPrinting(media.matches)
    addEventListener('beforeprint', before); addEventListener('afterprint', after); media.addEventListener('change', both)
    return () => { removeEventListener('beforeprint', before); removeEventListener('afterprint', after); media.removeEventListener('change', both) }
  }, [])
  return printing ? <div className="print">{sortedPages(doc).map((page) => <section key={page.id}><PageSvg doc={doc} page={page} /></section>)}</div> : null
}

// Help, names, questions

const KEYS: Array<[string, string]> = [
  ['V', 'Select'], ['H or hold Space', 'Move the board'], ['P', 'Pen'], ['I', 'Highlighter'], ['E', 'Eraser'], ['S', 'Shapes'], ['L', 'Lines and arrows'], ['T', 'Text'], ['N', 'Sticky note'], ['K', 'Laser pointer'],
  ['1 to 4', 'Black, blue, red, green pen'], ['Ctrl + wheel', 'Zoom'], ['0', 'Show everything'], ['Ctrl + Z, Ctrl + Y', 'Undo, redo'], ['Ctrl + D', 'Duplicate'], ['Ctrl + G', 'Group'], ['Ctrl + A', 'Select all'], ['Arrows', 'Nudge, or turn pages while presenting'], ['Page Up, Page Down', 'Turn pages'], ['Shift while drawing', 'Straight lines, equal sides'], ['Alt while dragging', 'Drag a copy'], ['Ctrl while dragging', 'No snapping'], ['F5', 'Present'], ['Escape', 'Stop'],
]
export function HelpPanel() {
  const theme = useUi((state) => state.prefs.theme)
  return <Drawer title="Help and settings" onClose={close}>
    <h3>Look</h3>
    <Choice<Prefs['theme']> label="Look" value={theme} onPick={(value) => setPrefs({ theme: value })} options={[{ value: 'system', label: 'Like the system' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
    <h3>Good to know</h3>
    <ul className="tips"><li>Press a tool a second time to see its colours and sizes.</li><li>Two fingers move and zoom the board. While you use a pen, your hand does not draw.</li><li>Double-tap a shape, line or empty spot to write there.</li><li>Paste or drop pictures and PDFs anywhere.</li></ul>
    <h3>Keys</h3>
    <dl className="keys">{KEYS.map(([key, what]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>)}</dl>
  </Drawer>
}

export function PickerDialog() {
  const names = useUi((state) => state.prefs.names)
  const [shown, setShown] = useState<string | null>(null)
  const [rolling, setRolling] = useState(false)
  const [used, setUsed] = useState<string[]>([])
  const list = names.split(/[\n,;]/).map((name) => name.trim()).filter(Boolean)
  // Everybody gets a turn before a name comes up again.
  const left = list.filter((name) => !used.includes(name))
  const pick = () => {
    const pool = left.length ? left : list
    const chosen = pool[Math.floor(Math.random() * pool.length)]
    if (!left.length) setUsed([])
    const finish = () => { setShown(chosen); setRolling(false); setUsed((now) => (left.length ? [...now, chosen] : [chosen])) }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || list.length < 2) { finish(); return }
    setRolling(true)
    let turns = 0
    const spin = () => { turns += 1; if (turns > 14) finish(); else { setShown(list[Math.floor(Math.random() * list.length)]); setTimeout(spin, 40 + turns * 9) } }
    spin()
  }
  return <Modal title="Pick a name" onClose={close}>
    <p className={`picked${rolling ? ' rolling' : ''}`} aria-live={rolling ? 'off' : 'assertive'}>{shown ?? (list.length ? 'Ready' : 'Add names first')}</p>
    <button type="button" className="button primary big" disabled={!list.length || rolling} onClick={pick}>Pick</button>
    <label className="field">Names, one per line<textarea rows={6} value={names} maxLength={8000} onChange={(e) => { setPrefs({ names: e.target.value }); setUsed([]); setShown(null) }} /></label>
    {list.length > 0 && <p className="hint">{left.length ? `${left.length} of ${list.length} still to come.` : 'Everybody has had a turn.'} The list stays in this browser.</p>}
  </Modal>
}

const plain = (text: string) => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
export function matches(given: string, answer: string): boolean {
  return answer.split('|').some((right) => {
    const a = plain(given), b = plain(right)
    if (!a || !b) return false
    return a === b || (Number.isFinite(Number(a.replace(',', '.'))) && Number(a.replace(',', '.')) === Number(b.replace(',', '.')))
  })
}
export function QuizDialog({ id }: { id: string }) {
  const el = useDoc().els[id]
  const [given, setGiven] = useState('')
  const [result, setResult] = useState<'right' | 'wrong' | null>(null)
  const [hint, setHint] = useState(false)
  const [answer, setAnswer] = useState(false)
  if (el?.type !== 'quiz') return null
  const check = () => { if (given.trim()) setResult(matches(given, el.answer) ? 'right' : 'wrong') }
  return <Modal title="Question" wide onClose={() => ui.set({ popover: null })}>
    <p className="question">{el.prompt || 'This question is still empty. Select it and choose Edit to write one.'}</p>
    {el.answer && <div className="row answer"><input aria-label="Your answer" value={given} onChange={(e) => { setGiven(e.target.value); setResult(null) }} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') check() }} /><button type="button" className="button primary" onClick={check}>Check</button></div>}
    <p className={`result ${result ?? ''}`} role="status">{result === 'right' ? 'That is right.' : result === 'wrong' ? 'Not yet. Try again.' : ''}</p>
    {hint && <p className="reveal"><strong>Hint</strong> {el.hint}</p>}
    {answer && <p className="reveal"><strong>Answer</strong> {el.answer.split('|').map((each) => each.trim()).join(' or ')}</p>}
    <div className="row">{el.hint && !hint && <button type="button" className="button" onClick={() => setHint(true)}>Show the hint</button>}{el.answer && !answer && <button type="button" className="button" onClick={() => setAnswer(true)}>Show the answer</button>}</div>
  </Modal>
}
