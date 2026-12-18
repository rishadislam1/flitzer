import { cn } from '@/lib/utils'
import { useUiStore, type SidebarView } from '@/store/ui'
import { VIEWS } from './views'

export function ActivityBar() {
  const { sidebarView, sidebarOpen, showSidebar } = useUiStore()

  return (
    <nav
      aria-label="Primary"
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-r bg-surface py-2"
    >
      {(Object.keys(VIEWS) as SidebarView[]).map((view) => {
        const { label, icon: Icon } = VIEWS[view]
        const active = sidebarOpen && sidebarView === view
        return (
          <button
            key={view}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            onClick={() => showSidebar(view)}
            className={cn(
              'flex size-9 items-center justify-center rounded-lg transition-colors',
              active
                ? 'bg-accent/15 text-accent'
                : 'text-muted hover:bg-elevated hover:text-foreground',
            )}
          >
            <Icon className="size-4.5" />
          </button>
        )
      })}
    </nav>
  )
}
