import type { Change, Doc, El, Page } from './types.ts'

const HISTORY_LIMIT = 500
const TYPING_PAUSE = 1500

type Entry = { changes: Change[]; key: string | null; time: number }

export function applyChanges(doc: Doc, changes: Change[]): Doc {
  let pages = doc.pages
  let els = doc.els
  for (const change of changes) {
    if (change.kind === 'page') {
      if (pages === doc.pages) pages = { ...pages }
      if (change.after) pages[change.id] = change.after
      else delete pages[change.id]
    } else {
      if (els === doc.els) els = { ...els }
      if (change.after) els[change.id] = change.after
      else delete els[change.id]
    }
  }
  return pages === doc.pages && els === doc.els ? doc : { ...doc, pages, els }
}

/** Joins two sets of changes: the oldest "before" and the newest "after" of each object. */
export function mergeChanges(first: Change[], second: Change[]): Change[] {
  const merged = new Map(first.map((change) => [change.kind + change.id, change]))
  for (const change of second) {
    const key = change.kind + change.id
    const earlier = merged.get(key)
    merged.set(key, earlier ? ({ ...change, before: earlier.before } as Change) : change)
  }
  return [...merged.values()]
}

const reverse = (changes: Change[]): Change[] =>
  changes.map((change) => ({ ...change, before: change.after, after: change.before }) as Change).reverse()

/**
 * Holds the open board. Undo works on the objects a person changed, not on whole-board snapshots,
 * so undoing in a shared room never reverts what somebody else did to other objects.
 */
export class BoardStore {
  doc: Doc
  private past: Entry[] = []
  private future: Entry[] = []
  private listeners = new Set<() => void>()
  private localListeners = new Set<(changes: Change[]) => void>()

  constructor(doc: Doc) {
    this.doc = doc
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getDoc = () => this.doc
  onLocalChange(listener: (changes: Change[]) => void) {
    this.localListeners.add(listener)
    return () => { this.localListeners.delete(listener) }
  }

  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }

  /** Changes with the same key become one undo step: a whole drag, or typing without a pause. */
  commit(changes: Change[], key: string | null = null) {
    changes = changes.filter((change) => change.before !== change.after)
    if (changes.length === 0) return
    const last = this.past.at(-1)
    const now = Date.now()
    const joins = last && key !== null && last.key === key && (!key.startsWith('type:') || now - last.time < TYPING_PAUSE)
    if (joins) {
      last.changes = mergeChanges(last.changes, changes).filter((change) => change.before !== change.after)
      last.time = now
      // Something made and removed within one step, such as an empty text box, leaves nothing to undo.
      if (last.changes.length === 0) this.past.pop()
    } else {
      this.past.push({ changes, key, time: now })
      if (this.past.length > HISTORY_LIMIT) this.past.shift()
    }
    this.future = []
    this.publish(changes)
  }

  setEls(els: El[], key: string | null = null) {
    this.commit(els.map((el) => ({ kind: 'el', id: el.id, before: this.doc.els[el.id] ?? null, after: el })), key)
  }
  removeEls(ids: Iterable<string>, key: string | null = null) {
    const changes: Change[] = []
    for (const id of ids) if (this.doc.els[id]) changes.push({ kind: 'el', id, before: this.doc.els[id], after: null })
    this.commit(changes, key)
  }
  setPage(page: Page, key: string | null = null) {
    this.commit([{ kind: 'page', id: page.id, before: this.doc.pages[page.id] ?? null, after: page }], key)
  }
  setTitle(title: string) {
    this.doc = { ...this.doc, title }
    this.notify()
  }

  undo() {
    const entry = this.past.pop()
    if (!entry) return
    this.future.push({ ...entry, key: null })
    this.publish(this.usable(reverse(entry.changes)))
  }
  redo() {
    const entry = this.future.pop()
    if (!entry) return
    this.past.push(entry)
    this.publish(this.usable(entry.changes))
  }

  /** Applies somebody else's work: it is not part of this person's undo history. */
  applyRemote(changes: Change[]) {
    this.doc = applyChanges(this.doc, changes)
    this.notify()
  }
  replace(doc: Doc) {
    this.doc = doc
    this.past = []
    this.future = []
    this.notify()
  }

  /** Drops changes to objects on a page that somebody else has deleted meanwhile. */
  private usable(changes: Change[]): Change[] {
    const restored = new Set(changes.filter((change) => change.kind === 'page' && change.after).map((change) => change.id))
    return changes.filter((change) => change.kind === 'page' || !change.after || restored.has(change.after.page) || this.doc.pages[change.after.page])
  }
  private publish(changes: Change[]) {
    this.doc = applyChanges(this.doc, changes)
    for (const listener of this.localListeners) listener(changes)
    this.notify()
  }
  private notify() {
    for (const listener of this.listeners) listener()
  }
}
