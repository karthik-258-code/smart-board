import { useSyncExternalStore } from 'react'
import { player } from '../lang/player.ts'
import { newId } from '../model/ids.ts'
import type { Change, Doc, Point } from '../model/types.ts'
import { cleanDoc } from '../model/validate.ts'
import { hooks } from '../canvas/input.ts'
import { showBox, tidyUi } from '../ui/actions.ts'
import { board, canEdit, createStore, say, showPage, ui } from '../ui/state.ts'
import { difference, Outbox, type FromClient, type FromServer, type Person } from './room.ts'

export type Cursor = { page: string; at: Point; time: number; trail: Array<Point & { time: number }> }
type Live = { status: 'off' | 'joining' | 'on' | 'lost'; room: string; you: number; host: boolean; locked: boolean; people: Person[]; cursors: Map<number, Cursor> }
const OFF: Live = { status: 'off', room: '', you: 0, host: false, locked: false, people: [], cursors: new Map() }
export const live = createStore<Live>(OFF)
export const useLive = () => useSyncExternalStore(live.subscribe, live.get)

const SEND_EVERY = 50
const COLOURS = ['#1f5fd0', '#d6322d', '#12805c', '#b56a00', '#8a3fb5', '#0c7d95', '#c2347a', '#5c6b1c']
const outbox = new Outbox()
let socket: WebSocket | null = null
let tries = 0
let retryTimer: ReturnType<typeof setTimeout>
let sendTimer: ReturnType<typeof setTimeout> | null = null
/** Set while entering somebody else's room: their board opens as a new one here. */
let entering: { open: (doc: Doc) => void } | null = null
/** Told about edits by others, so a second tab with the same board can follow. */
export const relay: { remote: ((changes: Change[]) => void) | null } = { remote: null }

export async function serverInfo(): Promise<{ addresses: string[] } | null> {
  try {
    const response = await fetch('live/health', { cache: 'no-store' })
    const body = await response.json()
    return body?.live === true ? { addresses: Array.isArray(body.addresses) ? body.addresses : [] } : null
  } catch { return null }
}
/** Kept for this tab only, so reloading the page does not cost the host their room. */
type Hosting = { key: string; board: string }
let hosting: Hosting | null = null
const hostingName = (room: string) => `smart-board-host:${room}`
function readHosting(room: string): Hosting | null {
  try { return JSON.parse(sessionStorage.getItem(hostingName(room)) ?? 'null') } catch { return null }
}
const send = (message: FromClient) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)) }

export function startRoom() {
  const room = newId(16)
  hosting = { key: newId(24), board: board.doc.id }
  try { sessionStorage.setItem(hostingName(room), JSON.stringify(hosting)) } catch { /* Then a reload makes the host a guest. */ }
  entering = null
  connect(room)
}
export function joinRoom(room: string, open: (doc: Doc) => void) {
  hosting = readHosting(room)
  entering = hosting?.board === board.doc.id ? null : { open }
  connect(room)
}

function connect(room: string) {
  live.set({ ...OFF, status: live.get().status === 'lost' ? 'lost' : 'joining', room })
  const address = new URL('live', location.href.split('#')[0])
  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:'
  address.searchParams.set('room', room)
  const current = new WebSocket(address)
  socket = current
  current.onopen = () => send({ t: 'join', name: ui.get().prefs.name, color: COLOURS[Math.floor(Math.random() * COLOURS.length)], key: hosting?.key ?? '' })
  current.onmessage = (event) => { try { receive(JSON.parse(event.data)) } catch (error) { console.error('Could not read a message from the room', error) } }
  current.onclose = () => {
    if (socket !== current) return
    socket = null
    if (live.get().status === 'joining' && tries >= 2) { leave(); say('This live room could not be reached.', true); return }
    tries += 1
    if (live.get().status === 'on') live.set({ status: 'lost', people: [], cursors: new Map() })
    retryTimer = setTimeout(() => connect(room), Math.min(8000, 400 * 2 ** tries))
  }
}
export function leave() {
  clearTimeout(retryTimer)
  const old = socket
  socket = null
  old?.close()
  outbox.clear()
  tries = 0
  entering = null
  canEdit.now = true
  live.set(OFF)
  if (location.hash.startsWith('#room=')) history.replaceState(null, '', location.pathname + location.search)
}

