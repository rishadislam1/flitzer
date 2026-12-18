/** Cloud monitors of a workspace: what is watched, how it is doing and what each run found. */
import type {
  CloudResponse,
  CloudWorkspace,
  Monitor,
  MonitorDefinition,
  MonitorLimits,
  ReportFormat,
} from '@flitzer/contracts'
import { Pause, Pencil, Play, RotateCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { formatReport } from '@/features/testing/report'
import { cn } from '@/lib/utils'
import { cloud } from '@/store/cloud'
import { unwrap } from '@/store/library'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const when = (at: string) => new Date(at).toLocaleString()
const control = 'h-9 w-full rounded-md border bg-surface px-2 text-xs'
const REFRESH_MS = 3_000

const STATE = {
  up: ['Up', 'bg-success'],
  down: ['Down', 'bg-danger'],
  unknown: ['Not checked', 'bg-muted'],
} as const

type Item = CloudResponse<'sharedItems'>[number]
type Detail = CloudResponse<'monitorRun'>

/** Loads now and every few seconds, so a run is seen to finish. */
function usePolled<T>(load: () => Promise<T>, key: string) {
  const [value, setValue] = useState<T>()
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let current = true
    const run = () =>
      load().then(
        (loaded) => {
          if (!current) return
          setValue(loaded)
          setError('')
        },
        (failed) => current && setError(message(failed)),
      )
    void run()
    const timer = setInterval(() => void run(), REFRESH_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
    // `load` is made anew on every render; `key` and `turn` say when it means something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn])
  return { value, error, reload: useCallback(() => setTurn((n) => n + 1), []) }
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-xs leading-5 text-muted">{children}</p>
)

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block space-y-1 text-xs">
    <span className="font-medium">{label}</span>
    {children}
  </label>
)

export function Monitors({ workspace, close }: { workspace: CloudWorkspace; close: () => void }) {
  const workspaceId = workspace.id
  const list = usePolled(() => unwrap(cloud().monitors({ workspaceId })), workspaceId)
  const limits = usePolled(() => unwrap(cloud().monitorLimits(undefined)), 'limits')
  const [open, setOpen] = useState<string>()
  const [editing, setEditing] = useState<Monitor | 'new'>()
  const [failed, setFailed] = useState('')
  const manage = workspace.canManageMonitors
  const selected = list.value?.find((monitor) => monitor.id === open)

  const act = async (action: () => Promise<unknown>) => {
    setFailed('')
    try {
      await action()
      list.reload()
    } catch (problem) {
      setFailed(message(problem))
    }
  }

  return (
    <Modal title={`Monitors of ${workspace.name}`} onClose={close} className="w-[46rem]">
      {editing && limits.value ? (
        <Form
          workspace={workspace}
          monitor={editing === 'new' ? undefined : editing}
          limits={limits.value}
          done={() => {
            setEditing(undefined)
            list.reload()
          }}
        />
      ) : (
        <>
          <Note>
            Checks run on the server’s workers, not on your computer. Local sending and the
            collection runner work without them.
          </Note>
          {limits.value && <Server limits={limits.value} />}
          <ul aria-label="Monitors" className="space-y-1">
            {list.value?.map((monitor) => (
              <li
                key={monitor.id}
                aria-label={monitor.name}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs',
                  monitor.id === open && 'border-accent',
                )}
              >
                <span aria-hidden className={cn('size-2 rounded-full', STATE[monitor.state][1])} />
                <button
                  type="button"
                  aria-expanded={monitor.id === open}
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setOpen(monitor.id === open ? undefined : monitor.id)}
                >
                  <span className="block truncate font-medium">{monitor.name}</span>
                  <span className="text-muted">
                    {STATE[monitor.state][0]}
                    {monitor.paused ? ' · paused' : ` · every ${monitor.intervalMinutes} min`}
                    {monitor.uptime24h !== null && ` · ${monitor.uptime24h}% in 24 h`}
                    {monitor.lastRun && ` · last run ${monitor.lastRun.status}`}
                  </span>
                </button>
                {manage && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Run ${monitor.name} now`}
                      onClick={() =>
                        void act(async () => {
                          await unwrap(cloud().runMonitor({ workspaceId, monitorId: monitor.id }))
                          setOpen(monitor.id)
                        })
                      }
                    >
                      <RotateCw />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${monitor.paused ? 'Resume' : 'Pause'} ${monitor.name}`}
                      onClick={() =>
                        void act(() =>
                          unwrap(
                            cloud().pauseMonitor({
                              workspaceId,
                              monitorId: monitor.id,
                              paused: !monitor.paused,
                            }),
                          ),
                        )
                      }
                    >
                      {monitor.paused ? <Play /> : <Pause />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${monitor.name}`}
                      onClick={() => setEditing(monitor)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${monitor.name}`}
                      onClick={() =>
                        // A second dialog would replace this one.
                        window.confirm(`Delete “${monitor.name}” and its history?`) &&
                        void act(() =>
                          unwrap(cloud().deleteMonitor({ workspaceId, monitorId: monitor.id })),
                        )
                      }
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {list.value?.length === 0 && <Note>Nothing is being watched yet.</Note>}
          {selected && <History key={selected.id} workspaceId={workspaceId} monitor={selected} />}
          {manage && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              New monitor
            </Button>
          )}
        </>
      )}
      {(failed || list.error) && <p className="text-xs text-danger">{failed || list.error}</p>}
    </Modal>
  )
}

