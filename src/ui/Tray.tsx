import type { ReactNode } from 'react'
import { DATA_HELP } from '../draw/data.tsx'
import { dataBox, shapePath } from '../draw/elements.tsx'
import { COLOURS, paint, THEMES } from '../draw/theme.ts'
import { SAMPLES } from '../lang/samples.ts'
import { cloneEls, topZ } from '../model/doc.ts'
import { boundsOfAll } from '../model/geometry.ts'
import { DASHES, DATA_KINDS, SHAPES, type Color, type DataKind } from '../model/types.ts'
import { addEls, clearPage, freeSpot, insert, showAll, showBox, tidyUi } from './actions.ts'
import { startRecording, stopRecording } from './record.ts'
import { chooseFile, openFiles } from './files.ts'
import { Icon, type IconName } from './Icon.tsx'
import { Choice, IconButton, Popover, Sizes, Swatches, Switch, toggle } from './parts.tsx'
import { startReplay } from './replay.ts'
import { board, currentPage, setPrefs, ui, useDoc, useUi, type Tool } from './state.ts'
import { MARKER_COLOURS } from './TopBar.tsx'
import { TEMPLATES } from './templates.ts'


/** A marker standing in the tray. The one in use has its cap off and stands higher. */
function Marker({ colour, flat }: { colour: string; flat?: boolean }) {
  return <svg viewBox="0 0 34 84" className="marker" aria-hidden="true">
    <g className="nib"><path d={flat ? 'M11 18V7l12-4v15z' : 'M14 18l1.6-11a1.5 1.5 0 0 1 2.8 0L20 18z'} fill={colour} stroke="#8d99a4" strokeWidth="0.8" /><path d="M10 17h14l2 9H8z" fill="#56636f" /></g>
    <path className="cap" d="M8 26V9a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v17z" fill={colour} />
    <rect x="6" y="26" width="22" height="60" fill="#f7f9fa" /><rect x="6" y="26" width="7" height="60" fill="#ffffff" /><rect x="22" y="26" width="6" height="60" fill="#c9d1d8" />
    <rect x="6" y="38" width="22" height="16" fill={colour} />
    <path d="M6 26v60M28 26v60" stroke="#8d99a4" strokeWidth="1" />
  </svg>
}
function Eraser() {
  return <svg viewBox="0 0 52 84" className="marker eraser" aria-hidden="true">
    <rect x="3" y="30" width="46" height="60" rx="4" fill="#4a5662" /><rect x="3" y="30" width="46" height="13" rx="4" fill="#e9e2d2" /><path d="M3 39h46v6H3z" fill="#cfc6b2" /><path d="M12 58h28M12 65h28" stroke="#6b7884" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
}

const useTool = (tool: Tool) => useUi((state) => state.tool) === tool
/** Pressing the tool in use again opens its choices. */
const take = (tool: Tool, options?: string) => {
  const state = ui.get()
  if (state.tool === tool && options) toggle(options)
  else ui.set({ tool, popover: null, ...(tool === 'select' ? {} : { selected: [] }) })
}
function ToolButton({ tool, icon, label, keys, children }: { tool: Tool; icon: IconName; label: string; keys: string; children?: ReactNode }) {
  const on = useTool(tool)
  const button = <IconButton icon={icon} label={label} keys={keys} on={on} className={children ? 'has-options' : ''} onClick={() => take(tool, children ? tool : undefined)} />
  return children ? <Popover id={tool} label={`${label} choices`} button={button}>{children}</Popover> : button
}

