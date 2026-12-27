import { applyChanges } from '../model/store.ts'
import type { Change, Doc } from '../model/types.ts'
import { cleanDoc, cleanEl, cleanPage, MAX_ELS, MAX_PAGES } from '../model/validate.ts'

/**
 * The rules a live room follows, without any network code, so the server and the tests share them.
 * The room decides one order for all changes and sends each of them to everybody, the sender included.
 */
export type Edit = { kind: 'page' | 'el'; id: string; after: unknown }
export type Person = { id: number; name: string; color: string }
export type FromServer =
  | { t: 'hello'; you: number; host: boolean; doc: Doc | null; locked: boolean; people: Person[] }
  | { t: 'edit'; from: number; n: number; edits: Edit[]; fixes: Edit[] }
  | { t: 'title'; title: string }
  | { t: 'people'; people: Person[] }
  | { t: 'at'; from: number; page: string; x: number; y: number; laser: boolean }
  | { t: 'step'; id: string; step: number }
  | { t: 'look'; page: string; box: { x: number; y: number; w: number; h: number } }
  | { t: 'lock'; on: boolean }
  | { t: 'refused'; message: string }
export type FromClient =
  | { t: 'join'; name: string; color: string; key: string }
  | { t: 'seed'; doc: Doc }
  | { t: 'edit'; n: number; edits: Edit[] }
  | { t: 'title'; title: string }
  | { t: 'at'; page: string; x: number; y: number; laser: boolean }
  | { t: 'step'; id: string; step: number }
  | { t: 'look'; page: string; box: { x: number; y: number; w: number; h: number } }
  | { t: 'lock'; on: boolean }

const MAX_ROOM_BYTES = 60_000_000

export class RoomDoc {
  doc: Doc | null = null
  private sizes = new Map<string, number>()
  private total = 0

  seed(value: unknown): boolean {
    const loaded = cleanDoc(value)
    if (!loaded) return false
    this.sizes.clear()
    this.total = 0
    for (const el of Object.values(loaded.doc.els)) this.measure(el.id, JSON.stringify(el).length)
    if (this.total > MAX_ROOM_BYTES) return false
    this.doc = loaded.doc
    return true
  }
  private measure(id: string, size: number) {
    this.total += size - (this.sizes.get(id) ?? 0)
    if (size) this.sizes.set(id, size)
    else this.sizes.delete(id)
  }

  /** Applies what is acceptable. "fixes" tell the sender what an object really is when their edit was not taken. */
  apply(raw: unknown, allowed: boolean): { edits: Edit[]; fixes: Edit[] } {
    const edits: Edit[] = []
    const fixes: Edit[] = []
    if (!this.doc || !Array.isArray(raw)) return { edits, fixes }
    for (const item of raw.slice(0, 20_000)) {
      if (typeof item !== 'object' || item === null || typeof item.id !== 'string' || (item.kind !== 'page' && item.kind !== 'el')) continue
      const doc: Doc = this.doc
      const { kind, id } = item as Edit
      const table: Record<string, unknown> = kind === 'page' ? doc.pages : doc.els
      const now = Object.hasOwn(table, id) ? table[id] : null
      const after = item.after === null ? null : kind === 'page' ? cleanPage(item.after) : cleanEl(item.after)
      let ok = allowed && (item.after === null || after?.id === id)
      if (ok && kind === 'page') ok = after ? !!now || Object.keys(doc.pages).length < MAX_PAGES : Object.keys(doc.pages).length > 1
      if (ok && kind === 'el' && after) {
        const size = JSON.stringify(after).length
        ok = 'page' in after && !!doc.pages[after.page] && (!!now || Object.keys(doc.els).length < MAX_ELS) && this.total + size - (this.sizes.get(id) ?? 0) <= MAX_ROOM_BYTES
        if (ok) this.measure(id, size)
      }
      if (!ok) { fixes.push({ kind, id, after: now }); continue }
      if (!after && !now) { edits.push({ kind, id, after: null }); continue }
      if (kind === 'el' && !after) this.measure(id, 0)
      this.doc = applyChanges(doc, [{ kind, id, before: now, after } as Change])
      edits.push({ kind, id, after })
      if (after && altered(item.after as object, after)) fixes.push({ kind, id, after })
      if (kind === 'page' && !after) for (const el of Object.values(this.doc.els)) if (el.page === id) {
        this.measure(el.id, 0)
        this.doc = applyChanges(this.doc, [{ kind: 'el', id: el.id, before: el, after: null }])
        edits.push({ kind: 'el', id: el.id, after: null })
      }
    }
    return { edits, fixes }
  }
}

