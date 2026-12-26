import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, type WebSocket } from 'ws'
import { RoomDoc, type FromClient, type FromServer, type Person } from '../src/sync/room.ts'

/** Serves the built app and runs live rooms. Rooms are kept in memory only and end when everybody has left. */
const MAX_ROOMS = 300
const MAX_PEOPLE = 80
const MAX_MESSAGE = 24_000_000
const EMPTY_ROOM_MS = 10 * 60_000

type Member = Person & { socket: WebSocket; host: boolean; key: string; alive: boolean; budget: number }
type Room = { doc: RoomDoc; members: Map<number, Member>; hostKey: string; locked: boolean; emptySince: number }

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
}
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"

const hash = (text: string) => createHash('sha256').update(text).digest()
const text = (value: unknown, limit: number) => (typeof value === 'string' ? value.replace(/\p{Cc}/gu, '').trim().slice(0, limit) : '')
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1e7, Math.max(-1e7, value)) : 0)

export function createBoardServer(options: { dist?: string; origins?: string[]; emptyRoomMs?: number } = {}) {
  const dist = resolve(options.dist ?? fileURLToPath(new URL('../dist', import.meta.url)))
  const rooms = new Map<string, Room>()

  const files = (request: IncomingMessage, response: ServerResponse) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Security-Policy', CSP)
    if (path === '/live/health') {
      const local = /^(::1|127\.|::ffff:127\.)/.test(request.socket.remoteAddress ?? '')
      response.setHeader('Content-Type', 'application/json')
      response.setHeader('Cache-Control', 'no-store')
      // The address classmates can type is only told to the computer that runs the server.
      response.end(JSON.stringify({ live: true, addresses: local ? lanAddresses() : [] }))
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return }
    let file: string
    try { file = join(dist, decodeURIComponent(path)) } catch { response.writeHead(400).end('Bad address'); return }
    if (path.includes('\0') || (file !== dist && !file.startsWith(dist + sep))) { response.writeHead(404).end('Not found'); return }
    if (path.endsWith('/')) file = join(file, 'index.html')
    if (!existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end(existsSync(join(dist, 'index.html')) ? 'Not found' : 'The app is not built yet. Run "npm run build" first.')
      return
    }
    response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
    response.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
    if (request.method === 'HEAD') { response.end(); return }
    createReadStream(file).on('error', () => response.destroy()).pipe(response)
  }

  const http = createServer(files)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE })

  http.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const room = url.searchParams.get('room') ?? ''
    if (url.pathname !== '/live' || !/^[a-z0-9]{10,40}$/.test(room) || !sameSite(request, options.origins ?? [])) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, (client) => admit(client, room))
  })

  let nextId = 1
  const send = (member: Member, message: FromServer) => {
    if (member.socket.readyState !== member.socket.OPEN) return
    // Somebody whose connection cannot keep up is dropped and rejoins with a fresh copy.
    if (member.socket.bufferedAmount > MAX_MESSAGE * 3) member.socket.terminate()
    else member.socket.send(JSON.stringify(message))
  }
  const toAll = (room: Room, message: FromServer, except?: number) => {
    for (const member of room.members.values()) if (member.id !== except) send(member, message)
  }
  const people = (room: Room): Person[] => [...room.members.values()].map(({ id, name, color }) => ({ id, name, color }))

  function admit(socket: WebSocket, id: string) {
    let member: Member | null = null
    let room: Room | undefined
    const refuse = (message: string) => { socket.send(JSON.stringify({ t: 'refused', message } satisfies FromServer)); socket.close() }
    const late = setTimeout(() => { if (!member) socket.terminate() }, 10_000)
    socket.on('error', () => socket.terminate())
    socket.on('pong', () => { if (member) member.alive = true })
    socket.on('close', () => {
      clearTimeout(late)
      if (!member || !room) return
      room.members.delete(member.id)
      if (room.members.size === 0) room.emptySince = Date.now()
      toAll(room, { t: 'people', people: people(room) })
    })
    socket.on('message', (data) => {
      let message: FromClient
      try { message = JSON.parse(String(data)) } catch { return }
      if (typeof message !== 'object' || message === null) return
      if (!member) {
        if (message.t !== 'join') return
        const key = text(message.key, 80)
        room = rooms.get(id)
        if (!room) {
          if (rooms.size >= MAX_ROOMS) { refuse('This server has too many rooms open. Try again later.'); return }
          room = { doc: new RoomDoc(), members: new Map(), hostKey: '', locked: false, emptySince: Date.now() }
          rooms.set(id, room)
        }
        if (room.members.size >= MAX_PEOPLE) { refuse(`This room is full (${MAX_PEOPLE} people).`); return }
        const host = !!key && !!room.hostKey && timingSafeEqual(hash(key), hash(room.hostKey))
        member = { id: nextId++, name: text(message.name, 40) || 'Guest', color: /^#[0-9a-f]{6}$/i.test(message.color) ? message.color : '#1f5fd0', socket, host, key, alive: true, budget: 400 }
        room.members.set(member.id, member)
        send(member, { t: 'hello', you: member.id, host, doc: room.doc.doc, locked: room.locked, people: people(room) })
        toAll(room, { t: 'people', people: people(room) }, member.id)
        return
      }
      if (!room) return
      member.budget -= 1
      if (member.budget < 0) { refuse('Too many messages at once.'); return }
      const mayEdit = member.host || !room.locked
      switch (message.t) {
        case 'seed': {
          // The first board sent to a new room is the room's board, and its sender the host.
          if (room.doc.doc || !room.doc.seed(message.doc)) return
          if (member.key) { room.hostKey = member.key; member.host = true }
          for (const each of room.members.values()) send(each, { t: 'hello', you: each.id, host: each.host, doc: room.doc.doc, locked: room.locked, people: people(room) })
          return
        }
        case 'edit': {
          if (!Number.isInteger(message.n)) return
          const { edits, fixes } = room.doc.apply(message.edits, mayEdit)
          // The sender already has the edits, except objects that went away together with their page.
          send(member, { t: 'edit', from: member.id, n: message.n, edits: edits.filter((edit) => edit.after === null), fixes })
          if (edits.length) toAll(room, { t: 'edit', from: member.id, n: message.n, edits, fixes: [] }, member.id)
          return
        }
        case 'title': {
          if (!mayEdit || !room.doc.doc) return
          room.doc.doc = { ...room.doc.doc, title: text(message.title, 120) || 'Untitled board' }
          toAll(room, { t: 'title', title: room.doc.doc.title })
          return
        }
        case 'at': toAll(room, { t: 'at', from: member.id, page: text(message.page, 40), x: number(message.x), y: number(message.y), laser: message.laser === true }, member.id); return
        case 'step': if (mayEdit) toAll(room, { t: 'step', id: text(message.id, 40), step: Math.max(0, Math.round(number(message.step))) }, member.id); return
        case 'look': {
          const box = message.box
          if (!member.host || typeof box !== 'object' || box === null) return
          toAll(room, { t: 'look', page: text(message.page, 40), box: { x: number(box.x), y: number(box.y), w: number(box.w), h: number(box.h) } }, member.id)
          return
        }
        case 'lock':
          if (!member.host) return
          room.locked = message.on === true
          toAll(room, { t: 'lock', on: room.locked })
      }
    })
  }

  const refill = setInterval(() => { for (const room of rooms.values()) for (const member of room.members.values()) member.budget = Math.min(400, member.budget + 100) }, 1000)
  const tidy = setInterval(() => {
    for (const [id, room] of rooms) {
      if (room.members.size === 0 && Date.now() - room.emptySince > (options.emptyRoomMs ?? EMPTY_ROOM_MS)) rooms.delete(id)
      for (const member of room.members.values()) {
        if (!member.alive) { member.socket.terminate(); continue }
        member.alive = false
        member.socket.ping()
      }
    }
  }, 25_000)
  http.on('close', () => { clearInterval(refill); clearInterval(tidy) })

  return { http, rooms, close: () => new Promise<void>((done) => { for (const client of sockets.clients) client.terminate(); http.close(() => done()); http.closeAllConnections() }) }
}

/** Other websites must not be able to use a visitor's browser to join rooms on this server. */
function sameSite(request: IncomingMessage, extra: string[]): boolean {
  const origin = request.headers.origin
  if (!origin) return true
  if (extra.includes(origin)) return true
  try { return new URL(origin).host === request.headers.host } catch { return false }
}
function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flat().filter((net) => net && net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')).map((net) => net!.address)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8787
  const { http } = createBoardServer({ origins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean) })
  http.on('error', (error: NodeJS.ErrnoException) => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Choose another one with the PORT variable.` : error.message); process.exit(1) })
  http.listen(port, () => {
    console.log(`Smart Board is running at http://localhost:${port}`)
    for (const address of lanAddresses()) console.log(`On this network:          http://${address}:${port}`)
  })
}
