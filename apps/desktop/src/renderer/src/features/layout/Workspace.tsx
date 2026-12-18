import { Plus, Zap } from 'lucide-react'
import { useState } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { EmptyState } from '@/components/ui/states'
import { formatShortcut } from '@/features/commands/shortcuts'
import { RequestBar } from '@/features/request/RequestBar'
import { RequestEditor } from '@/features/request/RequestEditor'
import { TabStrip } from '@/features/request/TabStrip'
import { ResponsePanel } from '@/features/response/ResponsePanel'
import { useUiStore } from '@/store/ui'
import { useWorkspaceStore } from '@/store/workspace'
import { ResizeHandle } from './ResizeHandle'

export function Workspace() {
  const draft = useWorkspaceStore((state) => state.tabs.find((tab) => tab.id === state.activeTabId))
  const newTab = useWorkspaceStore((state) => state.newTab)
  const orientation = useUiStore((state) => state.orientation)
  // Which tabs have had Send pressed. Nothing is sent: the engine is not built yet.
  const [attempted, setAttempted] = useState<ReadonlySet<string>>(new Set())

  return (
    <main className="flex h-full min-w-0 flex-col">
      <TabStrip />
      {draft ? (
        <>
          <RequestBar
            draft={draft}
            onSend={() => setAttempted(new Set([...attempted, draft.id]))}
          />
          <Group key={orientation} orientation={orientation} className="min-h-0 flex-1 border-t">
            <Panel id="request" defaultSize="50%" minSize="20%">
              <RequestEditor draft={draft} />
            </Panel>
            <ResizeHandle orientation={orientation} label="Resize response" />
            <Panel id="response" minSize="20%">
              <ResponsePanel state={{ status: attempted.has(draft.id) ? 'unavailable' : 'idle' }} />
            </Panel>
          </Group>
        </>
      ) : (
        <EmptyState
          icon={Zap}
          title="Send your first request"
          description="Open a new tab to start building an API request."
        >
          <Button variant="primary" size="md" onClick={newTab}>
            <Plus />
            New request
          </Button>
          <p className="flex items-center gap-2 text-xs text-muted">
            <Kbd>{formatShortcut('mod+t')}</Kbd> new tab
            <Kbd>{formatShortcut('mod+k')}</Kbd> commands
          </p>
        </EmptyState>
      )}
    </main>
  )
}
