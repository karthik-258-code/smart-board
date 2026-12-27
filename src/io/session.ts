import { newDoc, sortedPages } from '../model/doc.ts'
import { newId } from '../model/ids.ts'
import type { Change, Doc } from '../model/types.ts'
import { joinRoom, leave, live, relay, shareEdits, shareTitle } from '../sync/live.ts'
import { showAll, tidyUi } from '../ui/actions.ts'
import { board, forgetViews, say, ui } from '../ui/state.ts'
import { deleteBoard, loadBoard, saveBoard } from './db.ts'
import { fromLink } from './share.ts'

/** Opens and saves the board, and keeps other tabs that show the same board equal. */
const LAST = 'smart-board-last'
type TabMessage = { t: 'edit'; changes: Change[] } | { t: 'title'; title: string } | { t: 'ask' } | { t: 'doc'; doc: Doc }

let channel: BroadcastChannel | null = null
let saved: Doc | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let saving = Promise.resolve()

const tell = (message: TabMessage) => channel?.postMessage(message)

export function openBoard(doc: Doc, isSaved = false) {
  channel?.close()
  channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`smart-board:${doc.id}`)
  if (channel) channel.onmessage = ({ data }: MessageEvent<TabMessage>) => {
    if (data.t === 'edit') { board.applyRemote(data.changes); shareEdits(data.changes); tidyUi() }
    else if (data.t === 'title') board.setTitle(data.title)
    else if (data.t === 'ask') tell({ t: 'doc', doc: board.doc })
    // Another tab may hold edits that are not saved yet.
    else if (data.doc.id === board.doc.id && board.doc === opened) { opened = data.doc; board.replace(data.doc); tidyUi() }
  }
  forgetViews()
  opened = doc
  saved = isSaved ? doc : null
  ui.set({ page: sortedPages(doc)[0].id, selected: [], editing: null, popover: null, replay: null })
  board.replace(doc)
  showAll()
  tell({ t: 'ask' })
  try { localStorage.setItem(LAST, doc.id) } catch { /* Only used to reopen the last board. */ }
}
let opened: Doc | null = null

export function save(): Promise<void> {
  clearTimeout(timer)
  const doc = board.doc
  if (doc === saved) return saving
  saving = saving.then(() => saveBoard(doc)).then(() => { saved = doc; if (board.doc === doc) ui.set({ saved: 'yes' }) }, (error) => {
    console.error('Could not save the board', error)
    if (ui.get().saved !== 'failed') say('This browser could not save the board. Save it as a file from Share so nothing is lost.', true)
    ui.set({ saved: 'failed' })
  })
  return saving
}
export function rename(title: string) {
  title = title.trim().slice(0, 120) || 'Untitled board'
  if (title === board.doc.title) return
  board.setTitle(title)
  tell({ t: 'title', title })
  shareTitle(title)
}
/** Leaves a live room first: another board must never flow into it. */
export async function switchTo(doc: Doc | string): Promise<void> {
  await save()
  const next = typeof doc === 'string' ? await loadBoard(doc) : doc
  if (!next) { say('This board could not be opened.', true); return }
  if (live.get().status !== 'off') leave()
  openBoard(next, typeof doc === 'string')
  ui.set({ panel: null })
}
export async function copyBoard(id: string): Promise<void> {
  await save()
  const doc = await loadBoard(id)
  if (doc) await saveBoard({ ...doc, id: newId(), title: `${doc.title} copy`.slice(0, 120) })
}
export async function discard(id: string): Promise<void> {
  if (id === board.doc.id) {
    if (live.get().status !== 'off') leave()
    clearTimeout(timer)
    await saving
    openBoard(newDoc(), false)
    saved = board.doc
  }
  await deleteBoard(id)
}

export async function start(): Promise<void> {
  relay.remote = (changes) => tell({ t: 'edit', changes })
  board.onLocalChange((changes) => tell({ t: 'edit', changes }))
  let doc = await fromAddress()
  let known = false
  if (!doc) {
    try {
      const last = localStorage.getItem(LAST)
      doc = last ? await loadBoard(last) : null
      known = !!doc
    } catch (error) { console.error('Could not open the last board', error) }
  }
  openBoard(doc ?? newDoc(), known)
  // A new empty board is stored once something is on it.
  if (!doc) saved = board.doc
  board.subscribe(() => {
    if (board.doc === saved) return
    if (ui.get().saved !== 'failed') ui.set({ saved: 'no' })
    clearTimeout(timer)
    timer = setTimeout(save, 500)
  })
  if (doc && !known) void save()
  enterRoom()
  window.addEventListener('hashchange', async () => {
    const linked = await fromAddress()
    if (linked) await switchTo(linked)
    else enterRoom()
  })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void save() })
  window.addEventListener('pagehide', () => { void save() })
}
async function fromAddress(): Promise<Doc | null> {
  if (!location.hash.startsWith('#board=')) return null
  const loaded = await fromLink(location.hash)
  // Reloading should continue with the saved copy instead of making another one.
  history.replaceState(null, '', location.pathname + location.search)
  if (!loaded) say('This link is damaged or incomplete, so the board could not be opened.', true)
  else if (loaded.dropped) say(`${loaded.dropped} objects in this link could not be read and were left out.`, true)
  return loaded?.doc ?? null
}
function enterRoom() {
  const room = /^#room=([a-z0-9]{10,40})$/.exec(location.hash)?.[1]
  if (!room || live.get().room === room) return
  if (live.get().status !== 'off') leave()
  joinRoom(room, (doc) => { void save(); openBoard(doc); void save() })
}
