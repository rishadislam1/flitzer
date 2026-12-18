import { FolderTree, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states'
import { useWorkspaceStore } from '@/store/workspace'
import { TreeView, type TreeNode } from './TreeView'

/** Where collections come from is decided by the persistence phase; this only displays them. */
export type CollectionsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: TreeNode[] }

export function CollectionExplorer({
  state = { status: 'ready', items: [] },
  onRetry,
}: {
  state?: CollectionsState
  onRetry?: () => void
}) {
  const newTab = useWorkspaceStore((store) => store.newTab)

  if (state.status === 'loading') return <LoadingState label="Loading collections…" />
  if (state.status === 'error') {
    return (
      <ErrorState title="Could not load collections" message={state.message} onRetry={onRetry} />
    )
  }
  if (state.items.length === 0) {
    return (
      <EmptyState
        icon={FolderTree}
        title="No collections yet"
        description="Saving requests into collections is coming. You can draft requests in tabs now."
      >
        <Button onClick={newTab}>
          <Plus />
          New request
        </Button>
      </EmptyState>
    )
  }
  return <TreeView label="Collections" nodes={state.items} />
}
