import type { ReportFormat, TreeNodeRecord } from '@flitzer/contracts'
import { Ban, Download, Play, Square, Upload, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { childrenOf } from '@/features/collections/tree'
import { notify } from '@/features/dialogs/prompts'
import { METHOD_COLOR } from '@/features/request/method'
import { LogList, TestList } from '@/features/response/TestsView'
import { MAX_DATA_BYTES, parseDataFile, type DataRow } from '@/features/testing/dataFile'
import { formatReport, summarize, type RunReport } from '@/features/testing/report'
import type { RequestReport } from '@/features/testing/runner'
import { cn } from '@/lib/utils'
import { unwrap, useLibrary } from '@/store/library'
import { useRunner } from '@/store/runner'

/** Requests under a node, in the order the tree shows them. */
function requestsUnder(nodes: TreeNodeRecord[], id: string): TreeNodeRecord[] {
  return childrenOf(nodes, id).flatMap((node) =>
    node.kind === 'request' ? [node] : requestsUnder(nodes, node.id),
  )
}

export function RunnerView({ targetId }: { targetId: string }) {
  const nodes = useLibrary((state) => state.nodes)
  const { running, stopping, error, report, total, close, start, stop, cancel } = useRunner()
  const target = nodes.find((node) => node.id === targetId)
  const requests = requestsUnder(nodes, targetId)

  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [iterations, setIterations] = useState('1')
  const [delay, setDelay] = useState('0')
  const [stopOnFailure, setStopOnFailure] = useState(false)
  const [keepVariables, setKeepVariables] = useState(true)
  const [file, setFile] = useState<{ name: string; rows: DataRow[] } | null>(null)

  const chosen = requests.filter((node) => !excluded.has(node.id))
  const count = Number(iterations)
  const delayMs = Number(delay)
  const valid = Number.isInteger(count) && count >= 1 && Number.isInteger(delayMs) && delayMs >= 0

  const toggle = (id: string) => {
    const next = new Set(excluded)
    if (!next.delete(id)) next.add(id)
    setExcluded(next)
  }

  const readData = async (chosenFile: File) => {
    try {
      if (chosenFile.size > MAX_DATA_BYTES) throw new Error('The data file is larger than 5 MB.')
      const rows = parseDataFile(chosenFile.name, await chosenFile.text())
      setFile({ name: chosenFile.name, rows })
      setIterations(String(rows.length))
    } catch (failure) {
      notify('Data file not used', failure instanceof Error ? failure.message : String(failure))
    }
  }

  return (
    <section aria-label="Collection runner" className="flex h-full min-h-0 flex-col">
      <header className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-xs">
        <h2 className="truncate font-medium">Run “{target?.name ?? 'deleted item'}”</h2>
        <Button variant="ghost" size="icon" aria-label="Close runner" onClick={close}>
          <X />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <form
          className="flex w-72 shrink-0 flex-col gap-3 overflow-auto border-r p-3 text-xs"
          onSubmit={(event) => {
            event.preventDefault()
            if (running || !valid || chosen.length === 0) return
            void start(
              chosen.map((node) => node.id),
              {
                iterations: count,
                delayMs,
                stopOnFailure,
                keepVariables,
                data: file?.rows ?? [],
              },
            )
          }}
        >
          <fieldset disabled={running} className="space-y-3">
            <div>
              <p className="pb-1 text-muted">Requests, in order</p>
              {requests.length === 0 && <p>This collection has no requests yet.</p>}
              <ul aria-label="Requests to run" className="max-h-48 overflow-auto">
                {requests.map((node) => (
                  <li key={node.id}>
                    <label className="flex items-center gap-2 py-0.5">
                      <input
                        type="checkbox"
                        className="size-3.5 accent-accent"
                        checked={!excluded.has(node.id)}
                        onChange={() => toggle(node.id)}
                      />
                      <span
                        className={cn(
                          'font-mono text-[10px] font-bold',
                          METHOD_COLOR[node.method!],
                        )}
                      >
                        {node.method}
                      </span>
                      <span className="truncate">{node.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <label className="block space-y-1 text-muted">
              Iterations
              <Input
                type="number"
                min={1}
                className="text-foreground"
                value={iterations}
                onChange={(event) => setIterations(event.target.value)}
              />
            </label>
            <label className="block space-y-1 text-muted">
              Delay between requests (ms)
              <Input
                type="number"
                min={0}
                className="text-foreground"
                value={delay}
                onChange={(event) => setDelay(event.target.value)}
              />
            </label>
            <div className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2 text-muted hover:text-foreground">
                <Upload className="size-3.5" />
                Data file (CSV or JSON)
                <input
                  type="file"
                  accept=".csv,.json"
                  className="sr-only"
                  onChange={(event) => {
                    const chosenFile = event.target.files?.[0]
                    event.target.value = ''
                    if (chosenFile) void readData(chosenFile)
                  }}
                />
              </label>
              {file && (
                <p className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {file.name}: {file.rows.length} rows
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove data file"
                    onClick={() => setFile(null)}
                  >
                    <X />
                  </Button>
                </p>
              )}
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-3.5 accent-accent"
                checked={stopOnFailure}
                onChange={(event) => setStopOnFailure(event.target.checked)}
              />
              Stop on first failure
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-3.5 accent-accent"
                checked={keepVariables}
                onChange={(event) => setKeepVariables(event.target.checked)}
              />
              Save variable changes
            </label>
          </fieldset>
          {running ? (
            <div className="flex gap-2">
              <Button disabled={stopping} onClick={stop}>
                <Square />
                Stop
              </Button>
              <Button className="text-danger" onClick={cancel}>
                <Ban />
                Cancel
              </Button>
            </div>
          ) : (
            <Button type="submit" variant="primary" disabled={!valid || chosen.length === 0}>
              <Play />
              Run
            </Button>
          )}
        </form>
        <div className="min-w-0 flex-1 overflow-auto p-3 text-xs">
          {error && (
            <p role="alert" className="pb-2 text-danger">
              {error}
            </p>
          )}
          {running && (
            <p role="status" className="pb-2 text-muted">
              {stopping ? 'Stopping after this request…' : 'Running…'} {report?.results.length ?? 0}{' '}
              of {total}
            </p>
          )}
          {!report && !running && !error && (
            <p className="text-muted">Results appear here when you run.</p>
          )}
          {report && <Results report={report} running={running} />}
        </div>
      </div>
    </section>
  )
}

const END_LABEL = { finished: 'Finished', stopped: 'Stopped', cancelled: 'Cancelled' }

function Results({ report, running }: { report: RunReport; running: boolean }) {
  const totals = summarize(report.results)
  const [failedOnly, setFailedOnly] = useState(false)

  const save = async (format: ReportFormat) => {
    try {
      await unwrap(
        window.flitzer.reports.save({
          format,
          name: `${report.name} report`,
          content: formatReport(report, format),
        }),
      )
    } catch (failure) {
      notify('Report not saved', failure instanceof Error ? failure.message : String(failure))
    }
  }

  return (
    <div className="space-y-3">
      <p aria-label="Run summary" className="font-medium">
        {!running && `${END_LABEL[report.end]}: `}
        {totals.requests} requests, {totals.failedRequests} failed · {totals.passedTests} of{' '}
        {totals.tests} tests passed
        {totals.skippedTests > 0 && `, ${totals.skippedTests} skipped`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-3.5 accent-accent"
            checked={failedOnly}
            onChange={(event) => setFailedOnly(event.target.checked)}
          />
          Failed only
        </label>
        {!running &&
          (['html', 'json', 'xml'] as const).map((format) => (
            <Button key={format} variant="ghost" onClick={() => void save(format)}>
              <Download />
              {format === 'xml' ? 'JUnit XML' : format.toUpperCase()}
            </Button>
          ))}
      </div>
      <ul aria-label="Run results" className="space-y-1">
        {report.results.map((result, index) =>
          failedOnly && result.passed ? null : <Result key={index} result={result} />,
        )}
      </ul>
    </div>
  )
}

function Result({ result }: { result: RequestReport }) {
  return (
    <li className="rounded-md border">
      <details open={!result.passed}>
        <summary className="flex cursor-pointer items-center gap-2 px-2 py-1.5">
          <span className={cn('font-medium', result.passed ? 'text-success' : 'text-danger')}>
            {result.passed ? 'Passed' : 'Failed'}
          </span>
          <span
            className={cn('font-mono text-[10px] font-bold', METHOD_COLOR[result.method as 'GET'])}
          >
            {result.method}
          </span>
          <span className="min-w-0 flex-1 truncate">{result.name}</span>
          <span className="text-muted">
            #{result.iteration + 1} · {result.httpStatus ?? 'no response'}
            {result.durationMs !== null && ` · ${result.durationMs} ms`}
          </span>
        </summary>
        <div className="space-y-2 border-t p-2">
          <p className="font-mono break-all text-muted">{result.url}</p>
          {result.error && <p className="text-danger">{result.error}</p>}
          {result.tests.length > 0 && <TestList tests={result.tests} />}
          {result.logs.length > 0 && <LogList logs={result.logs} />}
          {result.responseExcerpt && (
            <pre className="max-h-40 overflow-auto rounded bg-elevated p-2 whitespace-pre-wrap">
              {result.responseExcerpt}
            </pre>
          )}
        </div>
      </details>
    </li>
  )
}
