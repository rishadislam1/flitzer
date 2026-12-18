// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useLibrary } from '@/store/library'
import { useUiStore } from '@/store/ui'
import { CollectionExplorer } from './CollectionExplorer'

const node = (id: string, parentId: string | null, name: string) => ({
  id,
  parentId,
  name,
  position: 0,
  ...(parentId
    ? { kind: 'request' as const, method: 'GET' as const }
    : { kind: 'collection' as const, method: null }),
})

describe('collection explorer', () => {
  beforeEach(() => useUiStore.setState({ expanded: [] }))
  afterEach(cleanup)

  it('shows loading, failure and empty states', () => {
    useLibrary.setState({ status: 'loading', nodes: [] })
    render(<CollectionExplorer />)
    expect(screen.getByText('Loading collections…')).toBeDefined()
    cleanup()
    useLibrary.setState({ status: 'error', message: 'Disk unreadable' })
    render(<CollectionExplorer />)
    expect(screen.getByText('Disk unreadable')).toBeDefined()
    cleanup()
    useLibrary.setState({ status: 'ready' })
    render(<CollectionExplorer />)
    expect(screen.getByText('No collections yet')).toBeDefined()
  })

  it('opens and closes a collection', () => {
    useLibrary.setState({
      status: 'ready',
      nodes: [node('c', null, 'Shop'), node('r', 'c', 'List users')],
    })
    render(<CollectionExplorer />)
    expect(screen.queryByText('List users')).toBeNull()
    const shop = screen.getByRole('button', { name: 'Shop' })
    fireEvent.click(shop)
    expect(screen.getByText('List users')).toBeDefined()
    expect(shop.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(shop)
    expect(screen.queryByText('List users')).toBeNull()
  })
})
