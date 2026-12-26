import type { CodeEl } from '../model/types.ts'
import { runCode, type Run } from './interpreter.ts'

export type Playback = { code: string; run: Run; step: number; playing: boolean }
export const SPEEDS = [1600, 800, 350, 120]

/** Remembers which step each program on the board is showing. Runs are never saved: they are quick to repeat. */
class Player {
  private items = new Map<string, Playback>()
  private listeners = new Set<() => void>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  speed = 1
  /** Set by live rooms, so everybody sees the step the teacher is on. */
  onStep: ((id: string, step: number) => void) | null = null

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  /** A run belongs to the exact code it came from; editing the code hides it. */
  get = (el: CodeEl): Playback | null => {
    const item = this.items.get(el.id)
    return item && item.code === el.code ? item : null
  }
  private set(id: string, item: Playback, share = true) {
    this.items.set(id, item)
    clearTimeout(this.timers.get(id))
    if (item.playing) {
      if (item.step >= item.run.steps.length - 1) this.items.set(id, { ...item, playing: false })
      else this.timers.set(id, setTimeout(() => this.set(id, { ...item, step: item.step + 1 }), SPEEDS[this.speed]))
    }
    if (share) this.onStep?.(id, item.step)
    for (const listener of this.listeners) listener()
  }
  start(el: CodeEl, playing = false, share = true): Playback {
    const item = { code: el.code, run: runCode(el.code), step: 0, playing }
    this.set(el.id, item, share)
    return item
  }
  go(el: CodeEl, step: number, share = true) {
    const item = this.get(el) ?? this.start(el, false, share)
    this.set(el.id, { ...item, playing: false, step: Math.min(Math.max(0, step), Math.max(0, item.run.steps.length - 1)) }, share)
  }
  toggle(el: CodeEl) {
    const item = this.get(el)
    if (!item) { this.start(el, true); return }
    this.set(el.id, { ...item, playing: !item.playing, step: !item.playing && item.step >= item.run.steps.length - 1 ? 0 : item.step })
  }
  setSpeed(speed: number) { this.speed = speed; for (const listener of this.listeners) listener() }
}
export const player = new Player()
