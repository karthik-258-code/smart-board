// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { App } from '../src/App.tsx'
import { sampleBoard } from '../src/ui/templates.ts'
import { board, showPage, ui } from '../src/ui/state.ts'
import { sortedPages } from '../src/model/doc.ts'

beforeAll(() => {
  window.matchMedia = (query: string) => ({ matches: query.includes('fine'), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
beforeEach(() => {
  board.replace(sampleBoard())
  ui.set({ presenting: false, panel: null, popover: null, size: { w: 1000, h: 600 } })
  showPage(sortedPages(board.doc)[0].id)
  render(<App />)
})
afterEach(cleanup)

it('keeps the board and tray while presenting and brings the top bar back after', () => {
  expect(screen.getByRole('button', { name: /^Present/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Present/ }))
  expect(screen.queryByRole('textbox', { name: 'Board name' })).toBeNull()
  expect(document.querySelector('.stage .board')).toBeTruthy()
  expect(document.querySelector('.tray')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Stop presenting' }))
  expect(screen.getByRole('textbox', { name: 'Board name' })).toBeTruthy()
})

it('opens a question with the cursor in the answer and checks it', () => {
  const quiz = Object.values(board.doc.els).find((el) => el.type === 'quiz')!
  act(() => ui.set({ popover: `quiz:${quiz.id}` }))
  const field = screen.getByRole('textbox', { name: 'Your answer' })
  expect(document.activeElement).toBe(field)
  fireEvent.change(field, { target: { value: 'nonsense' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(screen.getByText('Not yet. Try again.')).toBeTruthy()
})

it('shows the whole page the first time it is opened', () => {
  act(() => showPage(sortedPages(board.doc)[1].id))
  // Unscaled and unmoved would leave most of this page outside the window.
  expect(ui.get().view.zoom).not.toBe(1)
})
