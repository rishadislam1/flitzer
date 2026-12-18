// @vitest-environment jsdom
import './test-setup'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FlitzerApi } from '@flitzer/contracts'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useUiStore } from './store/ui'
import { useWorkspaceStore } from './store/workspace'

const info = {
  name: 'Flitzer',
  version: '9.9.9',
  environment: 'production' as const,
  platform: 'win32',
  versions: { electron: '1', chrome: '2', node: '3' },
}

function stubFlitzer(getInfo: FlitzerApi['app']['getInfo']) {
  const reportError = vi.fn(async () => ({ ok: true as const, data: undefined }))
  const http = {
    onProgress: () => () => {},
    execute: () => new Promise(() => {}),
    cancel: async () => ({ ok: true, data: { cancelled: true } }),
  }
  const scripts = { cancel: async () => ({ ok: true, data: undefined }) }
  const connections = { onEvents: () => () => {} }
  window.flitzer = {
    app: { getInfo, reportError },
    http,
    scripts,
    connections,
  } as unknown as FlitzerApi
  return reportError
}

const press = (key: string, init: KeyboardEventInit = { ctrlKey: true }) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ...init }))
  })

beforeEach(() => {
  useWorkspaceStore.setState({ tabs: [], activeTabId: undefined })
  useUiStore.setState({ theme: 'light', sidebarOpen: true, paletteOpen: false })
  stubFlitzer(async () => ({ ok: true, data: info }))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('application shell', () => {
  it('shows the empty workspace and the application version', async () => {
    render(<App />)
    expect(screen.getByText('Send your first request')).toBeDefined()
    expect(await screen.findByText(/Flitzer 9\.9\.9/)).toBeDefined()
  })

  it('shows the error returned by the main process', async () => {
    stubFlitzer(async () => ({ ok: false, error: { code: 'INTERNAL', message: 'Nope' } }))
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toBe('Nope')
  })

  it('opens, edits, sends and closes a request with the keyboard', async () => {
    render(<App />)
    press('t')
    fireEvent.change(screen.getByLabelText('Request URL'), {
      target: { value: 'https://example.test/users' },
    })
    expect(screen.getByRole('tab', { name: /example\.test/ })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Waiting for the response…')).toBeDefined()
    // A tab with typed content asks before it is closed.
    press('w')
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('Send your first request')).toBeDefined()
  })

  it('counts enabled headers on the Headers tab', () => {
    render(<App />)
    press('t')
    const id = useWorkspaceStore.getState().activeTabId!
    act(() => useWorkspaceStore.getState().updateTab(id, { section: 'headers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add header' }))
    fireEvent.change(screen.getByLabelText('header 1 name'), { target: { value: 'Accept' } })
    expect(screen.getByRole('tab', { name: /Headers\s*1/ })).toBeDefined()
    fireEvent.click(screen.getByLabelText('Enable header 1'))
    expect(screen.getByRole('tab', { name: 'Headers' })).toBeDefined()
  })

  it('toggles the sidebar and theme', () => {
    render(<App />)
    press('b')
    expect(screen.queryByRole('complementary')).toBeNull()
    press('L', { ctrlKey: true, shiftKey: true })
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('runs a command from the palette', () => {
    render(<App />)
    press('k')
    fireEvent.click(screen.getByRole('option', { name: /New request/ }))
    expect(useWorkspaceStore.getState().tabs).toHaveLength(1)
    expect(useUiStore.getState().paletteOpen).toBe(false)
  })
})

describe('ErrorBoundary', () => {
  it('replaces a crashed tree and reports the error', () => {
    const reportError = stubFlitzer(vi.fn())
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
