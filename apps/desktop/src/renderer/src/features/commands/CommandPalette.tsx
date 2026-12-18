import { Command as Cmdk } from 'cmdk'
import { useEffect, useRef } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { useUiStore } from '@/store/ui'
import { COMMANDS, type Command } from './commands'
import { formatShortcut } from './shortcuts'

/** Uses the native dialog element: it traps focus without injecting styles. */
export function CommandPalette() {
  const open = useUiStore((state) => state.paletteOpen)
  const setOpen = useUiStore((state) => state.setPaletteOpen)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (open) dialog.current?.showModal?.()
    else dialog.current?.close?.()
  }, [open])

  const run = (command: Command) => {
    // Close first, so the dialog has returned focus before the command moves it.
    dialog.current?.close?.()
    setOpen(false)
    command.run()
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Command palette"
      onClose={() => setOpen(false)}
      onClick={(event) => event.target === event.currentTarget && setOpen(false)}
      className="mx-auto mt-[12vh] w-[32rem] max-w-[90vw] rounded-xl border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/50"
    >
      {open && (
        <Cmdk label="Commands" loop>
          <Cmdk.Input
            autoFocus
            placeholder="Type a command…"
            className="w-full border-b bg-transparent px-4 py-3 outline-none"
          />
          <Cmdk.List className="max-h-96 overflow-auto p-1.5">
            <Cmdk.Empty className="p-4 text-center text-muted">No matching command</Cmdk.Empty>
            {COMMANDS.filter((command) => command.id !== 'palette.open').map((command) => (
              <Cmdk.Item
                key={command.id}
                value={command.title}
                onSelect={() => run(command)}
                className="flex cursor-pointer items-center justify-between rounded-md px-3 py-2 data-[selected=true]:bg-elevated"
              >
                {command.title}
                {command.shortcut && <Kbd>{formatShortcut(command.shortcut)}</Kbd>}
              </Cmdk.Item>
            ))}
          </Cmdk.List>
        </Cmdk>
      )}
    </dialog>
  )
}
