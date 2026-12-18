/** Executes a request: builds it, follows redirects, decodes and measures the response. */
import type { IncomingMessage } from 'node:http'
import { performance } from 'node:perf_hooks'
import type { Readable } from 'node:stream'
import zlib from 'node:zlib'
import type {
  ExecutionResult,
  HttpRequest,
  HttpResponse,
  Progress,
  RequestPhase,
  StoredCookie,
} from '@flitzer/contracts'
import { encodeBody, type EncodedBody } from './body'
import { SessionCookies } from './cookies'
import { classifyError, EngineError } from './errors'
import { FileRegistry, type FileStore } from './files'
import {
  addIfMissing,
  hasHeader,
  headerBytes,
  toHeaders,
  withoutHeaders,
  type Header,
} from './headers'
import { parseProxy } from './proxy'
import { BodyStore } from './store'
import { sendHop, type Hop, type NetworkGuard } from './transport'
import { systemTrust } from './trust'
import { buildUrl } from './url'

export interface EngineOptions {
  /** Where large response bodies are written. Emptied by `dispose`. */
  bodyDirectory: string
  userAgent: string
  /** Trusted certificate authorities. Defaults to Node's list plus the operating system's. */
  ca?: string[]
  previewBytes?: number
  /** Remembers chosen upload files. In memory unless given. */
  files?: FileStore
  maxBodyBytes?: number
  /** Where requests may connect. Anywhere unless given. */
  guard?: NetworkGuard
  /** The app's proxy for an address, used when the request names none. */
  proxyFor?: (url: URL) => Promise<string | null>
}

export type ProgressListener = (progress: Omit<Progress, 'executionId'>) => void

const REDIRECTS = new Set([301, 302, 303, 307, 308])

function decoderFor(encoding: string) {
  switch (encoding.trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return zlib.createGunzip()
    case 'deflate':
      return zlib.createInflate()
    case 'br':
      return zlib.createBrotliDecompress()
    case 'zstd':
      return zlib.createZstdDecompress()
    default:
      return null
  }
}

function pairs(raw: string[]): Header[] {
  const headers: Header[] = []
  for (let i = 0; i < raw.length; i += 2) headers.push([raw[i]!, raw[i + 1]!])
  return headers
}

/** UTF-8 if the bytes are valid text, ignoring a character cut off at the end of a preview. */
function toPreview(data: Buffer, truncated: boolean) {
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const text = decoder.decode(data, { stream: truncated })
    if (!text.includes('\u0000')) return { preview: text, encoding: 'utf8' as const }
  } catch {
    // Not text.
  }
  return { preview: data.toString('base64'), encoding: 'base64' as const }
}

export class HttpEngine {
  private readonly cookies = new SessionCookies()
  private readonly files: FileRegistry
  private readonly bodies: BodyStore
  private readonly running = new Map<string, AbortController>()
  private readonly options: Required<Omit<EngineOptions, 'guard' | 'proxyFor'>> &
    Pick<EngineOptions, 'guard' | 'proxyFor'>

  constructor(options: EngineOptions) {
    this.options = {
      ca: options.ca ?? systemTrust(),
      previewBytes: 1024 * 1024,
      maxBodyBytes: 512 * 1024 * 1024,
      ...options,
    } as Required<EngineOptions>
    this.files = new FileRegistry(options.files)
    this.bodies = new BodyStore(options.bodyDirectory, this.options.previewBytes)
  }

  /** Never rejects: every failure is reported in the result. */
  async execute(request: HttpRequest, onProgress?: ProgressListener): Promise<ExecutionResult> {
    const { executionId, settings } = request
    if (this.running.has(executionId)) {
      const error = new EngineError('INVALID_REQUEST', 'This request is already running')
      return { status: 'failed', error: error.toJSON() }
    }
    const controller = new AbortController()
    this.running.set(executionId, controller)

    let timedOut = false
    const timer = settings.timeoutMs
      ? setTimeout(() => {
          timedOut = true
          controller.abort()
        }, settings.timeoutMs)
      : undefined

    let phase: RequestPhase | null = null
    try {
      const response = await this.run(
        request,
        controller.signal,
        (next) => (phase = next),
        onProgress,
      )
      return { status: 'completed', response }
    } catch (caught) {
      let error = classifyError(caught, phase)
      // An abort surfaces as whatever the socket was doing; report why we aborted instead.
      if (timedOut) {
        error = new EngineError('TIMEOUT', `Timed out after ${settings.timeoutMs} ms`, phase)
      } else if (controller.signal.aborted) {
        error = new EngineError('CANCELLED', 'The request was cancelled', phase)
      }
      return { status: 'failed', error: error.toJSON() }
    } finally {
      clearTimeout(timer)
      this.running.delete(executionId)
    }
  }

