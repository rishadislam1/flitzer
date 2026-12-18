/**
 * A mock server for one collection. It listens on the loopback address only, answers from
 * saved examples, runs no scripts and keeps no headers or bodies of what it receives.
 */
import type { MockConfig, MockStatus } from '@flitzer/contracts'
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chooseExample, findRoute, type Route } from './routes'

export * from './routes'

const HOST = '127.0.0.1'
const LOG_LIMIT = 200
/** Headers that describe the connection or the saved transfer, not the mocked answer. */
const SKIPPED = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'date',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
])

export interface MockServerOptions {
  config: MockConfig
  /** Read on every request, so edits to examples apply without a restart. */
  routes: () => Route[]
  /** Values for `{{name}}` in bodies, besides the path parameters. Never secrets. */
  variables?: () => Record<string, string>
}

export interface MockServer {
  url: string
  port: number
  log: () => MockStatus['log']
  close: () => Promise<void>
}

const digest = (value: string) => createHash('sha256').update(value).digest()

export async function startMockServer(options: MockServerOptions): Promise<MockServer> {
  const { config } = options
  const log: MockStatus['log'] = []
  const timers = new Set<ReturnType<typeof setTimeout>>()

  const handle = (request: IncomingMessage, response: ServerResponse) => {
    const method = request.method ?? 'GET'
    const [path = '/', search = ''] = (request.url ?? '/').split(/\?(.*)/s)
    const record = (status: number) => {
      log.push({ at: new Date().toISOString(), method, path: path.slice(0, 500), status })
      if (log.length > LOG_LIMIT) log.shift()
    }
    const send = (status: number, headers: [string, string][], body: string) => {
      record(status)
      response.statusCode = status
      for (const [name, value] of headers) {
        try {
          response.appendHeader(name, value)
        } catch {
          // A saved header Node refuses to send is left out.
        }
      }
      if (config.cors) {
        response.setHeader('Access-Control-Allow-Origin', '*')
        response.setHeader('Access-Control-Expose-Headers', '*')
      }
      response.end(method === 'HEAD' || status === 204 || status === 304 ? undefined : body)
    }
    const problem = (status: number, error: string, extra: [string, string][] = []) =>
      send(status, [['Content-Type', 'application/json'], ...extra], JSON.stringify({ error }))

    // Nothing is read from the request body.
    request.resume()

    // A web page that points its own host name at this address (DNS rebinding) is refused.
    const host = (request.headers.host ?? '').replace(/:\d+$/, '').toLowerCase()
    if (host !== HOST && host !== 'localhost') return problem(403, 'Unknown host')

    if (config.cors && method === 'OPTIONS' && request.headers.origin) {
      return send(
        204,
        [
          ['Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'],
          [
            'Access-Control-Allow-Headers',
            request.headers['access-control-request-headers'] ?? '*',
          ],
        ],
        '',
      )
    }
    if (config.accessKey) {
      const given = String(request.headers['x-mock-key'] ?? '')
      if (!timingSafeEqual(digest(given), digest(config.accessKey))) {
        return problem(401, 'Send the access key in the x-mock-key header')
      }
    }

    const found = findRoute(options.routes(), method, path)
    if (!('route' in found)) {
      return found.allowed.length
        ? problem(405, 'No mock for this method', [['Allow', found.allowed.join(', ')]])
        : problem(404, 'No mock for this path')
    }
    const example = chooseExample(
      found.route.examples,
      {
        name: request.headers['x-mock-response-name'] as string | undefined,
        status: request.headers['x-mock-response-code'] as string | undefined,
      },
      new URLSearchParams(search),
    )
    if (!example) return problem(404, 'No example matches what was asked for')

    const values = { ...options.variables?.(), ...found.params }
    const body = example.body.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, name: string) =>
      Object.hasOwn(values, name) ? values[name]! : whole,
    )
    const headers = example.headers
      .filter((row) => row.enabled && row.key && !SKIPPED.has(row.key.toLowerCase()))
      .map((row): [string, string] => [row.key, row.value])
    const delay = Math.min(30_000, example.delayMs || config.delayMs)
    if (!delay) return send(example.status, headers, body)
    const timer = setTimeout(() => {
      timers.delete(timer)
      send(example.status, headers, body)
    }, delay)
    timers.add(timer)
  }

  const server = createServer((request, response) => {
    try {
      handle(request, response)
    } catch {
      response.statusCode = 500
      response.end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        new Error(
          error.code === 'EADDRINUSE'
            ? `Port ${config.port} is already in use.`
            : `The mock server could not start (${error.code ?? error.message}).`,
        ),
      ),
    )
    server.listen(config.port, HOST, resolve)
  })
  const { port } = server.address() as AddressInfo

  return {
    url: `http://${HOST}:${port}`,
    port,
    log: () => [...log],
    close: () =>
      new Promise<void>((resolve) => {
        timers.forEach(clearTimeout)
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
