import { DATA_HELP, parsePointers } from '../draw/data.tsx'
import { formula } from '../lang/formula.ts'
import { player } from '../lang/player.ts'
import { SAMPLES } from '../lang/samples.ts'
import { usePlayer } from '../canvas/Board.tsx'
import { DATA_KINDS, type CodeEl, type DataEl, type DataKind, type El, type PlotEl, type QuizEl } from '../model/types.ts'
import { edit } from './actions.ts'
import { CodeField } from './CodeField.tsx'
import { Choice, Drawer, Switch } from './parts.tsx'
import { say, ui, useDoc, useUi } from './state.ts'
import { useEffect, useState } from 'react'

const change = <T extends El>(el: T, patch: Partial<T>, key = 'edit') => edit((each) => ({ ...each, ...patch }) as El, `type:${key}:${el.id}`, [el])
const TITLES: Partial<Record<El['type'], string>> = { data: 'Data structure', code: 'Program', plot: 'Function graph', quiz: 'Question' }

export function EditPanel() {
  const doc = useDoc()
  const selected = useUi((state) => state.selected)
  const el = selected.length === 1 ? doc.els[selected[0]] : undefined
  const title = el && !el.locked && TITLES[el.type]
  if (!el || !title) return null
  return <Drawer title={title} onClose={() => ui.set({ panel: null })}>
    {el.type === 'data' && <DataFields key={el.id} el={el} />}
    {el.type === 'code' && <CodeFields key={el.id} el={el} />}
    {el.type === 'plot' && <PlotFields key={el.id} el={el} />}
    {el.type === 'quiz' && <QuizFields key={el.id} el={el} />}
  </Drawer>
}

function DataFields({ el }: { el: DataEl }) {
  const help = DATA_HELP[el.kind]
  const pointed = !['stack', 'table', 'map', 'trie'].includes(el.kind)
  const cells = ['array', 'queue', 'list', 'heap'].includes(el.kind)
  const wrong = el.pointers.split(/[,\n]/).filter((part) => part.trim()).length !== parsePointers(el.pointers).length
  return <>
    <label className="field">Kind<select value={el.kind} onChange={(e) => {
      const kind = e.target.value as DataKind
      // Keep what was typed unless it is still the example of the old kind.
      change(el, { kind, marks: [], src: el.src === help.start || !el.src.trim() ? DATA_HELP[kind].start : el.src }, 'kind')
    }}>{DATA_KINDS.map((kind) => <option key={kind} value={kind}>{DATA_HELP[kind].name}</option>)}</select></label>
    <label className="field">Title<input value={el.title} maxLength={120} onChange={(e) => change(el, { title: e.target.value }, 'title')} /></label>
    <label className="field">Contents<textarea rows={6} value={el.src} maxLength={4000} spellCheck={false} onChange={(e) => change(el, { src: e.target.value })} /><small>{help.hint}</small></label>
    {pointed && <label className="field">Pointers<input value={el.pointers} maxLength={400} spellCheck={false} placeholder={cells ? 'i=0, j=3' : 'start=A'} onChange={(e) => change(el, { pointers: e.target.value }, 'pointers')} /><small>{wrong ? 'Write each pointer as name=place, with commas between them.' : cells && el.kind !== 'list' ? 'A range such as window=1..3 is drawn as a bracket.' : 'Use the text of the item it points to.'}</small></label>}
    <p className="hint">With this selected on the board, tap a cell to highlight it.</p>
    {el.marks.length > 0 && <button type="button" className="button" onClick={() => change(el, { marks: [] }, 'marks')}>Clear highlights</button>}
  </>
}

