import { Plus, Zap } from 'lucide-react'
import { useEffect } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { EmptyState } from '@/components/ui/states'
import { formatShortcut } from '@/features/commands/shortcuts'
import { RequestBar } from '@/features/request/RequestBar'
import { RequestEditor } from '@/features/request/RequestEditor'
import { TabStrip } from '@/features/request/TabStrip'
import { ResponsePanel } from '@/features/response/ResponsePanel'
import { useExecutionStore } from '@/store/execution'
import { useUiStore } from '@/store/ui'
import { useWorkspaceStore } from '@/store/workspace'
import { ResizeHandle } from './ResizeHandle'
import { RunnerView } from '@/features/runner/RunnerView'
import { useRunner } from '@/store/runner'

export function Workspace() {
  const draft = useWorkspaceStore((state) => state.tabs.find((tab) => tab.id === state.activeTabId))
  const newTab = useWorkspaceStore((state) => state.newTab)
  const orientation = useUiStore((state) => state.orientation)
  const execution = useExecutionStore((state) => (draft ? state.byTab[draft.id] : undefined))
  const { send, cancel, progress } = useExecutionStore.getState()

  const runnerTarget = useRunner((state) => state.targetId)

  useEffect(() => window.flitzer.http.onProgress(progress), [progress])

  if (runnerTarget) {
    return (
      <main className="flex h-full min-w-0 flex-col">
        <RunnerView key={runnerTarget} targetId={runnerTarget} />
      </main>
    )
  }

  return (
    <main className="flex h-full min-w-0 flex-col">
      <TabStrip />
      {draft ? (
        <>
          <RequestBar
            draft={draft}
            sending={execution?.status === 'loading'}
            onSend={() => void send(draft)}
            onCancel={() => cancel(draft.id)}
          />
          <Group key={orientation} orientation={orientation} className="min-h-0 flex-1 border-t">
            <Panel id="request" defaultSize="50%" minSize="20%">
              <RequestEditor draft={draft} />
            </Panel>
            <ResizeHandle orientation={orientation} label="Resize response" />
            <Panel id="response" minSize="20%">
              <ResponsePanel
                key={draft.id}
                execution={execution}
                onCancel={() => cancel(draft.id)}
                onRetry={() => void send(draft)}
              />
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
