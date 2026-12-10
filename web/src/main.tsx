import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { installErrorHandlers } from './data/errors'
import { App } from './ui/App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import './styles.css'

registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    // A home-screen app usually resumes instead of relaunching, so the browser rarely looks for a new version on
    // its own. Check every time the app comes back to the foreground; autoUpdate then reloads into the new build.
    if (!registration) return
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {})
    })
  },
})
installErrorHandlers()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
