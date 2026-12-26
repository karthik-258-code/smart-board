import { useEffect, useRef, useState, type PointerEvent as Press, type ReactNode } from 'react'
import { IconButton } from './parts.tsx'
import { RULER, ui, useUi, type Pose } from './state.ts'

/** Follows a press until it ends, wherever the pointer goes. */
function follow(e: Press, move: (dx: number, dy: number, event: PointerEvent) => void) {
  if (e.button > 0) return
  e.preventDefault()
  e.stopPropagation()
  const { clientX, clientY, pointerId } = e
  const onMove = (event: PointerEvent) => { if (event.pointerId === pointerId) move(event.clientX - clientX, event.clientY - clientY, event) }
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', end); removeEventListener('pointercancel', end)
  }
  addEventListener('pointermove', onMove); addEventListener('pointerup', end); addEventListener('pointercancel', end)
}

const two = (n: number) => String(n).padStart(2, '0')
export function Timer() {
  const size = useUi((state) => state.size)
  const [at, setAt] = useState({ x: 20, y: 20 })
  const [total, setTotal] = useState(5 * 60_000)
  const [stopwatch, setStopwatch] = useState(false)
  const [passed, setPassed] = useState(0)
  const [running, setRunning] = useState(false)
  const from = useRef(0)
  const sound = useRef<AudioContext | null>(null)
  const left = stopwatch ? passed : Math.max(0, total - passed)
  const over = !stopwatch && left === 0
  useEffect(() => {
    if (!running) return
    // Measured against the clock, so a sleeping tab cannot make it slow.
    const tick = setInterval(() => {
      const now = Date.now() - from.current
      setPassed(now)
      if (!stopwatch && now >= total) { setRunning(false); chime(sound.current) }
    }, 100)
    return () => clearInterval(tick)
  }, [running, stopwatch, total])
  useEffect(() => () => { void sound.current?.close() }, [])
  const start = () => {
    // Browsers only allow sound that a press has unlocked.
    sound.current ??= new AudioContext()
    const begin = over ? 0 : passed
    from.current = Date.now() - begin
    setPassed(begin)
    setRunning(true)
  }
  const add = (ms: number) => { setPassed(over ? 0 : passed); setTotal(Math.min(99 * 60_000, Math.max(10_000, (over ? 0 : total) + ms))) }
  const seconds = stopwatch ? Math.floor(left / 1000) : Math.ceil(left / 1000)
  return <section className={`timer${over ? ' over' : ''}`} data-ui aria-label="Timer" style={{ left: Math.min(at.x, size.w - 280), top: Math.min(at.y, size.h - 190) }}>
    <div className="grip" onPointerDown={(e) => { const was = at; follow(e, (dx, dy) => setAt({ x: Math.max(0, was.x + dx), y: Math.max(0, was.y + dy) })) }}>
      <button type="button" className="link" onPointerDown={(e) => e.stopPropagation()} onClick={() => { setStopwatch(!stopwatch); setPassed(0); setRunning(false) }}>{stopwatch ? 'Use as timer' : 'Use as stopwatch'}</button>
      <span onPointerDown={(e) => e.stopPropagation()}><IconButton icon="close" label="Close the timer" onClick={() => ui.set({ timer: false })} /></span>
    </div>
    <p className="digits" role="timer" aria-live={over ? 'assertive' : 'off'}>{two(Math.floor(seconds / 60))}:{two(seconds % 60)}</p>
    <div className="row">
      {!stopwatch && <><button type="button" className="button" disabled={running} aria-label="One minute less" onClick={() => add(-60_000)}>−1</button><button type="button" className="button" aria-label="One minute more" onClick={() => add(60_000)}>+1</button></>}
      <button type="button" className="button primary" onClick={() => (running ? setRunning(false) : start())}>{running ? 'Pause' : 'Start'}</button>
      <button type="button" className="button" onClick={() => { setRunning(false); setPassed(0) }}>Reset</button>
    </div>
  </section>
}
function chime(audio: AudioContext | null) {
  if (!audio) return
  for (const [i, pitch] of [660, 880, 660, 880].entries()) {
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    const at = audio.currentTime + i * 0.28
    tone.frequency.value = pitch
    volume.gain.setValueAtTime(0.0001, at)
    volume.gain.exponentialRampToValueAtTime(0.25, at + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.26)
    tone.connect(volume).connect(audio.destination)
    tone.start(at)
    tone.stop(at + 0.27)
  }
}

export function Spotlight() {
  const size = useUi((state) => state.size)
  const [at, setAt] = useState({ x: size.w / 2, y: size.h / 2 })
  const [r, setR] = useState(Math.min(size.w, size.h) * 0.22)
  const box = useRef<HTMLDivElement>(null)
  return <div ref={box} className="spotlight" data-ui
    onPointerDown={(e) => { const area = box.current!.getBoundingClientRect(); setAt({ x: e.clientX - area.left, y: e.clientY - area.top }); follow(e, (_, __, event) => setAt({ x: event.clientX - area.left, y: event.clientY - area.top })) }}
    onWheel={(e) => setR((now) => Math.min(700, Math.max(50, now * (e.deltaY < 0 ? 1.1 : 0.9))))}>
    <svg width={size.w} height={size.h} aria-hidden="true"><path fillRule="evenodd" fill="#05080b" opacity="0.86" d={`M0 0H${size.w}V${size.h}H0ZM${at.x - r} ${at.y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`} /></svg>
    <div className="floating-row" onPointerDown={(e) => e.stopPropagation()}>
      <IconButton icon="minus" label="Smaller light" onClick={() => setR(Math.max(50, r * 0.8))} /><IconButton icon="plus" label="Bigger light" onClick={() => setR(Math.min(700, r * 1.25))} />
      <button type="button" className="button" onClick={() => ui.set({ spotlight: false })}>Turn off the spotlight</button>
    </div>
  </div>
}

