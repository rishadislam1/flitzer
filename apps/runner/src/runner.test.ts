import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGuard } from './guard'
import { executeJob, type Job } from './job'

let server: http.Server
let base = ''
const seen: string[] = []

beforeAll(async () => {
  server = http.createServer((request, response) => {
    seen.push(request.url!)
    if (request.url === '/to-metadata') {
      return void response.writeHead(302, { location: 'http://169.254.169.254/latest/' }).end()
    }
    if (request.url === '/slow') return void setTimeout(() => response.end('late'), 80)
    response.writeHead(request.url === '/broken' ? 500 : 200)
    response.end(JSON.stringify({ sent: request.headers.authorization ?? null }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => void server.close())

/** The test server is on this computer, which only an operator's setting opens. */
const settings = { allowRanges: ['127.0.0.0/8'] }

const job = (over: Partial<Job>): Job => ({
  runId: 'run',
  kind: 'request',
  limits: {
    requestTimeoutMs: 5_000,
    runTimeoutMs: 30_000,
    maxRequests: 10,
    maxResponseBytes: 1_000_000,
  },
  maxResponseMs: null,
  allowedHosts: [],
  secrets: {},
  request: { method: 'GET', url: `${base}/ok`, headers: [], body: null, expectedStatus: null },
  items: [],
  rootId: null,
  environment: null,
  ...over,
})
const request = (url: string, more: Partial<NonNullable<Job['request']>> = {}) => ({
  method: 'GET' as const,
  url,
  headers: [],
  body: null,
  expectedStatus: null,
  ...more,
})
const check = (url: string, over: Partial<Job> = {}) => job({ request: request(url), ...over })

describe('network guard', () => {
  const guard = createGuard()
  it.each([
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://10.0.0.5/',
    'http://172.20.1.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://100.100.100.200/',
    'http://168.63.129.16/',
    'http://0.0.0.0/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fd00:ec2::254]/',
    'http://[fe80::1]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://[2002:7f00:1::]/',
    'file:///etc/passwd',
    'https://example.com:5432/',
  ])('refuses %s', (url) => {
    expect(() => guard.check(new URL(url))).toThrow(/Blocked/)
  })

  it('allows public addresses', () => {
    expect(() => guard.check(new URL('https://93.184.216.34/'))).not.toThrow()
    expect(() => guard.check(new URL('https://[2606:4700::1111]/'))).not.toThrow()
  })

  it('never opens metadata addresses, whatever the operator allows', () => {
    const open = createGuard({ allowRanges: ['0.0.0.0/0', '::/0'] })
    expect(() => open.check(new URL('http://169.254.169.254/'))).toThrow(/Blocked/)
  })

  it('refuses a name that resolves to a private address', async () => {
    const error = await new Promise<Error | null>((resolve) =>
      guard.lookup('localhost', { all: true }, (e) => resolve(e)),
    )
    expect(error?.message).toMatch(/Blocked/)
  })
})

describe('a run', () => {
  it('passes, and fails on an error status, a wrong status or slowness', async () => {
    expect(await executeJob(job({}), settings)).toMatchObject({ outcome: 'passed', total: 1 })
    expect(await executeJob(check(`${base}/broken`), settings)).toMatchObject({
      outcome: 'failed',
      error: 'Status 500',
      httpStatus: 500,
    })
    const wrong = job({ request: request(`${base}/ok`, { expectedStatus: 204 }) })
    expect((await executeJob(wrong, settings)).error).toBe('Expected status 204, got 200')
    const wanted = job({ request: request(`${base}/broken`, { expectedStatus: 500 }) })
    expect((await executeJob(wanted, settings)).outcome).toBe('passed')
    const slow = check(`${base}/slow`, { maxResponseMs: 10 })
    expect((await executeJob(slow, settings)).error).toMatch(/the limit is 10 ms/)
  })

  it('cannot reach this computer unless the operator says so', async () => {
    seen.length = 0
    for (const url of [`${base}/ok`, `${base.replace('127.0.0.1', 'localhost')}/ok`]) {
      const result = await executeJob(check(url), { allowRanges: [] })
      expect(result.error).toMatch(/Blocked/)
    }
    expect(seen).toEqual([])
  })

  it('checks every redirect', async () => {
    const result = await executeJob(check(`${base}/to-metadata`), settings)
    expect(result).toMatchObject({ outcome: 'failed' })
    expect(result.error).toMatch(/Blocked: 169\.254\.169\.254/)
  })

  it('sends secrets only to allowed hosts and keeps them out of the report', async () => {
    const headers = [{ name: 'Authorization', value: 'Bearer {{token}}' }]
    const secrets = { token: 'very-secret-value' }
    const run = (allowedHosts: string[]) =>
      executeJob(
        job({ request: request(`${base}/ok`, { headers }), secrets, allowedHosts }),
        settings,
      )
    const allowed = await run(['127.0.0.1'])
    expect(allowed.outcome).toBe('passed')
    expect(JSON.stringify(allowed)).not.toContain('very-secret-value')

    seen.length = 0
    expect((await run(['api.example.com'])).error).toMatch(/not one of the hosts/)
    expect(seen).toEqual([])
  })

  it('runs a collection in order with its tests and variables', async () => {
    const definition = (url: string, postResponse: string) =>
      JSON.stringify({
        definition: {
          method: 'GET',
          url,
          params: [],
          headers: [],
          auth: {
            type: 'none',
            token: '',
            username: '',
            password: '',
            keyName: '',
            keyValue: '',
            keyIn: 'header',
          },
          body: { type: 'none', text: '', fields: [], parts: [] },
          scripts: { preRequest: '', postResponse },
          settings: { timeoutMs: 5000, followRedirects: true, verifyTls: true },
        },
      })
    const ok = "pm.test('answers', () => pm.response.to.have.status(200))"
    const variables = [{ id: 'v', enabled: true, key: 'base', value: base, secret: false }]
    const item = { parentId: 'root', kind: 'request' as const }
    const result = await executeJob(
      job({
        kind: 'collection',
        request: null,
        rootId: 'root',
        items: [
          {
            id: 'root',
            parentId: null,
            kind: 'collection',
            name: 'Shop',
            position: 0,
            content: JSON.stringify({ variables }),
          },
          {
            ...item,
            id: 'b',
            name: 'Broken',
            position: 1,
            content: definition('{{base}}/broken', ok),
          },
          { ...item, id: 'a', name: 'First', position: 0, content: definition('{{base}}/ok', ok) },
        ],
      }),
      settings,
    )
    expect(result.report.requests.map((r) => [r.name, r.passed])).toEqual([
      ['First', true],
      ['Broken', false],
    ])
    expect(result).toMatchObject({ outcome: 'failed', total: 2, failed: 1 })
  })
})