function receive(message: FromServer) {
  const state = live.get()
  switch (message.t) {
    case 'refused': leave(); say(message.message, true); return
    case 'hello': {
      tries = 0
      live.set({ status: 'on', you: message.you, host: message.host, locked: message.locked, people: message.people })
      canEdit.now = message.host || !message.locked
      history.replaceState(null, '', `#room=${state.room}`)
      if (!message.doc) {
        if (entering) { leave(); say('This live room has ended. Ask for a new link.', true); return }
        send({ t: 'seed', doc: board.doc })
        return
      }
      const loaded = cleanDoc(message.doc)
      if (!loaded) return
      // The same id every time, so coming back to a room does not add another copy to the board list.
      if (entering) { entering.open({ ...loaded.doc, id: state.room }); entering = null; outbox.clear(); return }
      outbox.retry()
      apply(difference(board.doc, loaded.doc).filter((change) => !outbox.isWaiting(change.kind + change.id)))
      if (board.doc.title !== loaded.doc.title) board.setTitle(loaded.doc.title)
      flushSoon()
      return
    }
    case 'edit': apply(outbox.receive(message, message.from === state.you, board.doc)); return
    case 'title': board.setTitle(message.title); return
    case 'people': live.set({ people: message.people, cursors: new Map([...state.cursors].filter(([id]) => message.people.some((person) => person.id === id))) }); return
    case 'lock':
      live.set({ locked: message.on })
      canEdit.now = state.host || !message.on
      if (!state.host) say(message.on ? 'The host has paused editing.' : 'You can edit again.')
      return
    case 'at': {
      const now = performance.now()
      const point = { x: message.x, y: message.y }
      const old = state.cursors.get(message.from)
      const trail = (old?.trail ?? []).filter((p) => now - p.time < 900)
      live.set({ cursors: new Map(state.cursors).set(message.from, { page: message.page, at: point, time: now, trail: message.laser ? [...trail, { ...point, time: now }] : trail }) })
      return
    }
    case 'step': { const el = board.doc.els[message.id]; if (el?.type === 'code') player.go(el, message.step, false); return }
    case 'look': if (board.doc.pages[message.page]) { showPage(message.page); showBox(message.box, 8) } return
  }
}
function apply(changes: Change[]) {
  if (changes.length === 0) return
  board.applyRemote(changes)
  relay.remote?.(changes)
  tidyUi()
}
function flush() {
  sendTimer = null
  if (live.get().status !== 'on' || !board.doc) return
  const batch = outbox.take()
  if (batch) send({ t: 'edit', ...batch })
}
function flushSoon() { sendTimer ??= setTimeout(flush, SEND_EVERY) }

/** Queues edits made here, or in another tab showing the same board. */
export function shareEdits(changes: Change[]) {
  if (live.get().status === 'off') return
  outbox.add(changes)
  flushSoon()
}
export const shareTitle = (title: string) => send({ t: 'title', title })
export const setLock = (on: boolean) => send({ t: 'lock', on })
export function bringEveryone() {
  const { view, size, page } = ui.get()
  send({ t: 'look', page, box: { x: view.x, y: view.y, w: size.w / view.zoom, h: size.h / view.zoom } })
  say('Everybody now sees this part of the board.')
}

board.onLocalChange(shareEdits)
player.onStep = (id, step) => send({ t: 'step', id, step })
let lastPointer = 0
hooks.pointer = (p, laser) => {
  if (live.get().status !== 'on' || live.get().people.length < 2) return
  const now = performance.now()
  if (now - lastPointer < SEND_EVERY) return
  lastPointer = now
  send({ t: 'at', page: ui.get().page, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, laser })
}
