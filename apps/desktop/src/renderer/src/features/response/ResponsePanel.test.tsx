// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExecutionResult, FlitzerApi, HttpError } from '@flitzer/contracts'
import { response } from '@/test-fixtures'
import type { Execution } from '@/store/execution'
import { formatSize, formatTime } from './format'
import { ResponsePanel } from './ResponsePanel'

// Monaco needs a real browser; the end-to-end tests cover it.
vi.mock('@/components/editor/LazyCodeEditor', () => ({
  LazyCodeEditor: ({ value, language }: { value: string; language: string }) => (
    <pre data-testid="editor" data-language={language}>
      {value}
    </pre>
  ),
}))

const clear = vi.fn(async () => ({ ok: true, data: undefined }))
beforeEach(() => {
  window.flitzer = {
    cookies: {
      list: async () => ({
        ok: true,
        data: [{ name: 'jar', value: '1', domain: 'api.test', path: '/' }],
      }),
      clear,
    },
  } as unknown as FlitzerApi
})
afterEach(cleanup)

const onCancel = vi.fn()
const onRetry = vi.fn()
const show = (execution?: Execution) =>
  render(<ResponsePanel execution={execution} onCancel={onCancel} onRetry={onRetry} />)
const done = (result: ExecutionResult): Execution => ({
  status: 'done',
  executionId: crypto.randomUUID(),
  result,
})
const failed = (code: HttpError['code']) =>
  done({ status: 'failed', error: { code, message: 'Nope', phase: null, cause: 'E_X' } })
const view = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const tab = (name: RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }))

describe('ResponsePanel states', () => {
  it('is empty before anything is sent', () => {
    show()
    expect(screen.getByText('No response yet')).toBeDefined()
  })

  it('shows loading with a way to cancel', () => {
    show({ status: 'loading', executionId: '1' })
    expect(screen.getByRole('status').textContent).toContain('Waiting')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('shows a classified error that can be retried', () => {
    show(failed('DNS'))
    expect(screen.getByRole('alert').textContent).toContain('Could not find the server')
    expect(screen.getByRole('alert').textContent).toContain('Nope · E_X')
    fireEvent.click(screen.getByText('Try again'))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('treats cancellation as a choice, not an error', () => {
    show(failed('CANCELLED'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Request cancelled')).toBeDefined()
  })
})

describe('completed response', () => {
  it('shows status, time, size and formatted JSON', () => {
    show(done({ status: 'completed', response: response({ status: 404, statusText: 'No' }) }))
    for (const text of ['404 No', '12 ms', '2.0 KB']) expect(screen.getByText(text)).toBeDefined()
    expect(screen.getByTestId('editor').textContent).toContain('"id": 12345678901234567890')
  })

  it('offers a tree and the untouched raw text', () => {
    show(done({ status: 'completed', response: response() }))
    view('Tree')
    expect(screen.getByText('12345678901234567890')).toBeDefined()
    view('Raw')
    expect(screen.getByText(response().body.preview)).toBeDefined()
  })

  it('previews HTML in a sandbox that allows nothing', () => {
    const page = response({
      headers: [['content-type', 'text/html']],
      body: { ...response().body, preview: '<h1>Hi</h1>' },
    })
    show(done({ status: 'completed', response: page }))
    expect(screen.queryByRole('radio', { name: 'Tree' })).toBeNull()
    view('Preview')
    expect(screen.getByTitle('HTML preview').getAttribute('sandbox')).toBe('')
  })

  it('lists headers and cookies, and clears the jar', async () => {
    const headers: [string, string][] = [['set-cookie', 'session=abc; Path=/']]
    show(done({ status: 'completed', response: response({ headers }) }))
    tab(/Headers \(1\)/)
    expect(screen.getByText('set-cookie')).toBeDefined()
    tab(/Cookies \(1\)/)
    expect(screen.getByText('session')).toBeDefined()
    fireEvent.click(await screen.findByRole('button', { name: 'Clear cookies' }))
    expect(await screen.findByText('The jar is empty.')).toBeDefined()
    expect(clear).toHaveBeenCalledOnce()
  })

  it('warns about an untrusted certificate and a truncated preview', () => {
    const tls = {
      protocol: 'TLSv1.3',
      cipher: 'x',
      authorized: false,
      authorizationError: 'SELF_SIGNED',
      subject: 'localhost',
      issuer: 'localhost',
      validFrom: '',
      validTo: '',
    }
    const body = { ...response().body, previewTruncated: true, sizeBytes: 3 * 1024 * 1024 }
    show(done({ status: 'completed', response: response({ tls, body }) }))
    expect(screen.getByRole('alert').textContent).toContain('SELF_SIGNED')
    expect(screen.getByText(/Showing the first 1.0 MB of 3.0 MB/)).toBeDefined()
  })

  it('formats sizes and times', () => {
    expect([formatSize(5), formatSize(1536), formatSize(3 * 1024 * 1024)]).toEqual([
      '5 B',
      '1.5 KB',
      '3.0 MB',
    ])
    expect([formatTime(12.4), formatTime(1500)]).toEqual(['12 ms', '1.50 s'])
  })
})
