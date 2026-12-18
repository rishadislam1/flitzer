/** Looking closer at a response: how it went, how it differs from another, and taking it away. */
import type { HttpResponse, RequestDefinition } from '@flitzer/contracts'
import {
  redactHeaders,
  redactJson,
  redactRequest,
  toCurl,
  toFetch,
  toHar,
  type ExportedRequest,
} from '@flitzer/runner'
import { compareResponses } from '@flitzer/versioning'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { DiffView } from '@/features/developer/DiffView'
import { unwrap } from '@/store/library'
import { snapshot, text, useBaseline } from './baseline'
import { formatSize, formatTime } from './format'

export function CompareDialog({ response, close }: { response: HttpResponse; close: () => void }) {
  const baseline = useBaseline((state) => state.baseline)!
  const result = compareResponses(baseline, snapshot(response))
  const signed = (value: number) => (value > 0 ? `+${value}` : String(value))

  return (
    <Modal title="Compare responses" onClose={close} className="w-[46rem]">
      <p className="truncate text-xs text-muted">Baseline: {baseline.label}</p>
      <ul aria-label="Differences" className="space-y-0.5 text-xs">
        <li>
          Status {baseline.status} → {response.status}
          {!result.statusChanged && ' (same)'}
        </li>
        <li>
          Time {signed(result.timeDeltaMs)} ms · Size {signed(result.sizeDeltaBytes)} bytes
        </li>
        {result.headers.map((header) => (
          <li key={header.name} className="font-mono break-all">
            {header.name}: {header.before ?? '(absent)'} → {header.after ?? '(absent)'}
          </li>
        ))}
      </ul>
      {result.sameBody ? (
        <p className="text-xs text-success">The bodies are the same.</p>
      ) : (
        <DiffView lines={result.body} />
      )}
      {response.body.previewTruncated && (
        <p className="text-xs text-warning">Only the first part of a large body is compared.</p>
      )}
    </Modal>
  )
}

const BODY_TYPES = ['json', 'xml', 'text', 'graphql']

/** What was sent, taken from the answer, with the body as typed. */
function exported(definition: RequestDefinition, response: HttpResponse): ExportedRequest {
  const { body } = definition
  return {
    method: definition.method,
    url: response.url,
    headers: response.requestHeaders,
    body: BODY_TYPES.includes(body.type)
      ? body.text
      : body.type === 'urlencoded'
        ? new URLSearchParams(
            body.fields.filter((f) => f.enabled && f.key).map((f) => [f.key, f.value]),
          ).toString()
        : body.type === 'none'
          ? null
          : `(${body.type} body not included)`,
  }
}

export function ExportDialog({
  definition,
  response,
  close,
}: {
  definition: RequestDefinition
  response: HttpResponse
  close: () => void
}) {
  const [credentials, setCredentials] = useState(false)
  const [note, setNote] = useState('')
  const sent = exported(definition, response)
  const request = credentials ? sent : redactRequest(sent)
  const answer = {
    status: response.status,
    statusText: response.statusText,
    httpVersion: response.httpVersion,
    headers: credentials ? response.headers : redactHeaders(response.headers),
    body: credentials ? text(response) : redactJson(text(response)),
    sizeBytes: response.body.sizeBytes,
    timeMs: response.timings.totalMs,
  }

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setNote(`${what} copied.`)
    } catch {
      setNote('The clipboard is not available.')
    }
  }
  const save = async (extension: 'har' | 'json', content: string) => {
    try {
      const saved = await unwrap(
        window.flitzer.developer.saveText({ name: 'request', extension, content }),
      )
      setNote(saved ? 'Saved.' : '')
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <Modal title="Export request and response" onClose={close} className="w-[40rem]">
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={credentials}
          onChange={(event) => setCredentials(event.target.checked)}
        />
        Include credentials (tokens, cookies, keys)
      </label>
      <pre
        aria-label="Preview"
        className="max-h-48 overflow-auto rounded-md border p-2 font-mono text-[11px]"
      >
        {toCurl(request)}
      </pre>
      <div className="flex flex-wrap gap-1">
        <Button onClick={() => void copy(toCurl(request), 'cURL command')}>Copy as cURL</Button>
        <Button onClick={() => void copy(toFetch(request), 'fetch call')}>Copy as fetch</Button>
        <Button onClick={() => void save('har', toHar(request, answer, new Date().toISOString()))}>
          Save HAR
        </Button>
        <Button
          onClick={() => void save('json', JSON.stringify({ request, response: answer }, null, 2))}
        >
          Save JSON
        </Button>
      </div>
      <p role="status" className="text-xs text-muted">
        {note}
      </p>
    </Modal>
  )
}

export function DebugView({ response }: { response: HttpResponse }) {
  const { timings, redirects, requestHeaders, tls, sizes } = response
  const phases = (
    [
      ['DNS lookup', timings.dnsMs],
      ['TCP connect', timings.connectMs],
      ['TLS handshake', timings.tlsMs],
      ['Waiting (first byte)', timings.firstByteMs],
      ['Download', timings.downloadMs],
    ] as const
  ).flatMap(([label, value]) => (value === null ? [] : [{ label, value }]))
  const longest = Math.max(1, ...phases.map((phase) => phase.value))
  const [reveal, setReveal] = useState(false)
  const shown = reveal ? requestHeaders : redactHeaders(requestHeaders)

  return (
    <div className="space-y-3 p-3 text-xs">
      <section aria-label="Timeline" className="space-y-1">
        <h3 className="font-medium">Timeline · {formatTime(timings.totalMs)} in all</h3>
        {phases.map((phase) => (
          <div key={phase.label} className="flex items-center gap-2">
            <span className="w-36 text-muted">{phase.label}</span>
            <span className="h-2 flex-1">
              <span
                className="block h-2 min-w-px rounded bg-accent"
                style={{ width: `${(phase.value / longest) * 100}%` }}
              />
            </span>
            <span className="w-16 text-right font-mono">{formatTime(phase.value)}</span>
          </div>
        ))}
      </section>
      <section aria-label="Sent request">
        <h3 className="font-medium">Sent</h3>
        <p className="font-mono break-all">
          {reveal
            ? response.url
            : redactRequest({ method: '', url: response.url, headers: [], body: null }).url}
        </p>
        {shown.map(([name, value], index) => (
          <p key={index} className="font-mono break-all text-muted">
            {name}: {value}
          </p>
        ))}
        <Button variant="ghost" onClick={() => setReveal(!reveal)}>
          {reveal ? 'Hide credentials' : 'Show credentials'}
        </Button>
      </section>
      {redirects.length > 0 && (
        <section aria-label="Redirects">
          <h3 className="font-medium">Redirects</h3>
          {redirects.map((redirect, index) => (
            <p key={index} className="font-mono break-all text-muted">
              {redirect.status} {redirect.url} → {redirect.location}
            </p>
          ))}
        </section>
      )}
      <section aria-label="Connection">
        <h3 className="font-medium">Connection</h3>
        <p className="text-muted">
          HTTP {response.httpVersion} · sent headers {formatSize(sizes.requestHeaderBytes)} ·
          received {formatSize(sizes.responseWireBytes)}
        </p>
        {tls && (
          <p className="break-all text-muted">
            {tls.protocol} {tls.cipher} · {tls.subject} issued by {tls.issuer} · valid to{' '}
            {tls.validTo}
          </p>
        )}
      </section>
    </div>
  )
}
