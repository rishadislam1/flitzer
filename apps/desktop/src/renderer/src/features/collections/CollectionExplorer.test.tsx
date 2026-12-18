// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CollectionExplorer } from './CollectionExplorer'

afterEach(cleanup)

describe('CollectionExplorer', () => {
  it('shows the empty state by default', () => {
    render(<CollectionExplorer />)
    expect(screen.getByText('No collections yet')).toBeDefined()
  })

  it('shows loading and error states', () => {
    const retry = vi.fn()
    const { rerender } = render(<CollectionExplorer state={{ status: 'loading' }} />)
    expect(screen.getByRole('status')).toBeDefined()
    rerender(<CollectionExplorer state={{ status: 'error', message: 'Disk' }} onRetry={retry} />)
    fireEvent.click(screen.getByText('Try again'))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('expands folders in a tree', () => {
    render(
      <CollectionExplorer
        state={{
          status: 'ready',
          items: [
            {
              id: 'f',
              type: 'folder',
              name: 'Users',
              children: [{ id: 'r', type: 'request', name: 'List users', method: 'GET' }],
            },
          ],
        }}
      />,
    )
    expect(screen.queryByText('List users')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Users' }))
    expect(screen.getByText('List users')).toBeDefined()
  })
})
