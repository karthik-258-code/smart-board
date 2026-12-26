import '@fontsource-variable/atkinson-hyperlegible-mono/wght.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { forgetWidths } from './draw/text.ts'
import { MONO, SANS } from './draw/theme.ts'
import { start } from './io/session.ts'
import './styles.css'

const fonts = Promise.all([document.fonts.load(`400 20px ${SANS}`), document.fonts.load(`650 20px ${SANS}`), document.fonts.load(`400 20px ${MONO}`)])
// Text is measured with these fonts, so wait for them, but never leave somebody looking at a blank page.
await Promise.race([fonts, new Promise((done) => setTimeout(done, 1500))]).catch(() => undefined)
forgetWidths()
createRoot(document.getElementById('root')!).render(<App />)
// The board must have its real size before the first view of a page is chosen.
requestAnimationFrame(() => { void start() })

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) void navigator.serviceWorker.register('./sw.js').catch(() => undefined)