/** True when cleaning changed something, for example cut a text that was too long. */
function altered(sent: object, kept: object): boolean {
  const before = sent as Record<string, unknown>
  return Object.entries(kept).some(([key, value]) => value !== before[key] && JSON.stringify(value) !== JSON.stringify(before[key]))
}

/**
 * The client's half of the ordering rule. While an own edit of an object is on its way, edits by others
 * to that object are older than ours in the room's order, so they are skipped. Everybody ends up equal.
 */
export class Outbox {
  private waiting = new Map<string, Edit>()
  private sent = new Map<string, { n: number; edit: Edit }>()
  private n = 0

  add(changes: Change[]) {
    for (const { kind, id, after } of changes) this.waiting.set(kind + id, { kind, id, after })
  }
  /** Everything not sent yet, several edits of one object joined into the last one. */
  take(): { n: number; edits: Edit[] } | null {
    if (this.waiting.size === 0) return null
    this.n += 1
    const edits = [...this.waiting.values()]
    for (const [key, edit] of this.waiting) this.sent.set(key, { n: this.n, edit })
    this.waiting.clear()
    return { n: this.n, edits }
  }
  /** After a lost connection nobody knows what arrived, so everything unconfirmed goes out again. */
  retry() {
    for (const [key, { edit }] of this.sent) if (!this.waiting.has(key)) this.waiting.set(key, edit)
    this.sent.clear()
  }
  isWaiting = (key: string) => this.waiting.has(key) || this.sent.has(key)
  receive(message: Extract<FromServer, { t: 'edit' }>, mine: boolean, doc: Doc): Change[] {
    if (mine) for (const [key, { n }] of this.sent) if (n <= message.n) this.sent.delete(key)
    // Own edits are on the board already; the ones the room changed or refused are not.
    const edits = mine ? [...message.edits.filter((edit) => edit.after === null), ...message.fixes] : message.edits
    return edits.filter((edit) => !this.isWaiting(edit.kind + edit.id)).flatMap((edit) => toChange(edit, doc))
  }
  clear() { this.waiting.clear(); this.sent.clear() }
}

function toChange(edit: Edit, doc: Doc): Change[] {
  const { kind, id } = edit
  if (typeof id !== 'string') return []
  if (kind === 'page') {
    const after = edit.after === null ? null : cleanPage(edit.after)
    return edit.after !== null && after?.id !== id ? [] : [{ kind, id, before: doc.pages[id] ?? null, after }]
  }
  const after = edit.after === null ? null : cleanEl(edit.after)
  return edit.after !== null && after?.id !== id ? [] : [{ kind: 'el', id, before: doc.els[id] ?? null, after }]
}
/** What has to change to turn one board into another. */
export function difference(from: Doc, to: Doc): Change[] {
  const changes: Change[] = []
  for (const kind of ['page', 'el'] as const) {
    const a: Record<string, unknown> = kind === 'page' ? from.pages : from.els
    const b: Record<string, unknown> = kind === 'page' ? to.pages : to.els
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[id]) !== JSON.stringify(b[id])) changes.push({ kind, id, before: a[id] ?? null, after: b[id] ?? null } as Change)
  }
  return changes
}
