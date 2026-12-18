import { EmptyState } from '@/components/ui/states'
import { CollectionExplorer } from '@/features/collections/CollectionExplorer'
import { useUiStore } from '@/store/ui'
import { History, Layers } from 'lucide-react'
import { VIEWS } from './views'

export function Sidebar() {
  const view = useUiStore((state) => state.sidebarView)

  return (
    <aside aria-label={VIEWS[view].label} className="flex h-full flex-col bg-surface">
      <h2 className="flex h-9 shrink-0 items-center border-b px-3 text-xs font-semibold tracking-wide uppercase">
        {VIEWS[view].label}
      </h2>
      <div className="min-h-0 flex-1 overflow-auto">
        {view === 'collections' && <CollectionExplorer />}
        {view === 'environments' && (
          <EmptyState
            icon={Layers}
            title="No environments"
            description="Environments will hold variables such as base URLs and tokens."
          />
        )}
        {view === 'history' && (
          <EmptyState
            icon={History}
            title="No history"
            description="Requests you send will be listed here."
          />
        )}
      </div>
    </aside>
  )
}
