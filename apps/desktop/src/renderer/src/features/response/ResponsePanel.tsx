import { Send } from 'lucide-react'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states'
import { formatSize } from './format'

/**
 * Everything the response area can show. The UI shell only produces "idle" and "unavailable";
 * the execution engine will drive the rest.
 */
export type ResponseState =
  | { status: 'idle' }
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'success'
      code: number
      statusText: string
      durationMs: number
      sizeBytes: number
      body: string
    }

export function ResponsePanel({ state, onRetry }: { state: ResponseState; onRetry?: () => void }) {
  return (
    <section aria-label="Response" className="flex h-full flex-col">
      <header className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-xs">
        <h2 className="font-medium">Response</h2>
        {state.status === 'success' && (
          <dl className="flex gap-4 font-mono">
            <Metric
              label="Status"
              value={`${state.code} ${state.statusText}`}
              tone={state.code < 400 ? 'text-success' : 'text-danger'}
            />
            <Metric label="Time" value={`${state.durationMs} ms`} />
            <Metric label="Size" value={formatSize(state.sizeBytes)} />
          </dl>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        {state.status === 'idle' && (
          <EmptyState
            icon={Send}
            title="No response yet"
            description="Send a request to see its status, time, size, headers and body here."
          />
        )}
        {state.status === 'unavailable' && (
          <EmptyState
            icon={Send}
            title="Sending is not available yet"
            description="This version is the interface only. Nothing was sent."
          />
        )}
        {state.status === 'loading' && <LoadingState label="Waiting for the response…" />}
        {state.status === 'error' && (
          <ErrorState title="The request failed" message={state.message} onRetry={onRetry} />
        )}
        {state.status === 'success' && (
          <pre className="p-3 font-mono text-xs leading-5 whitespace-pre-wrap select-text">
            {state.body}
          </pre>
        )}
      </div>
    </section>
  )
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex gap-1.5">
      <dt className="text-muted">{label}</dt>
      <dd className={tone}>{value}</dd>
    </div>
  )
}
