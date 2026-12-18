import { CollectionExplorer } from '@/features/collections/CollectionExplorer'
import { EnvironmentList } from '@/features/environments/EnvironmentList'
import { HistoryPanel } from '@/features/history/HistoryPanel'
import { TeamPanel } from '@/features/team/TeamPanel'
import { useUiStore } from '@/store/ui'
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
        {view === 'environments' && <EnvironmentList />}
        {view === 'history' && <HistoryPanel />}
        {view === 'team' && <TeamPanel />}
      </div>
    </aside>
  )
}
