import { useRef } from 'react'
import { codeTokens } from '../draw/elements.tsx'

/** A plain text field over a coloured copy of the same text. It keeps every built-in editing feature of the browser. */
export function CodeField({ value, onChange, errorLine }: { value: string; onChange: (value: string) => void; errorLine?: number }) {
  const back = useRef<HTMLPreElement>(null)
  const lines = value.split('\n')
  return <div className="code-field">
    <pre ref={back} aria-hidden="true">{lines.map((line, i) => <div key={i} className={i + 1 === errorLine ? 'bad' : undefined}><span className="number">{i + 1}</span>{codeTokens(line).map((token, k) => <span key={k} className={`code-${token.kind}`}>{token.text}</span>)}{'\n'}</div>)}</pre>
    <textarea aria-label="Program" value={value} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" maxLength={20_000}
      onChange={(e) => onChange(e.target.value)}
      onScroll={(e) => { back.current!.scrollTop = e.currentTarget.scrollTop; back.current!.scrollLeft = e.currentTarget.scrollLeft }}
      onKeyDown={(e) => {
        const field = e.currentTarget
        const { selectionStart: start, selectionEnd: end } = field
        const put = (text: string) => { e.preventDefault(); field.setRangeText(text, start, end, 'end'); onChange(field.value) }
        // Escape first, then Tab, leaves the field, so keyboard users are never stuck in it.
        if (e.key === 'Escape') field.dataset.leave = 'yes'
        else if (e.key === 'Tab' && !e.shiftKey && !field.dataset.leave) put('  ')
        else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          const line = value.slice(value.lastIndexOf('\n', start - 1) + 1, start)
          put(`\n${/^\s*/.exec(line)![0]}${/[{([]\s*$/.test(line) ? '  ' : ''}`)
        } else if (e.key !== 'Shift') delete field.dataset.leave
      }} />
  </div>
}