  /** Makes a file the user chose available to requests, without exposing its path. */
  registerFile(filePath: string) {
    return this.files.register(filePath)
  }

  cancel(executionId: string): boolean {
    const controller = this.running.get(executionId)
    controller?.abort()
    return controller !== undefined
  }

  async readBody(bodyId: string, offset: number, length: number) {
    return this.bodies.read(bodyId, offset, length)
  }

  listCookies(): Promise<StoredCookie[]> {
    return this.cookies.list()
  }

  clearCookies(): Promise<void> {
    return this.cookies.clear()
  }

  /** Cancels everything and deletes stored bodies. */
  async dispose(): Promise<void> {
    for (const controller of this.running.values()) controller.abort()
    await this.bodies.clear()
  }

  private async run(
    request: HttpRequest,
    signal: AbortSignal,
    onPhase: (phase: RequestPhase) => void,
    onProgress?: ProgressListener,
  ): Promise<HttpResponse> {
    const { settings } = request
    const started = performance.now()
    const own = parseProxy(settings.proxyUrl)
    let url = buildUrl(request.url, request.query)
    let method: string = request.method
    let body = await encodeBody(request.body, (id) => this.files.read(id))
    let userHeaders = toHeaders(request.headers)
    const redirects: HttpResponse['redirects'] = []

    if (url.username) {
      const pair = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
      addIfMissing(userHeaders, 'Authorization', `Basic ${Buffer.from(pair).toString('base64')}`)
      url.username = ''
      url.password = ''
    }

    for (;;) {
      const headers = await this.headersFor(url, method, userHeaders, body, settings.useCookies)
      onProgress?.({ stage: redirects.length ? 'waiting' : 'sending', receivedBytes: 0 })
      // Asked per address, so that bypass rules apply to each redirect.
      const proxy =
        own ??
        (this.options.proxyFor && !this.options.guard
          ? parseProxy(await this.options.proxyFor(url))
          : null)
      const hop = await sendHop({
        method,
        url,
        headers,
        body: body?.data ?? null,
        verifyTls: settings.verifyTls,
        ca: this.options.ca,
        proxy,
        guard: this.options.guard,
        signal,
        onPhase: (phase) => {
          onPhase(phase)
          if (phase === 'response') onProgress?.({ stage: 'waiting', receivedBytes: 0 })
        },
      })

      const status = hop.response.statusCode ?? 0
      if (settings.useCookies) {
        await this.cookies.remember(url, hop.response.headers['set-cookie'] ?? [])
      }

      const location = hop.response.headers.location
      if (!settings.followRedirects || !REDIRECTS.has(status) || !location) {
        return this.collect(
          { hop, url, method, headers, body, redirects, started },
          signal,
          onProgress,
          Boolean(proxy),
        )
      }

      hop.response.destroy()
      if (redirects.length >= settings.maxRedirects) {
        throw new EngineError('TOO_MANY_REDIRECTS', `Stopped after ${redirects.length} redirects`)
      }
      const next = buildUrl(new URL(location, url).href, [])
      redirects.push({ status, url: url.href, location: next.href })

      // Browser behavior: 303 always becomes GET; 301 and 302 do so for POST.
      if ((status === 303 && method !== 'HEAD') || (status < 303 && method === 'POST')) {
        method = 'GET'
        body = null
        userHeaders = withoutHeaders(userHeaders, 'content-type', 'content-length')
      }
      // Credentials belong to the origin they were written for.
      if (next.origin !== url.origin) {
        userHeaders = withoutHeaders(
          userHeaders,
          'authorization',
          'cookie',
          'proxy-authorization',
          'host',
        )
      }
      url = next
    }
  }

