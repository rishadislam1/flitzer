// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ForgeApi } from '@apiforge/contracts'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'

function stubForge(getInfo: ForgeApi['app']['getInfo']) {
  const reportError = vi.fn(async () => ({ ok: true as const, data: undefined }))
  window.forge = { app: { getInfo, reportError } }
  return reportError
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('App', () => {
  it('shows a loading state, then the application information', async () => {
    stubForge(async () => ({
      ok: true,
      data: {
        name: 'APIForge',
        version: '9.9.9',
        environment: 'production',
        platform: 'win32',
        versions: { electron: '1', chrome: '2', node: '3' },
      },
    }))
    render(<App />)
    expect(screen.getByRole('status')).toBeDefined()
    expect(await screen.findByText('9.9.9')).toBeDefined()
  })

  it('shows the error returned by the main process', async () => {
    stubForge(async () => ({ ok: false, error: { code: 'INTERNAL', message: 'Nope' } }))
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toBe('Nope')
  })
})

describe('ErrorBoundary', () => {
  it('replaces a crashed tree and reports the error', () => {
    const reportError = stubForge(vi.fn())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => {
      throw new Error('boom')
    }
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }))
  })
})
