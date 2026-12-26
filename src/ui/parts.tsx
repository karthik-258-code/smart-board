import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { COLOURS, paint, THEMES } from '../draw/theme.ts'
import type { Color } from '../model/types.ts'
import { Icon, type IconName } from './Icon.tsx'
import { currentPage, ui, useUi } from './state.ts'

export function IconButton({ icon, label, keys, on, disabled, onClick, className = '', children }: { icon?: IconName; label: string; keys?: string; on?: boolean; disabled?: boolean; onClick: () => void; className?: string; children?: ReactNode }) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={on} disabled={disabled} onClick={onClick}>
    {icon && <Icon name={icon} />}{children}
  </button>
}

/** A small panel attached to the button that opened it. It is placed on the page itself, so a scrolling bar cannot cut it off. */
export function Popover({ id, label, button, children, wide }: { id: string; label: string; button: ReactNode; children: ReactNode; wide?: boolean }) {
  const open = useUi((state) => state.popover === id)
  const anchor = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number } | null>(null)
  useLayoutEffect(() => {
    if (!open) { setAt(null); return }
    const place = () => {
      const a = anchor.current?.getBoundingClientRect()
      const p = panel.current
      if (!a || !p) return
      const gap = 10
      const left = Math.max(8, Math.min(a.left + a.width / 2 - p.offsetWidth / 2, innerWidth - p.offsetWidth - 8))
      // Open towards the roomier side and scroll inside, so the button itself is never covered.
      const up = a.top > innerHeight - a.bottom
      const maxHeight = Math.max(160, (up ? a.top : innerHeight - a.bottom) - gap - 8)
      const height = Math.min(p.scrollHeight, maxHeight)
      const next = { left, top: up ? Math.max(8, a.top - gap - height) : a.bottom + gap, maxHeight }
      setAt((now) => (now && now.left === next.left && now.top === next.top && now.maxHeight === next.maxHeight ? now : next))
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel.current!)
    addEventListener('resize', place)
    return () => { observer.disconnect(); removeEventListener('resize', place) }
  }, [open])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) ui.set({ popover: null }) }
    addEventListener('pointerdown', away, true)
    return () => removeEventListener('pointerdown', away, true)
  }, [open])
  return <span ref={anchor} className="anchor">
    {button}
    {open && createPortal(<div ref={panel} data-ui className={`popover${wide ? ' wide' : ''}`} role="dialog" aria-label={label} style={at ?? { left: 0, top: 0, maxHeight: 'none', visibility: 'hidden' }}>{children}</div>, document.body)}
  </span>
}
export const toggle = (id: string) => ui.set({ popover: ui.get().popover === id ? null : id })

export function Swatches({ value, onPick, none, label, papers }: { value: Color | 'none'; onPick: (color: Color) => void; none?: boolean; label: string; papers?: boolean }) {
  const t = THEMES[currentPage().surface]
  const list = papers ? PAPERS : COLOURS
  const own = value !== 'none' && !list.some((c) => c.color === value)
  return <div className="swatches" role="group" aria-label={label}>
    {none && <button type="button" className="swatch none" aria-label="No fill" title="No fill" aria-pressed={value === 'none'} onClick={() => onPick('none')} />}
    {list.map(({ name, color }) => <button key={color} type="button" className="swatch" aria-label={name} title={name} aria-pressed={value === color} style={{ background: paint(color, t) }} onClick={() => onPick(color)} />)}
    <label className="swatch custom" title="Another colour" style={own ? { background: value } : undefined} data-on={own || undefined}>
      <input type="color" aria-label="Another colour" value={own ? value : '#888888'} onChange={(e) => onPick(e.target.value)} />
    </label>
  </div>
}
export const PAPERS = [
  { name: 'Yellow', color: '#ffe07a' }, { name: 'Pink', color: '#ffb8cf' }, { name: 'Green', color: '#bdeaa5' }, { name: 'Blue', color: '#a9d8ff' }, { name: 'Orange', color: '#ffc48a' }, { name: 'Lilac', color: '#d9c4ff' },
]

export function Choice<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: Array<{ value: T; label: string; show?: ReactNode }>; onPick: (value: T) => void }) {
  return <div className="choice" role="group" aria-label={label}>
    {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value} aria-label={option.label} title={option.label} onClick={() => onPick(option.value)}>{option.show ?? option.label}</button>)}
  </div>
}
export const SIZES = [2, 4, 7, 12, 20]
export const Sizes = ({ value, onPick, sizes = SIZES, label = 'Thickness' }: { value: number; onPick: (size: number) => void; sizes?: number[]; label?: string }) =>
  <Choice label={label} value={value} onPick={onPick} options={sizes.map((size) => ({ value: size, label: `${label} ${size}`, show: <span className="dot" style={{ width: Math.min(24, 4 + size * 0.9), height: Math.min(24, 4 + size * 0.9) }} /> }))} />

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <aside className="drawer" data-ui aria-label={title}>
    <header><h2>{title}</h2><IconButton icon="close" label={`Close ${title.toLowerCase()}`} onClick={onClose} /></header>
    <div className="drawer-body">{children}</div>
  </aside>
}
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    // Start in the text field, except on touch screens, where that would open the keyboard over the question.
    if (matchMedia('(pointer: fine)').matches) dialog.querySelector<HTMLElement>('input, textarea')?.focus()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} data-ui className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }} onPointerDown={(e) => { if (e.target === ref.current) onClose() }}>
    <div className="dialog-body">
      <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={onClose} /></header>
      {children}
    </div>
  </dialog>
}
