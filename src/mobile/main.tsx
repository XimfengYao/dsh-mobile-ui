import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'

function syncViewport(): void {
  const height = window.visualViewport?.height ?? window.innerHeight
  document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`)
}
window.visualViewport?.addEventListener('resize', syncViewport)
window.visualViewport?.addEventListener('scroll', syncViewport)
window.addEventListener('resize', syncViewport)
syncViewport()

createRoot(document.getElementById('root')!).render(<App />)
