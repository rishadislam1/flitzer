// @vitest-environment node
import { openStorage } from '@flitzer/storage'
import { describe, expect, it, vi } from 'vitest'
import { createNotifications } from './notifications'

const cipher = {
  encrypt: (text: string) => new TextEncoder().encode(text),
  decrypt: (data: Uint8Array) => new TextDecoder().decode(data),
}

const entry = (minute: number, userId = 'them', action = 'collection.updated') => ({
  at: `2026-01-01T10:0${minute}:00Z`,
  action,
  userId,
  userName: 'Sam',
  itemName: 'Shop',
})
const workspace = { id: 'w', name: 'Team' }

describe('team notifications', () => {
  it('announces only what others did after the first look', () => {
    const show = vi.fn()
    const inbox = createNotifications({ storage: openStorage(':memory:', cipher), show })
    expect(inbox.add('me', workspace, [entry(1)])).toBe(0)
    expect(inbox.add('me', workspace, [entry(3, 'me'), entry(2), entry(1)])).toBe(1)
    expect(inbox.add('me', workspace, [entry(3, 'me'), entry(2)])).toBe(0)
    expect(show).toHaveBeenCalledExactlyOnceWith('Team', 'Sam updated the collection “Shop”')
    expect(inbox.unread()).toBe(1)
    inbox.markRead()
    expect(inbox.unread()).toBe(0)
  })

  it('stays quiet when turned off', () => {
    const show = vi.fn()
    const inbox = createNotifications({ storage: openStorage(':memory:', cipher), show })
    inbox.configure({ enabled: true, desktop: false })
    inbox.add('me', workspace, [entry(1)])
    expect(inbox.add('me', workspace, [entry(2)])).toBe(1)
    inbox.configure({ enabled: false, desktop: true })
    expect(inbox.add('me', workspace, [entry(3)])).toBe(0)
    expect(show).not.toHaveBeenCalled()
  })
})
