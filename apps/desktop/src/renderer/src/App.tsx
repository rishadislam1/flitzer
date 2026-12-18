import { useEffect, useState } from 'react'
import type { AppInfo } from '@apiforge/contracts'

type State =
  { status: 'loading' } | { status: 'ready'; info: AppInfo } | { status: 'error'; message: string }

export default function App() {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    let active = true
    window.forge.app
      .getInfo()
      .then((result) => {
        if (!active) return
        setState(
          result.ok
            ? { status: 'ready', info: result.data }
            : { status: 'error', message: result.error.message },
        )
      })
      .catch(() => {
        if (active) setState({ status: 'error', message: 'The desktop process did not respond' })
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <main className="shell">
      <h1>APIForge</h1>
      {state.status === 'loading' && <p role="status">Starting…</p>}
      {state.status === 'error' && <p role="alert">{state.message}</p>}
      {state.status === 'ready' && (
        <dl aria-label="Application information">
          <dt>Version</dt>
          <dd>{state.info.version}</dd>
          <dt>Environment</dt>
          <dd>{state.info.environment}</dd>
          <dt>Platform</dt>
          <dd>{state.info.platform}</dd>
          <dt>Electron</dt>
          <dd>{state.info.versions.electron}</dd>
          <dt>Chromium</dt>
          <dd>{state.info.versions.chrome}</dd>
          <dt>Node.js</dt>
          <dd>{state.info.versions.node}</dd>
        </dl>
      )}
    </main>
  )
}
