/** Keyboard shortcuts as data, such as "mod+shift+l". "mod" is Ctrl, or Cmd on macOS. */
export const isMac = () => navigator.platform.toLowerCase().includes('mac')

export function matchesShortcut(event: KeyboardEvent, shortcut: string, mac = isMac()): boolean {
  const parts = shortcut.split('+')
  const key = parts.pop()!
  const wants = (name: string) => parts.includes(name)
  const ctrl = wants('ctrl') || (wants('mod') && !mac)
  const meta = wants('mod') && mac
  return (
    event.key.toLowerCase() === key &&
    event.ctrlKey === ctrl &&
    event.metaKey === meta &&
    event.shiftKey === wants('shift') &&
    event.altKey === wants('alt')
  )
}

export function formatShortcut(shortcut: string, mac = isMac()): string {
  const names: Record<string, string> = {
    mod: mac ? '⌘' : 'Ctrl',
    ctrl: 'Ctrl',
    shift: 'Shift',
    alt: mac ? '⌥' : 'Alt',
    enter: 'Enter',
    tab: 'Tab',
  }
  return shortcut
    .split('+')
    .map((part) => names[part] ?? part.toUpperCase())
    .join('+')
}
