import { describe, expect, it } from 'vitest'
import { COMMANDS } from './commands'
import { formatShortcut, matchesShortcut } from './shortcuts'

const press = (key: string, init: Partial<KeyboardEvent> = {}) =>
  ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  }) as KeyboardEvent

describe('shortcuts', () => {
  it('maps "mod" to Ctrl, or Cmd on macOS', () => {
    expect(matchesShortcut(press('k', { ctrlKey: true }), 'mod+k', false)).toBe(true)
    expect(matchesShortcut(press('k', { metaKey: true }), 'mod+k', true)).toBe(true)
    expect(matchesShortcut(press('k', { ctrlKey: true }), 'mod+k', true)).toBe(false)
  })

  it('requires the exact modifiers', () => {
    const shifted = press('L', { ctrlKey: true, shiftKey: true })
    expect(matchesShortcut(shifted, 'mod+shift+l', false)).toBe(true)
    expect(matchesShortcut(shifted, 'mod+l', false)).toBe(false)
    expect(matchesShortcut(press('k'), 'mod+k', false)).toBe(false)
  })

  it('formats for each platform', () => {
    expect(formatShortcut('mod+shift+l', false)).toBe('Ctrl+Shift+L')
    expect(formatShortcut('mod+k', true)).toBe('⌘+K')
  })

  it('has unique command ids and shortcuts', () => {
    const shortcuts = COMMANDS.flatMap((command) => command.shortcut ?? [])
    expect(new Set(shortcuts).size).toBe(shortcuts.length)
    expect(new Set(COMMANDS.map((command) => command.id)).size).toBe(COMMANDS.length)
  })
})
