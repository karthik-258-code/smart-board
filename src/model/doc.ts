import { newId } from './ids.ts'
import type { Doc, El, Page } from './types.ts'

export function newPage(order: number, like?: Page): Page {
  return { id: newId(), name: '', order, surface: like?.surface ?? 'white', pattern: like?.pattern ?? 'dots' }
}

export function newDoc(title = 'Untitled board'): Doc {
  const page = newPage(1)
  return { id: newId(), title, pages: { [page.id]: page }, els: {} }
}

export function sortedPages(doc: Doc): Page[] {
  return Object.values(doc.pages).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
}

export function pageEls(doc: Doc, page: string): El[] {
  return Object.values(doc.els).filter((el) => el.page === page).sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1))
}

export function topZ(doc: Doc, page: string): number {
  let top = 0
  for (const el of Object.values(doc.els)) if (el.page === page && el.z > top) top = el.z
  return Math.floor(top) + 1
}

export function baseEl(page: string, z: number) {
  return { id: newId(), page, z, rot: 0, opacity: 1, locked: false, group: null }
}

/** Copies objects with fresh ids, keeping groups and joined lines intact inside the copy. */
export function cloneEls(els: El[], page: string, firstZ: number, dx: number, dy: number): El[] {
  const ids = new Map(els.map((el) => [el.id, newId()]))
  const groups = new Map<string, string>()
  return els.map((el, index) => {
    if (el.group && !groups.has(el.group)) groups.set(el.group, newId())
    const copy = { ...el, id: ids.get(el.id)!, page, z: firstZ + index, x: el.x + dx, y: el.y + dy, group: el.group ? groups.get(el.group)! : null } as El
    if (copy.type === 'line') {
      copy.from = copy.from ? ids.get(copy.from) ?? null : null
      copy.to = copy.to ? ids.get(copy.to) ?? null : null
    }
    return copy
  })
}
