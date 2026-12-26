import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { createBoardServer } from '../server/index.ts'
import { baseEl, newDoc, newPage, sortedPages } from '../src/model/doc.ts'
import { BoardStore } from '../src/model/store.ts'
import type { Doc, NoteEl } from '../src/model/types.ts'
import { Outbox, type FromClient, type FromServer } from '../src/sync/room.ts'

let server: ReturnType<typeof createBoardServer>
let port = 0
beforeEach(async () => {
  server = createBoardServer({ dist: 'public' })
  await new Promise<void>((done) => server.http.listen(0, '127.0.0.1', done))
  port = (server.http.address() as AddressInfo).port
})
afterEach(() => server.close())

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 300; i += 1) { if (check()) return; await wait(10) }
  throw new Error(`Timed out waiting for ${what}`)
}
const note = (doc: Doc, text: string): NoteEl => ({ ...baseEl(sortedPages(doc)[0].id, 1), type: 'note', text, paper: '#ffe07a', font: 26, x: 0, y: 0, w: 200, h: 200 })

/** A person in a room, using the same store and ordering rule as the app. */
class Guest {
  store = new BoardStore(newDoc())
  outbox = new Outbox()
  got: FromServer[] = []
  you = 0
  host = false
  joined = false
  socket: WebSocket
  key: string
  constructor(room: string, key = '', origin?: string) {
    this.key = key
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/live?room=${room}`, { origin })
    this.socket.on('error', () => undefined)
    this.socket.on('open', () => this.send({ t: 'join', name: 'G', color: '#1f5fd0', key }))
    this.store.onLocalChange((changes) => this.outbox.add(changes))
    this.socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as FromServer
      this.got.push(message)
      if (message.t === 'hello') { this.you = message.you; this.host = message.host; if (message.doc) { this.store.replace(message.doc); this.joined = true } }
      if (message.t === 'edit') this.store.applyRemote(this.outbox.receive(message, message.from === this.you, this.store.doc))
    })
  }
  send(message: FromClient) { this.socket.send(JSON.stringify(message)) }
  flush() { const batch = this.outbox.take(); if (batch) this.send({ t: 'edit', ...batch }) }
  last<T extends FromServer['t']>(t: T) { return this.got.findLast((message) => message.t === t) as Extract<FromServer, { t: T }> | undefined }
}
async function room(guests: number, doc = newDoc('Shared'), id = 'testroom0001') {
  const host = new Guest(id, 'secret-key')
  await until(() => !!host.last('hello'), 'the host')
  host.send({ t: 'seed', doc })
  await until(() => host.joined, 'the seed')
  const others = Array.from({ length: guests }, () => new Guest(id))
  await until(() => others.every((guest) => guest.joined), 'the guests')
  return [host, ...others]
}
const truth = () => server.rooms.get('testroom0001')!.doc.doc!

describe('live rooms', () => {
  it('gives a newcomer the whole board and makes the first person the host', async () => {
    const doc = newDoc('Shared')
    const el = note(doc, 'hello')
    const [host, guest] = await room(1, { ...doc, els: { [el.id]: el } })
    expect(guest.store.doc.els[el.id]).toEqual(el)
    expect([host.host, guest.host]).toEqual([true, false])
    expect(guest.last('hello')?.people).toHaveLength(2)
  })

  it('ends with the same board everywhere when everybody edits the same things at once', async () => {
    const people = await room(3)
    const shared = Array.from({ length: 6 }, (_, i) => note(people[0].store.doc, `start ${i}`))
    people[0].store.setEls(shared)
    people[0].flush()
    await until(() => people.every((person) => Object.keys(person.store.doc.els).length === 6), 'the notes')
    // A fixed sequence of numbers, so a failure can be repeated.
    let seed = 7
    const random = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n }
    for (let round = 0; round < 150; round += 1) {
      const person = people[random(4)]
      const el = Object.values(person.store.doc.els)[random(6)]
      const action = random(10)
      if (action < 6 && el) person.store.setEls([{ ...el, x: random(1000), z: round }])
      else if (action === 6 && el) person.store.removeEls([el.id])
      else if (action === 7) person.store.setEls([note(person.store.doc, `new ${round}`)])
      else if (action === 8) person.store.undo()
      else person.store.redo()
      if (random(3)) person.flush()
      if (random(4) === 0) await wait(random(6))
    }
    people.forEach((person) => person.flush())
    await wait(150)
    for (const person of people) expect(person.store.doc.els).toEqual(truth().els)
    expect(Object.keys(truth().els).length).toBeGreaterThan(0)
  })

  it('agrees when one person deletes a page while another writes on it', async () => {
    const doc = newDoc()
    const second = newPage(2)
    const [host, guest] = await room(1, { ...doc, pages: { ...doc.pages, [second.id]: second } })
    guest.store.setEls([{ ...note(guest.store.doc, 'late'), page: second.id }])
    host.store.commit([{ kind: 'page', id: second.id, before: second, after: null }])
    host.flush(); guest.flush()
    await wait(100)
    expect(host.store.doc.els).toEqual({}); expect(guest.store.doc.els).toEqual({})
    expect(guest.store.doc.pages).toEqual(truth().pages)
    // The last page can never go.
    const only = sortedPages(host.store.doc)[0]
    host.store.commit([{ kind: 'page', id: only.id, before: only, after: null }])
    host.flush()
    await until(() => !!host.store.doc.pages[only.id], 'the page to come back')
  })

  it('lets only the host pause editing, and takes back edits made meanwhile', async () => {
    const [host, guest] = await room(1)
    guest.send({ t: 'lock', on: true })
    await wait(50)
    expect(guest.last('lock')).toBeUndefined()
    host.send({ t: 'lock', on: true })
    await until(() => guest.last('lock')?.on === true, 'the lock')
    guest.store.setEls([note(guest.store.doc, 'not allowed')])
    guest.flush()
    await until(() => Object.keys(guest.store.doc.els).length === 0, 'the edit to be taken back')
    expect(truth().els).toEqual({})
    host.store.setEls([note(host.store.doc, 'allowed')])
    host.flush()
    await until(() => Object.keys(guest.store.doc.els).length === 1, 'the host edit')
  })

  it('knows the host again after a lost connection, and nobody else', async () => {
    const [host] = await room(1)
    host.socket.close()
    const back = new Guest('testroom0001', 'secret-key')
    const fake = new Guest('testroom0001', 'wrong-key')
    await until(() => back.joined && fake.joined, 'both')
    expect([back.host, fake.host]).toEqual([true, false])
  })

  it('sends unconfirmed edits again and keeps the newest', () => {
    const outbox = new Outbox()
    const doc = newDoc()
    const a = note(doc, 'one')
    outbox.add([{ kind: 'el', id: a.id, before: null, after: a }])
    outbox.take()
    outbox.add([{ kind: 'el', id: a.id, before: a, after: { ...a, text: 'two' } }])
    outbox.retry()
    expect(outbox.take()?.edits).toEqual([{ kind: 'el', id: a.id, after: { ...a, text: 'two' } }])
  })

  it('passes on cleaned objects only, and tells the sender what was kept', async () => {
    const [host, guest] = await room(1)
    const el = note(host.store.doc, 'x'.repeat(9000))
    host.store.setEls([el])
    host.flush()
    host.send({ t: 'edit', n: 99, edits: [{ kind: 'el', id: 'evil', after: { ...el, id: 'evil', type: 'image', src: 'https://example.com/spy.png', name: '' } }] })
    await until(() => (host.store.doc.els[el.id] as NoteEl).text.length === 5000, 'the shortened text')
    await wait(50)
    expect(Object.keys(guest.store.doc.els)).toEqual([el.id])
    expect(host.store.doc.els).toEqual(guest.store.doc.els)
  })

  it('survives nonsense', async () => {
    const [host, guest] = await room(1)
    for (const raw of ['', '{', 'null', '[]', '{"t":"edit"}', '{"t":"edit","n":1,"edits":[null,5,{"kind":"el","id":"__proto__","after":{}}]}', '{"t":"look","box":null}', '{"t":"at","x":"a"}', '{"t":"seed","doc":{}}', '{"t":"title","title":{}}']) guest.socket.send(raw)
    host.store.setEls([note(host.store.doc, 'still here')])
    host.flush()
    await until(() => Object.keys(guest.store.doc.els).length === 1, 'the room to go on')
  })
})

describe('the web server', () => {
  it('refuses other websites and strange room names', async () => {
    for (const [name, origin] of [['testroom0001', 'https://evil.example'], ['short', undefined], ['../../../etc', undefined]] as const) {
      const guest = new Guest(name, '', origin)
      await until(() => guest.socket.readyState === WebSocket.CLOSED, 'the refusal')
      expect(guest.got).toEqual([])
    }
    expect(server.rooms.size).toBe(0)
    const same = new Guest('testroom0001', '', `http://127.0.0.1:${port}`)
    await until(() => !!same.last('hello'), 'the same site')
  })
  it('serves files from its folder only', async () => {
    const get = (path: string) => fetch(`http://127.0.0.1:${port}${path}`)
    expect((await get('/icon.svg')).headers.get('content-type')).toBe('image/svg+xml')
    expect((await (await get('/live/health')).json()).live).toBe(true)
    for (const path of ['/..%2fpackage.json', '/%2e%2e/package.json', '/..%5cpackage.json', '/%00', '/missing', '/%E0%A4%A']) expect((await get(path)).status, path).toBeGreaterThanOrEqual(400)
    expect((await fetch(`http://127.0.0.1:${port}/icon.svg`, { method: 'POST' })).status).toBe(405)
  })
})
