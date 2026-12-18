import { Command } from 'lucide-react'
import { Group, Panel } from 'react-resizable-panels'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { CommandPalette } from '@/features/commands/CommandPalette'
import { useShortcuts } from '@/features/commands/useShortcuts'
import { DialogHost } from '@/features/dialogs/DialogHost'
import { EnvironmentSelector } from '@/features/environments/EnvironmentSelector'
import { ThemeSwitcher } from '@/features/theme/ThemeSwitcher'
import { useTheme } from '@/features/theme/useTheme'
import { useUiStore } from '@/store/ui'
import { ActivityBar } from './ActivityBar'
import { HeaderActions } from './HeaderActions'
import { ResizeHandle } from './ResizeHandle'
import { Sidebar } from './Sidebar'
import { StatusBar } from './StatusBar'
import { Workspace } from './Workspace'

export function AppShell() {
  useTheme()
  useShortcuts()
  const sidebarOpen = useUiStore((state) => state.sidebarOpen)
  const setPaletteOpen = useUiStore((state) => state.setPaletteOpen)

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between border-b bg-surface px-3">
        <h1 className="flex items-center gap-2 text-sm font-semibold">
          <img src={logo} alt="" className="size-6" />
          Flitzer
        </h1>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Command palette"
            onClick={() => setPaletteOpen(true)}
          >
            <Command />
          </Button>
          <EnvironmentSelector />
          <HeaderActions />
          <ThemeSwitcher />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <ActivityBar />
        <Group orientation="horizontal" className="min-w-0 flex-1">
          {sidebarOpen && (
            <>
              <Panel
                id="sidebar"
                defaultSize="260px"
                minSize="200px"
                maxSize="45%"
                groupResizeBehavior="preserve-pixel-size"
              >
                <Sidebar />
              </Panel>
              <ResizeHandle orientation="horizontal" label="Resize sidebar" />
            </>
          )}
          <Panel id="workspace" minSize="40%">
            <Workspace />
          </Panel>
        </Group>
      </div>
      <StatusBar />
      <CommandPalette />
      <DialogHost />
    </div>
  )
}
