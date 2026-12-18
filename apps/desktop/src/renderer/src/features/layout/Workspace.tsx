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
import { ProtocolView } from '@/features/protocols/ProtocolView'
import { DocsView } from '@/features/docs/DocsView'
import { addExample } from '@/features/docs/examples'
import { MockView } from '@/features/mock/MockView'
import { listenForEvents } from '@/store/connections'
import { useExecutionStore } from '@/store/execution'
import { useUiStore } from '@/store/ui'
import { useWorkspaceStore } from '@/store/workspace'
import { ResizeHandle } from './ResizeHandle'
import { RunnerView } from '@/features/runner/RunnerView'
import { useRunner } from '@/store/runner'
import { useViews } from '@/store/views'

export function Workspace() {
  const draft = useWorkspaceStore((state) => state.tabs.find((tab) => tab.id === state.activeTabId))
  const newTab = useWorkspaceStore((state) => state.newTab)
  const orientation = useUiStore((state) => state.orientation)
  const execution = useExecutionStore((state) => (draft ? state.byTab[draft.id] : undefined))
  const { send, cancel, progress } = useExecutionStore.getState()

  const runnerTarget = useRunner((state) => state.targetId)

  useEffect(() => window.flitzer.http.onProgress(progress), [progress])
  useEffect(listenForEvents, [])

  const view = useViews((state) => state.view)

  if (runnerTarget) {
    return (
      <main className="flex h-full min-w-0 flex-col">
        <RunnerView key={runnerTarget} targetId={runnerTarget} />
      </main>
    )
  }

  if (view) {
    const Page = view.kind === 'docs' ? DocsView : MockView
    return (
      <main className="flex h-full min-w-0 flex-col">
        <Page key={view.id} id={view.id} />
      </main>
    )
  }

  return (
    <main className="flex h-full min-w-0 flex-col">
      <TabStrip />
      {draft?.protocol ? (
        <ProtocolView key={draft.id} draft={draft} config={draft.protocol} />
      ) : draft ? (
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
                graphql={draft.body.type === 'graphql'}
                execution={execution}
                definition={draft}
                onCancel={() => cancel(draft.id)}
                onRetry={() => void send(draft)}
                onSaveExample={(response) => addExample(draft, response)}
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
