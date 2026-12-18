/** Configures, starts and watches the local mock server of a collection. */
import type { MockConfig, MockStatus } from '@flitzer/contracts'
import { Play, Square, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingState } from '@/components/ui/states'
import { attempt } from '@/features/collections/actions'
import { METHOD_COLOR } from '@/features/request/method'
import { cn } from '@/lib/utils'
import { data, unwrap, useLibrary } from '@/store/library'
import { refreshMocks, startMock, stopMock, useMocks } from '@/store/mocks'
import { useViews } from '@/store/views'

const POLL_MS = 1000
const DEFAULTS: MockConfig = { port: 0, delayMs: 0, cors: false, accessKey: '' }

export function MockView({ id }: { id: string }) {
  const name = useLibrary((state) => state.nodes.find((node) => node.id === id)?.name)
  const close = useViews((state) => state.close)
  const status = useMocks((state) => state.running[id])
  const [config, setConfig] = useState<MockConfig>()

  useEffect(() => {
    void attempt(async () => {
      const { mock } = await unwrap(data().getDocs({ id }))
      setConfig(mock ?? DEFAULTS)
    })
  }, [id])

  // The request log and routes change while the server runs.
  useEffect(() => {
    const poll = () => void refreshMocks().catch(() => {})
    poll()
    const timer = setInterval(poll, POLL_MS)
    return () => clearInterval(timer)
  }, [])

  return (
    <section aria-label="Mock server" className="flex h-full min-h-0 flex-col">
      <header className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-xs">
        <h2 className="truncate font-medium">Mock server: {name ?? 'deleted collection'}</h2>
        <Button variant="ghost" size="icon" aria-label="Close mock server" onClick={close}>
          <X />
        </Button>
      </header>
      {!config ? (
        <LoadingState label="Loading settings…" />
      ) : (
        <div className="flex min-h-0 flex-1">
          <MockForm id={id} config={config} onChange={setConfig} running={!!status} />
          <div className="min-w-0 flex-1 space-y-4 overflow-auto p-3 text-xs">
            {status ? (
              <Activity status={status} />
            ) : (
              <p className="leading-5 text-muted">
                The mock server answers with the saved examples of this collection’s requests. It
                listens on this computer only and runs while Flitzer is open.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function Activity({ status }: { status: MockStatus }) {
  return (
    <>
      <p>
        <span className="text-success">Running</span> at{' '}
        <code className="font-mono select-text">{status.url}</code>
      </p>
      <p className="leading-5 text-muted">
        Pick a particular answer with the x-mock-response-name or x-mock-response-code header.
      </p>
      <div>
        <h3 className="pb-1 font-medium">Routes</h3>
        {status.routes.length === 0 && (
          <p className="text-muted">
            No routes: add an example to a request in its Docs tab and save it.
          </p>
        )}
        <ul aria-label="Mock routes" className="font-mono">
          {status.routes.map((route) => (
            <li key={`${route.method} ${route.path}`} className="flex gap-2">
              <span className={cn('w-14 font-bold', METHOD_COLOR[route.method as 'GET'])}>
                {route.method}
              </span>
              <span className="min-w-0 flex-1 break-all select-text">{route.path}</span>
              <span className="text-muted">
                {route.examples} example{route.examples === 1 ? '' : 's'}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="pb-1 font-medium">Requests received</h3>
        {status.log.length === 0 && <p className="text-muted">None yet.</p>}
        <ul aria-label="Mock log" className="font-mono">
          {[...status.log].reverse().map((entry, index) => (
            <li key={status.log.length - index} className="flex gap-2">
              <span className="text-muted">{new Date(entry.at).toLocaleTimeString()}</span>
              <span className="w-14">{entry.method}</span>
              <span className="min-w-0 flex-1 truncate">{entry.path}</span>
              <span className={entry.status < 400 ? 'text-success' : 'text-danger'}>
                {entry.status}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

const digits = (text: string) => Number(text.replace(/\D/g, '').slice(0, 6))

function MockForm({
  id,
  config,
  onChange,
  running,
}: {
  id: string
  config: MockConfig
  onChange: (config: MockConfig) => void
  running: boolean
}) {
  const patch = (values: Partial<MockConfig>) => onChange({ ...config, ...values })
  const portValid = config.port === 0 || (config.port >= 1024 && config.port <= 65_535)
  const delayValid = config.delayMs <= 30_000

  return (
    <form
      className="flex w-64 shrink-0 flex-col gap-3 overflow-auto border-r p-3 text-xs"
      onSubmit={(event) => {
        event.preventDefault()
        if (!running && portValid && delayValid) void attempt(() => startMock(id, config))
      }}
    >
      <label className="space-y-1">
        <span className="text-muted">Port (0 picks a free one)</span>
        <Input
          inputMode="numeric"
          aria-label="Port"
          disabled={running}
          value={config.port}
          onChange={(event) => patch({ port: digits(event.target.value) })}
        />
      </label>
      {!portValid && <p className="text-danger">Use 0, or a port from 1024 to 65535.</p>}
      <label className="space-y-1">
        <span className="text-muted">Delay for every answer (ms)</span>
        <Input
          inputMode="numeric"
          aria-label="Delay"
          disabled={running}
          value={config.delayMs}
          onChange={(event) => patch({ delayMs: digits(event.target.value) })}
        />
      </label>
      {!delayValid && <p className="text-danger">The longest delay is 30000 ms.</p>}
      <label className="space-y-1">
        <span className="text-muted">Access key (optional, sent as x-mock-key)</span>
        <Input
          type="password"
          aria-label="Access key"
          autoComplete="off"
          maxLength={200}
          disabled={running}
          value={config.accessKey}
          onChange={(event) => patch({ accessKey: event.target.value })}
        />
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5 accent-accent"
          disabled={running}
          checked={config.cors}
          onChange={(event) => patch({ cors: event.target.checked })}
        />
        <span>Allow web pages to read answers (CORS)</span>
      </label>
      {config.cors && !config.accessKey && (
        <p className="leading-5 text-method-post">
          Any web page open on this computer can then read the examples. Set an access key to
          prevent that.
        </p>
      )}
      {/* Separate keys: a press on Stop must not submit the form through a reused button. */}
      {running ? (
        <Button key="stop" size="md" onClick={() => void attempt(() => stopMock(id))}>
          <Square />
          Stop server
        </Button>
      ) : (
        <Button
          key="start"
          type="submit"
          variant="primary"
          size="md"
          disabled={!portValid || !delayValid}
        >
          <Play />
          Start server
        </Button>
      )}
    </form>
  )
}