export function Tray() {
  const prefs = useUi((state) => state.prefs)
  const tool = useUi((state) => state.tool)
  const presenting = useUi((state) => state.presenting)
  const surface = useDoc().pages[useUi((state) => state.page)]?.surface ?? 'white'
  const t = THEMES[surface]
  const markers = MARKER_COLOURS.includes(prefs.penColor) ? MARKER_COLOURS : [...MARKER_COLOURS, prefs.penColor]
  const pen = (color: Color) => {
    if (tool === 'pen' && prefs.penColor === color) { toggle(`pen-${color}`); return }
    setPrefs({ penColor: color })
    take('pen')
    ui.set({ popover: null })
  }
  return <div className="tray" data-ui role="toolbar" aria-label="Tools">
    <div className="tray-row">
      <History />
      <ToolButton tool="select" icon="select" label="Select and move" keys="V" />
      <ToolButton tool="hand" icon="hand" label="Move the board" keys="H" />
      <IconButton className="narrow-only" icon="fit" label="Show everything" keys="0" onClick={showAll} />
      <div className="markers">
        {markers.map((color) => {
          const name = COLOURS.find((c) => c.color === color)?.name ?? 'Own colour'
          // White ink on a white board still needs a marker that can be seen.
          return <Popover key={color} id={`pen-${color}`} label="Pen choices" button={<button type="button" className="marker-button" aria-label={`${name} pen`} title={`${name} pen (P)`} aria-pressed={tool === 'pen' && prefs.penColor === color} onClick={() => pen(color)}><Marker colour={color === 'ink' ? (t.dark ? '#e9edf0' : '#16202b') : paint(color, t)} /></button>}>
            <h3>Pen</h3>
            <Sizes value={prefs.penSize} sizes={[2, 3, 5, 9, 16]} onPick={(penSize) => setPrefs({ penSize })} />
            <Swatches label="Pen colour" value={prefs.penColor} onPick={(penColor) => { setPrefs({ penColor }); ui.set({ popover: `pen-${penColor}` }) }} />
            <Switch label="Tidy up drawn shapes" on={prefs.tidy} onChange={(tidy) => setPrefs({ tidy })} />
          </Popover>
        })}
        <Popover id="highlighter" label="Highlighter choices" button={<button type="button" className="marker-button" aria-label="Highlighter" title="Highlighter (I)" aria-pressed={tool === 'highlighter'} onClick={() => take('highlighter', 'highlighter')}><Marker flat colour={prefs.highlighterColor} /></button>}>
          <h3>Highlighter</h3>
          <Sizes value={prefs.highlighterSize} sizes={[14, 26, 44]} onPick={(highlighterSize) => setPrefs({ highlighterSize })} />
          <div className="swatches">{[['Yellow', '#ffd21f'], ['Green', '#6fdc5a'], ['Pink', '#ff7eb6'], ['Blue', '#57b8ff'], ['Orange', '#ff9d3c']].map(([name, color]) => <button key={color} type="button" className="swatch" style={{ background: color }} aria-label={name} title={name} aria-pressed={prefs.highlighterColor === color} onClick={() => setPrefs({ highlighterColor: color })} />)}</div>
        </Popover>
        <Popover id="eraser" label="Eraser choices" button={<button type="button" className="marker-button" aria-label="Eraser" title="Eraser (E)" aria-pressed={tool === 'eraser'} onClick={() => take('eraser', 'eraser')}><Eraser /></button>}>
          <h3>Eraser</h3>
          <Choice label="What to erase" value={prefs.eraser} onPick={(eraser) => setPrefs({ eraser })} options={[{ value: 'object', label: 'Whole objects' }, { value: 'part', label: 'Parts of ink' }]} />
          <button type="button" className="button" onClick={clearPage}><Icon name="clear" size={18} />Clear this page</button>
        </Popover>
      </div>
      <ToolButton tool="shape" icon="shape" label="Shapes" keys="S">
        <h3>Shapes</h3>
        <div className="shape-grid">{SHAPES.map((shape) => <button key={shape} type="button" aria-label={shape} title={shape} aria-pressed={prefs.shape === shape} onClick={() => setPrefs({ shape })}><svg viewBox="-3 -3 42 34" width="42" height="34"><path d={shapePath(shape, 36, 28)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg></button>)}</div>
        <Sizes value={prefs.lineSize} onPick={(lineSize) => setPrefs({ lineSize })} />
        <h4>Outline</h4><Swatches label="Outline colour" value={prefs.shapeColor} onPick={(shapeColor) => setPrefs({ shapeColor })} />
        <h4>Fill</h4><Swatches label="Fill colour" none value={prefs.fill} onPick={(fill) => setPrefs({ fill })} />
      </ToolButton>
      <ToolButton tool="line" icon="line" label="Lines and arrows" keys="L">
        <h3>Lines and arrows</h3>
        <Choice label="Arrow heads" value={prefs.heads} onPick={(heads) => setPrefs({ heads })} options={[{ value: 'none', label: 'Line' }, { value: 'end', label: 'Arrow' }, { value: 'both', label: 'Two heads' }]} />
        <Choice label="Line style" value={prefs.dash} onPick={(dash) => setPrefs({ dash })} options={DASHES.map((dash) => ({ value: dash, label: dash[0].toUpperCase() + dash.slice(1) }))} />
        <Sizes value={prefs.lineSize} onPick={(lineSize) => setPrefs({ lineSize })} />
        <Swatches label="Line colour" value={prefs.shapeColor} onPick={(shapeColor) => setPrefs({ shapeColor })} />
        <p className="hint">Start or end on an object to join the line to it.</p>
      </ToolButton>
      <ToolButton tool="text" icon="text" label="Text" keys="T" />
      <ToolButton tool="note" icon="note" label="Sticky note" keys="N">
        <h3>Sticky note</h3><Swatches papers label="Paper colour" value={prefs.paper} onPick={(paper) => setPrefs({ paper })} />
      </ToolButton>
      <ToolButton tool="laser" icon="laser" label="Laser pointer" keys="K" />
      {!presenting && <><Insert /><ClassTools /></>}
    </div>
  </div>
}
function History() {
  useDoc()
  return <>
    <IconButton icon="undo" label="Undo" keys="Ctrl+Z" disabled={!board.canUndo} onClick={() => { board.undo(); tidyUi() }} />
    <IconButton icon="redo" label="Redo" keys="Ctrl+Y" disabled={!board.canRedo} onClick={() => { board.redo(); tidyUi() }} />
  </>
}

const insertData = (kind: DataKind) => {
  const fields = { type: 'data' as const, kind, src: DATA_HELP[kind].start, title: '', pointers: '', marks: [] }
  insert({ ...fields, ...dataBox(fields, THEMES[currentPage().surface]) })
  ui.set({ panel: 'edit' })
}
const insertCode = (code: string, title: string) => { insert({ type: 'code', code, title, showCode: true, w: 1000, h: 480 }); ui.set({ panel: 'edit' }) }

function Insert() {
  const item = (icon: IconName, label: string, run: () => void) => <button type="button" className="tile" onClick={() => { ui.set({ popover: null }); run() }}><Icon name={icon} /><span>{label}</span></button>
  return <Popover id="insert" wide label="Insert" button={<button type="button" className="icon-button labelled" aria-pressed={useUi((state) => state.popover) === 'insert'} onClick={() => toggle('insert')}><Icon name="insert" />Insert</button>}>
    <div className="tiles">
      {item('picture', 'Picture', () => { void chooseFile('image/*', true).then((files) => openFiles(files)) })}
      {item('pdf', 'PDF', () => { void chooseFile('application/pdf,.pdf').then((files) => openFiles(files)) })}
      {item('question', 'Question', () => { insert({ type: 'quiz', prompt: '', answer: '', hint: '', w: 420, h: 220 }); ui.set({ panel: 'edit' }) })}
      {item('plot', 'Function graph', () => { insert({ type: 'plot', src: 'y = x^2', x0: -6, x1: 6, y0: -4, y1: 8, w: 520, h: 400 }); ui.set({ panel: 'edit' }) })}
      {item('code', 'Program', () => insertCode('const list = [3, 1, 2]\nlet total = 0\n\nfor (let i = 0; i < list.length; i++) {\n  total += list[i]\n}\nconsole.log(total)', 'Program'))}
    </div>
    <h3>Example program to step through</h3>
    <div className="chips">{SAMPLES.map((sample) => <button key={sample.title} type="button" onClick={() => insertCode(sample.code, sample.title)}>{sample.title}</button>)}</div>
    <h3>Data structure</h3>
    <div className="chips">{DATA_KINDS.map((kind) => <button key={kind} type="button" onClick={() => insertData(kind)}>{DATA_HELP[kind].name}</button>)}</div>
    <h3>Layout</h3>
    <div className="chips">{TEMPLATES.map((template) => <button key={template.name} type="button" onClick={() => {
      const els = template.make()
      const box = boundsOfAll(els, Object.fromEntries(els.map((el) => [el.id, el])))!
      const at = freeSpot(box.w, box.h)
      const copies = cloneEls(els, currentPage().id, topZ(board.doc, currentPage().id), at.x - box.x, at.y - box.y)
      addEls(copies)
      if (board.doc.els[copies[0].id]) showBox({ ...at, w: box.w, h: box.h })
    }}>{template.name}</button>)}</div>
    <h3>Stamp</h3>
    <div className="chips stamps">{[...'⭐✅❌👍❓💡🎉🔥'].map((stamp) => <button key={stamp} type="button" aria-label={`Stamp ${stamp}`} onClick={() => insert({ type: 'text', text: stamp, color: 'ink', font: 80, align: 'left', w: 112, h: 102 })}>{stamp}</button>)}</div>
  </Popover>
}

function ClassTools() {
  const state = useUi((s) => s)
  const flip = (key: 'spotlight' | 'curtain' | 'ruler' | 'protractor' | 'timer') => () => ui.set({ [key]: !state[key], popover: null })
  const item = (icon: IconName, label: string, on: boolean, run: () => void) => <button type="button" className="tile" aria-pressed={on} onClick={run}><Icon name={icon} /><span>{label}</span></button>
  return <Popover id="class" wide label="Class tools" button={<button type="button" className="icon-button labelled" aria-pressed={state.popover === 'class'} onClick={() => toggle('class')}><Icon name="tools" />Class tools</button>}>
    <div className="tiles">
      {item('timer', 'Timer', state.timer, flip('timer'))}
      {item('picker', 'Pick a name', false, () => ui.set({ panel: 'picker', popover: null }))}
      {item('spotlight', 'Spotlight', state.spotlight, flip('spotlight'))}
      {item('curtain', 'Cover the board', state.curtain, flip('curtain'))}
      {item('ruler', 'Ruler', state.ruler, flip('ruler'))}
      {item('protractor', 'Protractor', state.protractor, flip('protractor'))}
      {item('replay', 'Draw page again', false, () => { ui.set({ popover: null }); startReplay() })}
      {item('record', state.recording ? 'Stop recording' : 'Record lesson', state.recording, () => { ui.set({ popover: null }); if (state.recording) stopRecording(); else void startRecording() })}
    </div>
    <Switch label="Snap to the grid" on={state.prefs.snap} onChange={(snap) => setPrefs({ snap })} />
  </Popover>
}