export function Curtain() {
  const size = useUi((state) => state.size)
  const [open, setOpen] = useState(0)
  const top = Math.min(size.h - 60, open)
  return <div className="curtain" data-ui style={{ top }}>
    <div className="curtain-bar" role="slider" tabIndex={0} aria-label="How much of the board is shown" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((top / size.h) * 100)}
      onKeyDown={(e) => { const by = { ArrowDown: 40, ArrowUp: -40 }[e.key]; if (by) { e.preventDefault(); setOpen(Math.max(0, top + by)) } }}
      onPointerDown={(e) => { const was = top; follow(e, (_, dy) => setOpen(Math.max(0, was + dy))) }}><span>Pull down to show the board</span></div>
    <button type="button" className="button" onClick={() => ui.set({ curtain: false })}>Take the cover away</button>
  </div>
}

function Instrument({ pose, set, w, h, name, children, origin }: { pose: Pose; set: (pose: Pose) => void; w: number; h: number; name: string; children: ReactNode; origin: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const turn = (e: Press) => {
    const stage = ref.current!.parentElement!.getBoundingClientRect()
    const angleAt = (x: number, y: number) => Math.atan2(y - stage.top - pose.y, x - stage.left - pose.x)
    const from = angleAt(e.clientX, e.clientY)
    follow(e, (_, __, event) => {
      let angle = pose.angle + angleAt(event.clientX, event.clientY) - from
      const step = Math.PI / 12
      if (Math.abs(angle - Math.round(angle / step) * step) < 0.02) angle = Math.round(angle / step) * step
      set({ ...pose, angle: Math.atan2(Math.sin(angle), Math.cos(angle)) })
    })
  }
  const nudge = (e: React.KeyboardEvent) => {
    const step = Math.PI / 180
    const move: Record<string, Partial<Pose>> = { ArrowLeft: { x: pose.x - 10 }, ArrowRight: { x: pose.x + 10 }, ArrowUp: { y: pose.y - 10 }, ArrowDown: { y: pose.y + 10 }, ',': { angle: pose.angle - step }, '.': { angle: pose.angle + step } }
    if (move[e.key]) { e.preventDefault(); e.stopPropagation(); set({ ...pose, ...move[e.key] }) }
  }
  return <div ref={ref} className="instrument" data-ui role="group" tabIndex={0} aria-label={`${name}. Arrow keys move it, comma and full stop turn it.`} onKeyDown={nudge}
    style={{ left: pose.x - w / 2, top: pose.y - origin, width: w, height: h, transform: `rotate(${pose.angle}rad)`, transformOrigin: `${w / 2}px ${origin}px` }}>
    <svg width={w} height={h} onPointerDown={(e) => follow(e, (dx, dy) => set({ ...pose, x: pose.x + dx, y: pose.y + dy }))}>{children}</svg>
    <button type="button" className="turn-knob" aria-label={`Turn the ${name.toLowerCase()}`} title="Turn" onPointerDown={turn} />
  </div>
}
const degrees = (angle: number) => ((Math.round((-angle * 180) / Math.PI) % 360) + 360) % 360
export function Ruler() {
  const pose = useUi((state) => state.rulerPose)
  const { length: w, width: h } = RULER
  const marks = Math.floor((w - 20) / 10)
  return <Instrument name="Ruler" pose={pose} set={(rulerPose) => ui.set({ rulerPose })} w={w} h={h} origin={h / 2}>
    <rect x="0.5" y="0.5" width={w - 1} height={h - 1} rx="4" className="glass" />
    {Array.from({ length: marks + 1 }, (_, i) => <path key={i} d={`M${10 + i * 10} 0v${i % 10 === 0 ? 20 : i % 5 === 0 ? 14 : 8}M${10 + i * 10} ${h}v${i % 10 === 0 ? -20 : i % 5 === 0 ? -14 : -8}`} className="mark" />)}
    {Array.from({ length: Math.floor(marks / 10) + 1 }, (_, i) => <text key={i} x={10 + i * 100} y={33} className="number" textAnchor={i ? 'middle' : 'start'}>{i}</text>)}
    <text x={w / 2} y={h / 2 + 12} className="angle" textAnchor="middle">{degrees(pose.angle)}°</text>
  </Instrument>
}
export function Protractor() {
  const pose = useUi((state) => state.protractorPose)
  const r = 220
  const at = (deg: number, d: number) => `${r - Math.cos((deg * Math.PI) / 180) * d} ${r - Math.sin((deg * Math.PI) / 180) * d}`
  return <Instrument name="Protractor" pose={pose} set={(protractorPose) => ui.set({ protractorPose })} w={r * 2} h={r + 26} origin={r}>
    <path d={`M0.5 ${r}a${r - 0.5} ${r - 0.5} 0 0 1 ${r * 2 - 1} 0v25H0.5z`} className="glass" />
    {Array.from({ length: 181 }, (_, i) => <path key={i} d={`M${at(i, r)}L${at(i, r - (i % 10 === 0 ? 20 : i % 5 === 0 ? 14 : 8))}`} className="mark" />)}
    {Array.from({ length: 19 }, (_, i) => { const [x, y] = at(i * 10, r - 32).split(' ').map(Number); const [x2, y2] = at(i * 10, r - 54).split(' ').map(Number); return <g key={i}><text x={x} y={y} dy="0.35em" className="number" textAnchor="middle">{180 - i * 10}</text><text x={x2} y={y2} dy="0.35em" className="number faint" textAnchor="middle">{i * 10}</text></g> })}
    <path d={`M20 ${r}H${r * 2 - 20}M${r} ${r - 12}v20`} className="mark" />
  </Instrument>
}
