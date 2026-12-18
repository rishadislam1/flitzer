import type { TreeNodeRecord } from '@flitzer/contracts'
import { ChevronRight, Folder, FolderPlus, FolderTree, Upload, Users } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states'
import { METHOD_COLOR } from '@/features/request/method'
import { cn } from '@/lib/utils'
import { useCloud } from '@/store/cloud'
import { loadLibrary, useLibrary } from '@/store/library'
import { refreshMocks, useMocks } from '@/store/mocks'
import { useUiStore } from '@/store/ui'
import { useWorkspaceStore } from '@/store/workspace'
import { createNode, importCollection, openRequest } from './actions'
import { NodeMenu } from './NodeMenu'
import { childrenOf } from './tree'

export function CollectionExplorer() {
  const { status, message, nodes } = useLibrary()

  // Servers outlive a reload of the window: show the ones already running.
  useEffect(() => {
    if (status === 'ready') void refreshMocks().catch(() => {})
  }, [status])

  if (status === 'loading') return <LoadingState label="Loading collections…" />
  if (status === 'error') {
    return (
      <ErrorState
        title="Could not load collections"
        message={message}
        onRetry={() => void loadLibrary()}
      />
    )
  }
  const roots = childrenOf(nodes, null)
  if (roots.length === 0) {
    return (
      <EmptyState
        icon={FolderTree}
        title="No collections yet"
        description="Save a request with Ctrl+S, or start a collection here."
      >
        <Button onClick={() => void createNode('collection', null)}>
          <FolderPlus />
          New collection
        </Button>
        <Button variant="ghost" onClick={() => void importCollection()}>
          <Upload />
          Import
        </Button>
      </EmptyState>
    )
  }
  return (
    <div className="p-1.5">
      <div className="flex gap-1 pb-1">
        <Button variant="ghost" onClick={() => void createNode('collection', null)}>
          <FolderPlus />
          New collection
        </Button>
        <Button variant="ghost" onClick={() => void importCollection()}>
          <Upload />
          Import
        </Button>
      </div>
      <ul aria-label="Collections">
        {roots.map((node) => (
          <TreeItem key={node.id} node={node} />
        ))}
      </ul>
    </div>
  )
}

function TreeItem({ node }: { node: TreeNodeRecord }) {
  const nodes = useLibrary((state) => state.nodes)
  const open = useUiStore((state) => state.expanded.includes(node.id))
  const toggle = useUiStore((state) => state.toggleExpanded)
  const selected = useWorkspaceStore((state) =>
    state.tabs.some((tab) => tab.id === state.activeTabId && tab.savedId === node.id),
  )
  const request = node.kind === 'request'
  const shared = useCloud((state) => node.id in state.shared)
  const mock = useMocks((state) => state.running[node.id])

  return (
    <li>
      <div
        className={cn(
          'group flex items-center rounded-md pr-0.5 hover:bg-elevated',
          selected && 'bg-accent/15',
        )}
      >
        <button
          type="button"
          aria-expanded={request ? undefined : open}
          aria-current={selected || undefined}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left text-xs',
            request && 'pl-6',
          )}
          onClick={() => (request ? void openRequest(node.id) : toggle(node.id))}
        >
          {request ? (
            <span className={cn('font-mono text-[10px] font-bold', METHOD_COLOR[node.method!])}>
              {node.method}
            </span>
          ) : (
            <>
              <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
              <Folder
                className={cn(
                  'size-3.5',
                  node.kind === 'collection' ? 'text-accent' : 'text-muted',
                )}
              />
            </>
          )}
          <span className="truncate">{node.name}</span>
          {shared && (
            <Users aria-label="Shared with a team" className="size-3 shrink-0 text-muted" />
          )}
          {mock && (
            <span
              title={`Mock server running at ${mock.url}`}
              className="ml-auto rounded border border-success/40 px-1 text-[9px] text-success"
            >
              MOCK
            </span>
          )}
        </button>
        <NodeMenu node={node} />
      </div>
      {!request && open && (
        <ul className="ml-3 border-l pl-1">
          {childrenOf(nodes, node.id).map((child) => (
            <TreeItem key={child.id} node={child} />
          ))}
        </ul>
      )}
    </li>
  )
}
