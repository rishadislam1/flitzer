// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatSize } from './format'
import { ResponsePanel } from './ResponsePanel'

afterEach(cleanup)

describe('ResponsePanel', () => {
  it.each([
    ['idle', 'No response yet'],
    ['unavailable', 'Sending is not available yet'],
  ] as const)('shows the %s state', (status, text) => {
    render(<ResponsePanel state={{ status }} />)
    expect(screen.getByText(text)).toBeDefined()
  })

  it('shows loading', () => {
    render(<ResponsePanel state={{ status: 'loading' }} />)
    expect(screen.getByRole('status').textContent).toContain('Waiting')
  })

  it('shows an error that can be retried', () => {
    const retry = vi.fn()
    render(<ResponsePanel state={{ status: 'error', message: 'Refused' }} onRetry={retry} />)
    expect(screen.getByRole('alert').textContent).toContain('Refused')
    fireEvent.click(screen.getByText('Try again'))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('shows status, time, size and body', () => {
    render(
      <ResponsePanel
        state={{
          status: 'success',
          code: 404,
          statusText: 'Not Found',
          durationMs: 12,
          sizeBytes: 2048,
          body: 'missing',
        }}
      />,
    )
    for (const text of ['404 Not Found', '12 ms', '2.0 KB', 'missing']) {
      expect(screen.getByText(text)).toBeDefined()
    }
  })

  it('formats sizes', () => {
    expect([formatSize(5), formatSize(1536), formatSize(3 * 1024 * 1024)]).toEqual([
      '5 B',
      '1.5 KB',
      '3.0 MB',
    ])
  })
})
