import type { HttpError, HttpResponse, Progress, RequestDefinition } from '@flitzer/contracts'
import { Ban, BookmarkPlus, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Execution } from '@/store/execution'
import { BodyView } from './BodyView'
import { responseCookies } from './content'
import { CookiesView } from './CookiesView'
import { formatSize, formatTime } from './format'
import { GraphqlView } from './GraphqlView'
import { parseJson } from './json'
import { Table } from './Table'
import { openDialog } from '@/store/dialogs'
import { toBaseline, useBaseline } from './baseline'
import { CompareDialog, DebugView, ExportDialog } from './tools'
import { LogList, TestList } from './TestsView'
import type { ScriptReport } from '@/store/execution'

const ERROR_TITLES: Record<HttpError['code'], string> = {
  INVALID_REQUEST: 'The request is not valid',
  DNS: 'Could not find the server',
  CONNECTION: 'Could not connect',
  TLS: 'Secure connection failed',
  TIMEOUT: 'The request timed out',
  CANCELLED: 'Request cancelled',
  PROXY: 'The proxy failed',
  TOO_MANY_REDIRECTS: 'Too many redirects',
  PROTOCOL: 'The server sent an invalid response',
  RESPONSE_BODY: 'The response body could not be read',
  UNKNOWN: 'The request failed',
}

