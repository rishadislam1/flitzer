import { Plug, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { requestCloseTab } from '@/features/collections/actions'
import { useLibrary } from '@/store/library'
import { isDirty, PROTOCOLS, tabTitle, useWorkspaceStore } from '@/store/workspace'
import { METHOD_COLOR } from './method'

export function TabStrip() {
  const { tabs, activeTabId, selectTab, newTab, newConnection } = useWorkspaceStore()
  const nodes = useLibrary((state) => state.nodes)

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b bg-surface">
      <div role="tablist" aria-label="Open requests" className="flex min-w-0 overflow-x-auto">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId
          const title = nodes.find((node) => node.id === tab.savedId)?.name ?? tabTitle(tab)
          return (
            <div
              key={tab.id}
              className={cn(
                'group flex max-w-52 min-w-32 items-center gap-1 border-r pr-1 transition-colors',
                active ? 'bg-background shadow-[inset_0_2px_0_var(--accent)]' : 'hover:bg-elevated',
              )}
              onAuxClick={(event) => event.button === 1 && void requestCloseTab(tab.id)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="flex h-full min-w-0 flex-1 items-center gap-2 pl-3 text-xs"
                onClick={() => selectTab(tab.id)}
              >
                <span
                  className={cn(
                    'font-mono text-[10px] font-bold',
                    tab.protocol ? 'text-accent' : METHOD_COLOR[tab.method],
                  )}
                >
                  {tab.protocol ? PROTOCOLS[tab.protocol.kind].badge : tab.method}
                </span>
                <span className="truncate">{title}</span>
                {isDirty(tab) && (
                  <span
                    title="Unsaved changes"
                    className="size-1.5 shrink-0 rounded-full bg-accent"
                  >
                    <span className="sr-only">, unsaved changes</span>
                  </span>
                )}
              </button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Close ${title}`}
                className={cn(
                  'size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                  active && 'opacity-100',
                )}
                onClick={() => void requestCloseTab(tab.id)}
              >
                <X />
              </Button>
            </div>
          )
        })}
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Open a new tab"
        title="New request"
        className="m-1 self-center"
        onClick={newTab}
      >
        <Plus />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New connection"
            title="New WebSocket, Socket.IO, SSE or gRPC connection"
            className="my-1 mr-1 self-center"
          >
            <Plug />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {Object.entries(PROTOCOLS).map(([kind, protocol]) => (
            <DropdownMenuItem
              key={kind}
              onSelect={() => newConnection(kind as keyof typeof PROTOCOLS)}
            >
              {protocol.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
