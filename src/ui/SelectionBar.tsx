import { useLayoutEffect, useRef, useState } from 'react'
import { copyPicture } from './clipboard.ts'
import { paint, THEMES } from '../draw/theme.ts'
import { boundsOfAll, toScreen } from '../model/geometry.ts'
import { DASHES, HEADS, type Color, type El } from '../model/types.ts'
import { align, duplicate, edit, group, isGrouped, lock, order, remove, type Align } from './actions.ts'
import type { IconName } from './Icon.tsx'
import { Icon } from './Icon.tsx'
import { Choice, IconButton, Popover, Sizes, Swatches, toggle } from './parts.tsx'
import { currentPage, ui, useDoc, useDraft, useUi } from './state.ts'

const has = <K extends string>(el: El, key: K): el is Extract<El, Record<K, unknown>> => key in el
const EDITABLE = ['data', 'code', 'plot', 'quiz']

export function SelectionBar() {
  const doc = useDoc()
  const { selected, view, size, editing, presenting, replay } = useUi((state) => state)
  const { cursor, box: marquee } = useDraft()
  const bar = useRef<HTMLDivElement>(null)
  const [own, setOwn] = useState({ w: 300, h: 48 })
  useLayoutEffect(() => { const b = bar.current; if (b && (b.offsetWidth !== own.w || b.offsetHeight !== own.h)) setOwn({ w: b.offsetWidth, h: b.offsetHeight }) })
  const els = selected.flatMap((id) => doc.els[id] ?? [])
  const box = boundsOfAll(els, doc.els)
  if (!box || cursor || marquee || presenting || replay !== null || (editing && !els.length)) return null
  const t = THEMES[currentPage().surface]
  const a = toScreen(view, box)
  const b = toScreen(view, { x: box.x + box.w, y: box.y + box.h })
  const left = Math.max(8, Math.min((a.x + b.x) / 2 - own.w / 2, size.w - own.w - 8))
  const above = a.y - own.h - 50
  const top = above >= 8 ? above : b.y + 16 + own.h <= size.h - 8 ? b.y + 16 : 8
  const one = els.length === 1 ? els[0] : null
  const first = els[0]
  const locked = els.every((el) => el.locked)
  const all = <K extends string>(key: K) => els.every((el) => has(el, key))
  const each = (key: string, value: unknown) => edit((el) => ({ ...el, [key]: value }) as El)
  const sized = els.filter((el) => has(el, 'size'))
  const lettered = els.filter((el): el is Extract<El, { font: number }> => has(el, 'font') && (el.type !== 'shape' || !!el.text))
  const colour = all('color') && has(first, 'color') ? first.color : null
  const item = (icon: IconName, label: string, run: () => void, keys?: string) => <button type="button" className="menu-item" onClick={() => { ui.set({ popover: null }); run() }}><Icon name={icon} size={19} /><span>{label}</span>{keys && <kbd>{keys}</kbd>}</button>
  const line = (icon: IconName, label: string, how: Align) => <IconButton key={how} icon={icon} label={label} onClick={() => align(how)} />
  return <div ref={bar} className="selection-bar" data-ui role="toolbar" aria-label="Selected objects" style={{ left, top }}>
    {!locked && <>
      {one && EDITABLE.includes(one.type) && <button type="button" className="icon-button labelled" onClick={() => ui.set({ panel: 'edit' })}><Icon name="edit" />Edit</button>}
      {colour !== null && <Popover id="sel-colour" label="Colour" button={<IconButton label="Colour" onClick={() => toggle('sel-colour')}><span className="swatch" style={{ background: paint(colour, t) }} /></IconButton>}>
        <Swatches label="Colour" value={colour} onPick={(color: Color) => each('color', color)} />
      </Popover>}
      {all('fill') && has(first, 'fill') && <Popover id="sel-fill" label="Fill" button={<IconButton label="Fill" onClick={() => toggle('sel-fill')}><span className={`swatch filled${first.fill === 'none' ? ' none' : ''}`} style={first.fill === 'none' ? undefined : { background: paint(first.fill, t) }} /></IconButton>}>
        <Swatches none label="Fill" value={first.fill} onPick={(fill) => each('fill', fill)} />
      </Popover>}
      {all('paper') && has(first, 'paper') && <Popover id="sel-paper" label="Paper colour" button={<IconButton label="Paper colour" onClick={() => toggle('sel-paper')}><span className="swatch" style={{ background: paint(first.paper, t) }} /></IconButton>}>
        <Swatches papers label="Paper colour" value={first.paper} onPick={(paper) => each('paper', paper)} />
      </Popover>}
      {sized.length === els.length && <Popover id="sel-size" label="Line style" button={<IconButton label="Line style" onClick={() => toggle('sel-size')}><span className="stroke-icon" /></IconButton>}>
        <Sizes value={has(first, 'size') ? first.size : 4} sizes={first.type === 'stroke' ? [2, 3, 5, 9, 16] : undefined} onPick={(value) => each('size', value)} />
        {all('dash') && has(first, 'dash') && <Choice label="Line style" value={first.dash} onPick={(dash) => each('dash', dash)} options={DASHES.map((dash) => ({ value: dash, label: dash[0].toUpperCase() + dash.slice(1) }))} />}
        {all('heads') && has(first, 'heads') && <Choice label="Arrow heads" value={first.heads} onPick={(heads) => each('heads', heads)} options={HEADS.map((heads) => ({ value: heads, label: { none: 'Line', end: 'Arrow', both: 'Two heads' }[heads] }))} />}
      </Popover>}
      {lettered.length === els.length && <>
        <IconButton icon="minus" label="Smaller text" onClick={() => edit((el) => (has(el, 'font') ? { ...el, font: Math.max(8, Math.round(el.font / 1.2)) } : el))} />
        <span className="font-size" aria-label="Text size">{Math.round(lettered[0].font)}</span>
        <IconButton icon="plus" label="Larger text" onClick={() => edit((el) => (has(el, 'font') ? { ...el, font: Math.min(400, Math.round(el.font * 1.2)) } : el))} />
      </>}
      {one?.type === 'text' && <IconButton icon={one.align === 'left' ? 'alignLeft' : one.align === 'center' ? 'alignCentre' : 'alignRight'} label="Change text alignment" onClick={() => each('align', one.align === 'left' ? 'center' : one.align === 'center' ? 'right' : 'left')} />}
      {els.length > 1 && <>
        <Popover id="sel-align" label="Line up" button={<IconButton icon="alignLeft" label="Line up" onClick={() => toggle('sel-align')} />}>
          <div className="align-grid">{line('alignLeft', 'Left edges', 'left')}{line('alignCentre', 'Centres', 'centre')}{line('alignRight', 'Right edges', 'right')}{line('spreadX', 'Equal gaps across', 'spread-x')}{line('alignTop', 'Top edges', 'top')}{line('alignMiddle', 'Middles', 'middle')}{line('alignBottom', 'Bottom edges', 'bottom')}{line('spreadY', 'Equal gaps down', 'spread-y')}</div>
        </Popover>
        <IconButton icon="group" label={isGrouped(els) ? 'Ungroup' : 'Group'} keys="Ctrl+G" on={isGrouped(els)} onClick={group} />
      </>}
      <IconButton icon="copy" label="Duplicate" keys="Ctrl+D" onClick={() => duplicate()} />
      <IconButton icon="delete" label="Delete" keys="Delete" onClick={remove} />
    </>}
    <IconButton icon={locked ? 'lock' : 'unlock'} label={locked ? 'Unlock' : 'Lock in place'} on={locked} onClick={lock} />
    {!locked && <Popover id="sel-more" label="More" button={<IconButton icon="more" label="More" onClick={() => toggle('sel-more')} />}>
      {item('front', 'Bring to front', () => order('front'), ']')}
      {item('down', 'Send to back', () => order('back'), '[')}
      {item('picture', 'Copy as picture', () => { void copyPicture() })}
      <label className="range">See-through<input type="range" min={5} max={100} value={Math.round(first.opacity * 100)} onChange={(e) => edit((el) => ({ ...el, opacity: Number(e.target.value) / 100 }), 'type:opacity')} /></label>
    </Popover>}
  </div>
}
