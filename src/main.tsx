import '@fontsource-variable/figtree'
import '@fontsource-variable/unbounded'
import { createRoot } from 'react-dom/client'
import { language, t } from './text'
import { App } from './ui/App'
import './ui/style.css'

document.documentElement.lang = language
document.title = `Surco: ${t.tagline}`
createRoot(document.getElementById('root')!).render(<App />)
