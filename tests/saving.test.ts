import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { deleteBoard, listBoards, loadBoard, saveBoard } from '../src/io/db.ts'
import { fileName, fromFile, fromLink, MAX_LINK, toFile, toLink } from '../src/io/share.ts'
import { baseEl, newDoc, sortedPages } from '../src/model/doc.ts'
import type { Doc, NoteEl } from '../src/model/types.ts'

function sample(text = 'Grüße 👋 "quoted" <b>'): Doc {
  const doc = newDoc('Übung 1')
  const el: NoteEl = { ...baseEl(sortedPages(doc)[0].id, 1), type: 'note', text, paper: '#ffe07a', font: 26, x: 1, y: 2, w: 3, h: 4 }
  return { ...doc, els: { [el.id]: el } }
}

describe('boards in this browser', () => {
  it('saves, lists, renames and deletes', async () => {
    const a = sample(), b = sample()
    await saveBoard(a)
    await saveBoard(b)
    expect(await loadBoard(a.id)).toEqual(a)
    await saveBoard({ ...a, title: 'New name' })
    const list = await listBoards()
    expect(list).toHaveLength(2)
    expect(list.find((each) => each.id === a.id)?.title).toBe('New name')
    await deleteBoard(a.id)
    expect(await loadBoard(a.id)).toBeNull()
    expect(await listBoards()).toHaveLength(1)
  })
})

describe('links and files', () => {
  it('carries a whole board in a link', async () => {
    const doc = sample()
    const link = await toLink(doc, 'https://example.org/board/#old')
    expect(link).toMatch(/^https:\/\/example\.org\/board\/#board=[\w-]+$/)
    const loaded = await fromLink(new URL(link!).hash)
    expect(loaded?.doc).toEqual({ ...doc, id: loaded?.doc.id })
    // An opened copy must never overwrite the original.
    expect(loaded?.doc.id).not.toBe(doc.id)
  })
  it('refuses a board that is too big for a link', async () => {
    const random = Array.from({ length: 4000 }, () => Math.random().toString(36)).join('')
    const doc = sample(random.slice(0, 5000))
    for (let i = 0; i < 12; i += 1) { const el = Object.values(sample(random.slice(i * 5000, (i + 1) * 5000)).els)[0]; doc.els[el.id] = { ...el, page: sortedPages(doc)[0].id } }
    expect(JSON.stringify(doc).length).toBeGreaterThan(MAX_LINK)
    expect(await toLink(doc, 'https://example.org/')).toBeNull()
  })
  it('survives damaged links and links that unpack to something huge', async () => {
    const link = (await toLink(sample(), 'https://example.org/'))!
    const hash = new URL(link).hash
    for (const bad of [hash.slice(0, -20), '#board=', '#board=AAAA', '#board=%%%', '#other']) expect(await fromLink(bad)).toBeNull()
    const bomb = new Uint8Array(await new Response(new Blob([new Uint8Array(50_000_000)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
    expect(await fromLink(`#board=${Buffer.from(bomb).toString('base64url')}`)).toBeNull()
  })
  it('opens its own files and nothing else', () => {
    const doc = sample()
    const loaded = fromFile(toFile(doc))
    expect(loaded?.doc.els).toEqual(doc.els)
    for (const bad of ['', '{}', '[]', 'null', '{"app":"smart-board"}', '{"app":"other","board":{}}']) expect(fromFile(bad)).toBeNull()
  })
  it('makes safe file names', () => {
    expect(fileName('../Übung: 1/2?', 'png')).toBe('Übung 12.png')
    expect(fileName('???', 'png')).toBe('board.png')
  })
})
