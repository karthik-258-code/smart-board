import { newId } from '../model/ids.ts'
import type { Doc } from '../model/types.ts'
import { cleanDoc, type Loaded } from '../model/validate.ts'

/** Longer links get cut off by chat apps and mail programs. */
export const MAX_LINK = 30_000
const MAX_UNPACKED = 5_000_000

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: GenericTransformStream, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = (new Blob([bytes]).stream().pipeThrough(through) as ReadableStream<Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    // A tiny link can unpack to gigabytes, so stop reading as soon as it is too large.
    if (size > limit) { await reader.cancel(); throw new Error('This link holds too much data.') }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length }
  return out
}

/** Packs the whole board into the part of the address after #, which browsers never send to a server. */
export async function toLink(doc: Doc, base: string): Promise<string | null> {
  const bytes = new TextEncoder().encode(JSON.stringify(doc))
  if (bytes.length > MAX_UNPACKED) return null
  const packed = await pipe(bytes, new CompressionStream('deflate-raw'), MAX_UNPACKED)
  if (packed.length > MAX_LINK) return null
  const text = btoa(Array.from(packed, (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const link = `${base.split('#')[0]}#board=${text}`
  return link.length > MAX_LINK ? null : link
}
export async function fromLink(hash: string): Promise<Loaded | null> {
  const text = /^#board=([\w-]+)$/.exec(hash)?.[1]
  if (!text) return null
  try {
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
    return asCopy(cleanDoc(JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_UNPACKED)))))
  } catch {
    return null
  }
}

export const toFile = (doc: Doc) => JSON.stringify({ app: 'smart-board', version: 1, board: doc })
export function fromFile(text: string): Loaded | null {
  try {
    const value = JSON.parse(text)
    return value?.app === 'smart-board' ? asCopy(cleanDoc(value.board)) : null
  } catch {
    return null
  }
}
/** An opened file or link becomes a new board, so it can never overwrite one that is already here. */
const asCopy = (loaded: Loaded | null) => loaded && { ...loaded, doc: { ...loaded.doc, id: newId() } }

export const fileName = (title: string, extension: string) => `${title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'board'}.${extension}`
export function download(data: Blob | string, name: string) {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type: 'application/json' }) : data)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
