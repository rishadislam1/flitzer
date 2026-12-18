import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installErrorReporting } from './errors'
import { applyTheme } from './features/theme/useTheme'
import './index.css'
import { useUiStore } from './store/ui'

installErrorReporting()
// Before the first paint, so there is no flash of the wrong theme.
applyTheme(useUiStore.getState().theme)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