function Server({ limits }: { limits: MonitorLimits }) {
  const problems = [
    !limits.workersConfigured && 'no worker is set up, so nothing will run',
    limits.workersConfigured && !limits.workerLastSeenAt && 'no worker has connected yet',
    !limits.emailAvailable && 'email is not set up, so alerts are only recorded',
  ].filter(Boolean)
  return (
    <>
      <Note>
        Limits of this server: every {limits.minIntervalMinutes} minutes at most,{' '}
        {limits.maxMonitorsPerWorkspace} monitors, {limits.maxRequestsPerRun} requests and{' '}
        {limits.runTimeoutSeconds} s per run, {limits.requestTimeoutSeconds} s per request, history
        kept {limits.retentionDays} days.
      </Note>
      {problems.length > 0 && (
        <p className="text-xs text-warning">On this server {problems.join('; ')}.</p>
      )}
    </>
  )
}

function History({ workspaceId, monitor }: { workspaceId: string; monitor: Monitor }) {
  const monitorId = monitor.id
  const [days, setDays] = useState(1)
  const [detail, setDetail] = useState<Detail>()
  const [failed, setFailed] = useState('')
  const runs = usePolled(() => unwrap(cloud().monitorRuns({ workspaceId, monitorId })), monitorId)
  const stats = usePolled(
    () => unwrap(cloud().monitorStats({ workspaceId, monitorId, days })),
    `${monitorId} ${days}`,
  )

  const show = async (runId: string) => {
    setFailed('')
    try {
      setDetail(await unwrap(cloud().monitorRun({ workspaceId, monitorId, runId })))
    } catch (problem) {
      setFailed(message(problem))
    }
  }

  const save = async (format: ReportFormat) => {
    if (!detail?.report) return
    const run = {
      name: monitor.name,
      startedAt: detail.run.queuedAt,
      durationMs: detail.run.durationMs ?? 0,
      end: 'finished' as const,
      results: detail.report.requests.map((r) => ({
        ...r,
        tests: r.tests.map((t) => ({ ...t, error: t.error ?? undefined })),
      })),
    }
    try {
      await unwrap(
        window.flitzer.reports.save({
          format,
          name: `${monitor.name} report`,
          content: formatReport(run as Parameters<typeof formatReport>[0], format),
        }),
      )
    } catch (problem) {
      setFailed(message(problem))
    }
  }

  return (
    <section aria-label={`History of ${monitor.name}`} className="space-y-2 rounded-md border p-2">
      <div className="flex items-center gap-2 text-xs">
        <p className="min-w-0 flex-1">
          {stats.value?.runs
            ? `${stats.value.uptime}% passed of ${stats.value.runs} runs · response ${
                stats.value.averageResponseMs ?? '–'
              } ms average, ${stats.value.p95ResponseMs ?? '–'} ms p95`
            : 'No finished runs in this period.'}
        </p>
        <select
          aria-label="Period"
          className="h-7 rounded-md border bg-surface px-1.5 text-xs"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          <option value={1}>24 hours</option>
          <option value={7}>7 days</option>
          <option value={30}>30 days</option>
        </select>
      </div>
      <ul aria-label="Runs" className="max-h-36 space-y-0.5 overflow-auto">
        {runs.value?.map((run) => (
          <li key={run.id}>
            <button
              type="button"
              className="flex w-full gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-elevated"
              onClick={() => void show(run.id)}
            >
              <span
                className={cn(
                  'w-14 capitalize',
                  run.status === 'passed' && 'text-success',
                  (run.status === 'failed' || run.status === 'error') && 'text-danger',
                )}
              >
                {run.status}
              </span>
              <span className="w-40 text-muted">{when(run.queuedAt)}</span>
              <span className="w-16">{run.responseMs !== null && `${run.responseMs} ms`}</span>
              <span className="min-w-0 flex-1 truncate">{run.error}</span>
            </button>
          </li>
        ))}
      </ul>
      {detail && (
        <div aria-label="Report" role="group" className="space-y-1 border-t pt-2 text-xs">
          <p className="font-medium">
            Run of {when(detail.run.queuedAt)}: {detail.run.status}
            {detail.run.total > 0 &&
              `, ${detail.run.total - detail.run.failed} of ${detail.run.total} requests passed`}
          </p>
          {detail.run.error && <p className="text-danger">{detail.run.error}</p>}
          <ul className="max-h-48 space-y-1 overflow-auto">
            {detail.report?.requests.map((request, index) => (
              <li key={index}>
                <p>
                  <span className={request.passed ? 'text-success' : 'text-danger'}>
                    {request.passed ? '✓' : '✗'}
                  </span>{' '}
                  {request.name} · {request.method} {request.url} · {request.httpStatus ?? '–'}
                </p>
                {request.tests.map((test, i) => (
                  <p key={i} className="pl-4 text-muted">
                    {test.status}: {test.name} {test.error}
                  </p>
                ))}
                {request.logs.map((log, i) => (
                  <p key={i} className="pl-4 font-mono text-[11px] text-muted">
                    {log.level}: {log.message}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          {detail.report && (
            <div className="flex gap-1">
              {(['json', 'xml', 'html'] as const).map((format) => (
                <Button key={format} variant="ghost" onClick={() => void save(format)}>
                  Save {format === 'xml' ? 'JUnit' : format.toUpperCase()}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      {(failed || runs.error) && <p className="text-xs text-danger">{failed || runs.error}</p>}
    </section>
  )
}

/** "name=value" or "Name: value" lines. */
function lines(text: string, separator: string): [string, string][] {
  return text.split('\n').flatMap((line) => {
    const at = line.indexOf(separator)
    if (at < 1) return []
    return [[line.slice(0, at).trim(), line.slice(at + 1).trim()]]
  })
}

function Form(props: {
  workspace: CloudWorkspace
  monitor?: Monitor
  limits: MonitorLimits
  done: () => void
}) {
  const { workspace, monitor, limits, done } = props
  const workspaceId = workspace.id
  const items = usePolled(() => unwrap(cloud().sharedItems({ workspaceId })), workspaceId)
  const members = usePolled(() => unwrap(cloud().members({ workspaceId })), workspaceId)
  const [name, setName] = useState(monitor?.name ?? '')
  const [kind, setKind] = useState(monitor?.kind ?? 'request')
  const [interval, setEvery] = useState(monitor?.intervalMinutes ?? limits.minIntervalMinutes)
  const [method, setMethod] = useState(monitor?.method ?? 'GET')
  const [url, setUrl] = useState(monitor?.url ?? '')
  const [headers, setHeaders] = useState(
    monitor?.headers.map((h) => `${h.name}: ${h.value}`).join('\n') ?? '',
  )
  const [body, setBody] = useState(monitor?.body ?? '')
  const [status, setStatus] = useState(monitor?.expectedStatus?.toString() ?? '')
  const [slow, setSlow] = useState(monitor?.maxResponseMs?.toString() ?? '')
  const [threshold, setThreshold] = useState(monitor?.failureThreshold ?? 2)
  const [collectionId, setCollection] = useState(monitor?.collectionId ?? '')
  const [environmentId, setEnvironment] = useState(monitor?.environmentId ?? '')
  const [alerts, setAlerts] = useState(monitor?.alertUserIds ?? [])
  const [secrets, setSecrets] = useState('')
  const [forget, setForget] = useState(false)
  const [hosts, setHosts] = useState(monitor?.allowedHosts.join(', ') ?? '')
  const [failed, setFailed] = useState('')
  const stored = monitor?.secretNames ?? []
  const of = (wanted: Item['kind']) => items.value?.filter((item) => item.kind === wanted) ?? []

  const submit = async () => {
    setFailed('')
    const given = Object.fromEntries(lines(secrets, '='))
    const definition: MonitorDefinition = {
      name,
      kind,
      intervalMinutes: interval,
      collectionId: kind === 'collection' ? collectionId || null : null,
      environmentId: kind === 'collection' ? environmentId || null : null,
      method,
      url: kind === 'request' ? url : '',
      headers:
        kind === 'request' ? lines(headers, ':').map(([name, value]) => ({ name, value })) : [],
      body: kind === 'request' && body ? body : null,
      expectedStatus: kind === 'request' && status ? Number(status) : null,
      maxResponseMs: slow ? Number(slow) : null,
      failureThreshold: threshold,
      alertUserIds: alerts,
      allowedHosts: hosts
        .split(',')
        .map((host) => host.trim())
        .filter(Boolean),
      secrets: forget ? {} : Object.keys(given).length ? given : null,
    }
    try {
      await unwrap(
        cloud().saveMonitor({
          workspaceId,
          monitorId: monitor?.id ?? null,
          monitor: definition,
        }),
      )
      done()
    } catch (problem) {
      setFailed(message(problem))
    }
  }

  return (
    <form
      aria-label="Monitor"
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Field label="Name">
        <Input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="What to check">
          <select
            className={control}
            value={kind}
            onChange={(e) => setKind(e.target.value as Monitor['kind'])}
          >
            <option value="request">One request</option>
            <option value="collection">Collection tests</option>
          </select>
        </Field>
        <Field label="Every (minutes)">
          <Input
            type="number"
            required
            min={limits.minIntervalMinutes}
            max={10_080}
            value={interval}
            onChange={(e) => setEvery(Number(e.target.value))}
          />
        </Field>
        <Field label="Down after (failures)">
          <Input
            type="number"
            required
            min={1}
            max={10}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
        </Field>
      </div>
      {kind === 'request' ? (
        <>
          <div className="grid grid-cols-[7rem_1fr] gap-2">
            <Field label="Method">
              <select
                className={control}
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Address">
              <Input
                required
                placeholder="https://api.example.com/health"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Headers, one “Name: value” per line">
            <textarea
              rows={2}
              className={cn(control, 'h-auto py-1 font-mono')}
              value={headers}
              onChange={(e) => setHeaders(e.target.value)}
            />
          </Field>
          {!['GET', 'HEAD'].includes(method) && (
            <Field label="Body">
              <textarea
                rows={3}
                className={cn(control, 'h-auto py-1 font-mono')}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
          )}
          <Field label="Expected status (empty: any below 400)">
            <Input
              type="number"
              min={100}
              max={599}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            />
          </Field>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Shared collection">
            <select
              required
              className={control}
              value={collectionId}
              onChange={(e) => setCollection(e.target.value)}
            >
              <option value="">Choose…</option>
              {of('collection').map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Shared environment">
            <select
              className={control}
              value={environmentId}
              onChange={(e) => setEnvironment(e.target.value)}
            >
              <option value="">None</option>
              {of('environment').map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <Field label="Fail when slower than (ms, empty: no limit)">
        <Input type="number" min={1} value={slow} onChange={(e) => setSlow(e.target.value)} />
      </Field>
      <fieldset className="space-y-1 text-xs">
        <legend className="font-medium">Email when it goes down or recovers</legend>
        {members.value?.members.map((member) => (
          <label key={member.userId} className="mr-3 inline-flex items-center gap-1">
            <input
              type="checkbox"
              checked={alerts.includes(member.userId)}
              onChange={(event) =>
                setAlerts(
                  event.target.checked
                    ? [...alerts, member.userId]
                    : alerts.filter((id) => id !== member.userId),
                )
              }
            />
            {member.name}
          </label>
        ))}
      </fieldset>
      {limits.secretsAvailable ? (
        <>
          <Field label="Secrets, one “name=value” per line, used as {{name}}">
            <textarea
              rows={2}
              disabled={forget}
              className={cn(control, 'h-auto py-1 font-mono')}
              placeholder={stored.length ? `Stored: ${stored.join(', ')}. Empty keeps them.` : ''}
              value={secrets}
              onChange={(e) => setSecrets(e.target.value)}
            />
          </Field>
          {stored.length > 0 && (
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={forget}
                onChange={(e) => setForget(e.target.checked)}
              />
              Remove the stored secrets
            </label>
          )}
          <Note>
            Secrets are uploaded to the server, stored encrypted and never shown again. A monitor
            with secrets contacts only the hosts listed below.
          </Note>
          <Field label="Allowed hosts, separated by commas">
            <Input
              placeholder="api.example.com"
              value={hosts}
              onChange={(e) => setHosts(e.target.value)}
            />
          </Field>
        </>
      ) : (
        <Note>This server has no key for monitor secrets, so none can be stored.</Note>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={done}>
          Cancel
        </Button>
        <Button type="submit" variant="primary">
          Save monitor
        </Button>
      </div>
      {failed && <p className="text-xs text-danger">{failed}</p>}
    </form>
  )
}