export function ResponsePanel({
  execution,
  onCancel,
  onRetry,
  onSaveExample,
  graphql,
  definition,
}: {
  /** The request, for exporting what was sent. */
  definition?: RequestDefinition
  /** The request is a GraphQL one, so its answer gets a view of its own. */
  graphql?: boolean
  execution: Execution | undefined
  onCancel: () => void
  onRetry: () => void
  onSaveExample?: (response: HttpResponse) => void
}) {
  const result = execution?.status === 'done' ? execution.result : undefined
  const response = result?.status === 'completed' ? result.response : undefined
  const error = result?.status === 'failed' ? result.error : undefined
  const scripts = execution?.scripts

  return (
    <section aria-label="Response" className="flex h-full flex-col">
      <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b px-3 text-xs">
        <h2 className="font-medium">Response</h2>
        {response && (
          <div className="flex min-w-0 items-center gap-3">
            {onSaveExample && (
              <Button variant="ghost" onClick={() => onSaveExample(response)}>
                <BookmarkPlus />
                Save as example
              </Button>
            )}
            {definition && <Tools definition={definition} response={response} />}
            <Summary response={response} />
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        {!execution && (
          <EmptyState
            icon={Send}
            title="No response yet"
            description="Send a request to see its status, time, size, headers and body here."
          />
        )}
        {execution?.status === 'loading' && (
          <div className="flex h-full flex-col items-center justify-center">
            <div>
              <LoadingState label={loadingLabel(execution.progress)} />
            </div>
            <Button onClick={onCancel}>Cancel request</Button>
          </div>
        )}
        {execution?.status === 'invalid' && (
          <ErrorState title="Nothing was sent" message={execution.message} onRetry={onRetry} />
        )}
        {error?.code === 'CANCELLED' && (
          <EmptyState icon={Ban} title={ERROR_TITLES.CANCELLED} description="No response was kept.">
            <Button onClick={onRetry}>Send again</Button>
          </EmptyState>
        )}
        {error && error.code !== 'CANCELLED' && (
          <ErrorState
            title={ERROR_TITLES[error.code]}
            message={[error.message, error.cause].filter(Boolean).join(' · ')}
            onRetry={onRetry}
          />
        )}
        {response && (
          <Details key={response.body.id} response={response} scripts={scripts} graphql={graphql} />
        )}
        {/* With no response there are no tabs, but what the scripts said still matters. */}
        {!response && scripts && (
          <div className="p-3 text-xs">
            <ScriptOutput scripts={scripts} />
          </div>
        )}
      </div>
    </section>
  )
}

function Tools({
  definition,
  response,
}: {
  definition: RequestDefinition
  response: HttpResponse
}) {
  const baseline = useBaseline((state) => state.baseline)
  return (
    <>
      <Button
        variant="ghost"
        onClick={() => useBaseline.setState({ baseline: toBaseline(response) })}
      >
        Set baseline
      </Button>
      <Button
        variant="ghost"
        disabled={!baseline}
        onClick={() => openDialog((close) => <CompareDialog response={response} close={close} />)}
      >
        Compare
      </Button>
      <Button
        variant="ghost"
        onClick={() =>
          openDialog((close) => (
            <ExportDialog definition={definition} response={response} close={close} />
          ))
        }
      >
        Export
      </Button>
    </>
  )
}

function loadingLabel(progress: Progress | undefined) {
  if (progress?.stage === 'receiving') return `Receiving… ${formatSize(progress.receivedBytes)}`
  return 'Waiting for the response…'
}

function Summary({ response }: { response: HttpResponse }) {
  const { timings, sizes } = response
  const timing = (
    [
      ['DNS', timings.dnsMs],
      ['Connect', timings.connectMs],
      ['TLS', timings.tlsMs],
      ['First byte', timings.firstByteMs],
      ['Download', timings.downloadMs],
    ] as const
  )
    .flatMap(([label, value]) => (value === null ? [] : `${label}: ${formatTime(value)}`))
    .join('\n')

  return (
    <dl className="flex gap-4 overflow-hidden font-mono whitespace-nowrap">
      <Metric
        label="Status"
        value={`${response.status} ${response.statusText}`}
        tone={response.status < 400 ? 'text-success' : 'text-danger'}
      />
      <Metric label="Time" value={formatTime(timings.totalMs)} title={timing} />
      <Metric
        label="Size"
        value={formatSize(response.body.sizeBytes)}
        title={`Headers: ${formatSize(sizes.responseHeaderBytes)}\nBody as received: ${formatSize(sizes.responseWireBytes)}`}
      />
    </dl>
  )
}

function ScriptOutput({ scripts }: { scripts: ScriptReport }) {
  return (
    <div className="space-y-2">
      {scripts.error && (
        <p role="alert" className="text-danger">
          {scripts.error}
        </p>
      )}
      <TestList tests={scripts.tests} />
      <LogList logs={scripts.logs} />
    </div>
  )
}

function Details({
  response,
  scripts,
  graphql,
}: {
  response: HttpResponse
  scripts?: ScriptReport
  graphql?: boolean
}) {
  const answer =
    graphql && response.body.encoding !== 'base64' && !response.body.previewTruncated
      ? parseJson(response.body.preview)
      : undefined
  const cookies = responseCookies(response).length
  const { tls, redirects } = response
  const tests = scripts?.tests ?? []
  const passed = tests.filter((test) => test.status === 'passed').length

  return (
    <Tabs className="h-full" defaultValue={answer ? 'graphql' : 'body'}>
      <TabsList aria-label="Response sections">
        {answer && <TabsTrigger value="graphql">GraphQL</TabsTrigger>}
        <TabsTrigger value="body">Body</TabsTrigger>
        <TabsTrigger value="headers">Headers ({response.headers.length})</TabsTrigger>
        <TabsTrigger value="debug">Debug</TabsTrigger>
        <TabsTrigger value="cookies">Cookies{cookies > 0 && ` (${cookies})`}</TabsTrigger>
        {scripts && (
          <TabsTrigger value="tests">
            Tests
            {tests.length > 0 && ` (${passed}/${tests.length})`}
            {(scripts.error || tests.some((test) => test.status === 'failed')) && (
              <span className="ml-1 text-danger">●</span>
            )}
          </TabsTrigger>
        )}
      </TabsList>
      {tls && !tls.authorized && (
        <p role="alert" className="px-3 pt-2 text-xs text-danger">
          The server certificate is not trusted ({tls.authorizationError}). Verification is off.
        </p>
      )}
      {redirects.length > 0 && (
        <p className="truncate px-3 pt-2 text-xs text-muted" title={response.url}>
          Redirected {redirects.length}× to {response.url}
        </p>
      )}
      {answer && (
        <TabsContent value="graphql">
          <GraphqlView body={answer.value} />
        </TabsContent>
      )}
      <TabsContent value="debug">
        <DebugView response={response} />
      </TabsContent>
      <TabsContent value="body">
        <BodyView response={response} />
      </TabsContent>
      <TabsContent value="headers" className="p-3 text-xs">
        <Table columns={['Name', 'Value']} rows={response.headers} />
      </TabsContent>
      <TabsContent value="cookies">
        <CookiesView response={response} />
      </TabsContent>
      {scripts && (
        <TabsContent value="tests" className="p-3 text-xs">
          <ScriptOutput scripts={scripts} />
        </TabsContent>
      )}
    </Tabs>
  )
}

function Metric(props: { label: string; value: string; tone?: string; title?: string }) {
  return (
    <div className="flex gap-1.5" title={props.title}>
      <dt className="text-muted">{props.label}</dt>
      <dd className={props.tone}>{props.value}</dd>
    </div>
  )
}
