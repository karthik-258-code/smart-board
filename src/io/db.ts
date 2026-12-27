import type { Doc } from '../model/types.ts'
import { cleanDoc } from '../model/validate.ts'

/** Boards live in this browser's IndexedDB. The list is kept apart so it opens without loading every image. */
export type BoardInfo = { id: string; title: string; updated: number }

let opening: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('smart-board', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('list', { keyPath: 'id' })
      request.result.createObjectStore('docs', { keyPath: 'id' })
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = null }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  }).catch((error) => { opening = null; throw error })
  return opening
}
async function run<T>(mode: IDBTransactionMode, work: (list: IDBObjectStore, docs: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['list', 'docs'], mode)
    const request = work(tx.objectStore('list'), tx.objectStore('docs'))
    // Wait for the whole transaction: a write can still fail after its request succeeded, for example on a full disk.
    tx.oncomplete = () => resolve(request ? request.result : (undefined as T))
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function listBoards(): Promise<BoardInfo[]> {
  const list = await run<BoardInfo[]>('readonly', (store) => store.getAll())
  return list.sort((a, b) => b.updated - a.updated)
}
export async function loadBoard(id: string): Promise<Doc | null> {
  return cleanDoc(await run<Doc | undefined>('readonly', (_, docs) => docs.get(id)))?.doc ?? null
}
export function saveBoard(doc: Doc): Promise<void> {
  return run<void>('readwrite', (list, docs) => {
    list.put({ id: doc.id, title: doc.title, updated: Date.now() } satisfies BoardInfo)
    docs.put(doc)
  })
}
export function deleteBoard(id: string): Promise<void> {
  return run<void>('readwrite', (list, docs) => { list.delete(id); docs.delete(id) })
}