  private async headersFor(
    url: URL,
    method: string,
    userHeaders: Header[],
    body: EncodedBody | null,
    useCookies: boolean,
  ): Promise<Header[]> {
    const headers = [...userHeaders]
    if (!hasHeader(headers, 'host')) headers.unshift(['Host', url.host])
    addIfMissing(headers, 'User-Agent', this.options.userAgent)
    addIfMissing(headers, 'Accept', '*/*')
    addIfMissing(headers, 'Accept-Encoding', 'gzip, deflate, br, zstd')

    if (useCookies && !hasHeader(headers, 'cookie')) {
      const cookie = await this.cookies.headerFor(url)
      if (cookie) headers.push(['Cookie', cookie])
    }
    if (body?.contentType) addIfMissing(headers, 'Content-Type', body.contentType)

    // The length is always ours: a stale one typed by hand would corrupt the request.
    const sized = withoutHeaders(headers, 'content-length', 'transfer-encoding')
    if (body) sized.push(['Content-Length', String(body.data.length)])
    else if (['POST', 'PUT', 'PATCH'].includes(method)) sized.push(['Content-Length', '0'])
    return sized
  }

  private async collect(
    exchange: {
      hop: Hop
      url: URL
      method: string
      headers: Header[]
      body: EncodedBody | null
      redirects: HttpResponse['redirects']
      started: number
    },
    signal: AbortSignal,
    onProgress: ProgressListener | undefined,
    viaProxy: boolean,
  ): Promise<HttpResponse> {
    const { hop, url, method, headers, redirects, started } = exchange
    const { response } = hop
    const status = response.statusCode ?? 0
    const downloadStarted = performance.now()
    const writer = this.bodies.create()
    let wireBytes = 0
    let incomplete = false

    try {
      const source = this.decode(response, method, status, (bytes) => (wireBytes += bytes))
      let reported = 0
      for await (const chunk of source as AsyncIterable<Buffer>) {
        const room = this.options.maxBodyBytes - writer.size
        await writer.write(chunk.length > room ? chunk.subarray(0, room) : chunk)
        if (writer.size - reported >= 256 * 1024) {
          reported = writer.size
          onProgress?.({ stage: 'receiving', receivedBytes: writer.size })
        }
        if (chunk.length > room) {
          incomplete = true
          break
        }
      }
      if (signal.aborted) throw new EngineError('CANCELLED', 'The request was cancelled')
      if (!incomplete && !response.complete) {
        throw new EngineError(
          'CONNECTION',
          'The connection closed before the response ended',
          'download',
        )
      }
      const downloadMs = performance.now() - downloadStarted
      const preview = writer.preview()
      const previewTruncated = writer.size > preview.length
      await this.bodies.keep(writer)

      const responseHeaders = pairs(response.rawHeaders)
      return {
        status,
        statusText: response.statusMessage ?? '',
        httpError: status >= 500 ? 'server' : status >= 400 ? 'client' : null,
        httpVersion: response.httpVersion,
        url: url.href,
        headers: responseHeaders,
        requestHeaders: headers,
        redirects,
        body: {
          id: writer.id,
          ...toPreview(preview, previewTruncated),
          previewTruncated,
          sizeBytes: writer.size,
          incomplete,
        },
        sizes: {
          requestHeaderBytes: headerBytes(
            `${method} ${url.pathname}${url.search} HTTP/1.1`,
            headers,
          ),
          requestBodyBytes: exchange.body?.data.length ?? 0,
          responseHeaderBytes: headerBytes(
            `HTTP/${response.httpVersion} ${status} ${response.statusMessage ?? ''}`,
            responseHeaders,
          ),
          responseWireBytes: wireBytes,
        },
        timings: { ...hop.marks, downloadMs, totalMs: performance.now() - started },
        tls: hop.tls,
        viaProxy,
      }
    } catch (error) {
      await writer.discard()
      throw error
    } finally {
      response.destroy()
    }
  }

  private decode(
    response: IncomingMessage,
    method: string,
    status: number,
    count: (bytes: number) => void,
  ): Readable {
    const hasBody = method !== 'HEAD' && status !== 204 && status !== 304
    const decoder = hasBody ? decoderFor(response.headers['content-encoding'] ?? '') : null
    response.on('data', (chunk: Buffer) => count(chunk.length))
    if (!decoder) return response
    response.on('error', (error) => decoder.destroy(error))
    response.on('aborted', () =>
      decoder.destroy(new EngineError('CONNECTION', 'The connection closed early', 'download')),
    )
    return response.pipe(decoder)
  }
}
