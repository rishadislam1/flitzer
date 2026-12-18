import { useEffect } from 'react'
import { useUiStore } from '@/store/ui'
import { COMMANDS } from './commands'
import { matchesShortcut } from './shortcuts'

export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = COMMANDS.find(
        (item) => item.shortcut && matchesShortcut(event, item.shortcut),
      )
      if (!command) return
      // The open palette owns the keyboard, apart from the shortcut that closes it.
      if (useUiStore.getState().paletteOpen && command.id !== 'palette.open') return
      event.preventDefault()
      if (!event.repeat) command.run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
