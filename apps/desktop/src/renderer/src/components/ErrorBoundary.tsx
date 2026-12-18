import { Component, type ReactNode } from 'react'
import { reportError } from '../errors'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    reportError(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="flex h-full flex-col items-center justify-center gap-3" role="alert">
        <h1>Something went wrong</h1>
        <button
          type="button"
          className="rounded-md border px-3 py-1"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </main>
    )
  }
}