function CodeFields({ el }: { el: CodeEl }) {
  usePlayer()
  const run = player.get(el)
  const failed = run?.run.error
  return <>
    <label className="field">Title<input value={el.title} maxLength={120} onChange={(e) => change(el, { title: e.target.value }, 'title')} /></label>
    <label className="field">Start from an example<select value="" onChange={(e) => { const sample = SAMPLES[Number(e.target.value)]; change(el, { code: sample.code, title: sample.title }, 'sample'); say('Example loaded. Undo brings your program back.') }}>
      <option value="" disabled>Choose an example</option>
      {[...Map.groupBy(SAMPLES, (sample) => sample.topic)].map(([topic, list]) => <optgroup key={topic} label={topic}>{list.map((sample) => <option key={sample.title} value={SAMPLES.indexOf(sample)}>{sample.title}</option>)}</optgroup>)}
    </select></label>
    <CodeField value={el.code} onChange={(code) => change(el, { code }, 'code')} errorLine={failed?.line} />
    {failed && <p className="problem" role="alert">Line {failed.line}: {failed.message}</p>}
    <div className="row"><button type="button" className="button primary" onClick={() => player.start(el)}>Run from the start</button><button type="button" className="button" onClick={() => player.toggle(el)}>{run?.playing ? 'Pause' : 'Play'}</button></div>
    <h3>Playing speed</h3>
    <Choice label="Playing speed" value={player.speed} onPick={(speed) => player.setSpeed(speed)} options={['Slow', 'Normal', 'Fast', 'Fastest'].map((label, value) => ({ label, value }))} />
    <Switch label="Show the code next to the picture" on={el.showCode} onChange={(showCode) => change(el, { showCode }, 'show')} />
    {run && run.run.output.length > 0 && <><h3>Printed</h3><pre className="output">{run.run.output.slice(0, run.run.steps[run.step]?.printed ?? run.run.output.length).join('\n')}</pre></>}
    <p className="hint">Programs are written in JavaScript. They run only here on the board and cannot reach the internet or your files.</p>
  </>
}

/** Keeps half-typed numbers such as "-" in the field and saves only complete ones. */
function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText((now) => (Number(now) === value ? now : String(value))) }, [value])
  return <label className="field">{label}<input inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value.trim() && Number.isFinite(n)) onChange(n) }} onBlur={() => setText(String(value))} /></label>
}
function PlotFields({ el }: { el: PlotEl }) {
  const problems = el.src.split('\n').filter((line) => line.trim()).slice(0, 8).flatMap((line) => { const result = formula(line); return result.ok ? [] : [`${line.trim()}: ${result.message}`] })
  const range = (patch: Partial<PlotEl>) => {
    const next = { ...el, ...patch }
    if (next.x1 > next.x0 && next.y1 > next.y0) change(el, patch, 'range')
  }
  return <>
    <label className="field">Formulas, one per line<textarea rows={5} value={el.src} maxLength={1000} spellCheck={false} onChange={(e) => change(el, { src: e.target.value })} /><small>For example 2x + 1, x^2, sin(x), sqrt(x), |x|</small></label>
    {problems.map((problem) => <p key={problem} className="problem" role="alert">{problem}</p>)}
    <div className="pair"><NumberField label="x from" value={el.x0} onChange={(x0) => range({ x0 })} /><NumberField label="x to" value={el.x1} onChange={(x1) => range({ x1 })} /><NumberField label="y from" value={el.y0} onChange={(y0) => range({ y0 })} /><NumberField label="y to" value={el.y1} onChange={(y1) => range({ y1 })} /></div>
  </>
}
function QuizFields({ el }: { el: QuizEl }) {
  return <>
    <label className="field">Question<textarea rows={4} value={el.prompt} maxLength={2000} onChange={(e) => change(el, { prompt: e.target.value }, 'prompt')} /></label>
    <label className="field">Answer<input value={el.answer} maxLength={500} onChange={(e) => change(el, { answer: e.target.value }, 'answer')} /><small>For several right answers, put | between them.</small></label>
    <label className="field">Hint<textarea rows={2} value={el.hint} maxLength={1000} onChange={(e) => change(el, { hint: e.target.value }, 'hint')} /></label>
    <p className="hint">The answer stays hidden on the board, but it is part of the board file and link.</p>
  </>
}
