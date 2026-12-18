/** The engine as the page sees it: through the typed bridge of the real application. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { HttpRequest } from '@flitzer/contracts'
import { mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { startHttps, startProxy } from '../../../packages/engine/test/server'

let app: ElectronApplication
let page: Page
let profile: string
let server: http.Server
let base: string

test.beforeAll(async () => {
  // Sends no CORS headers: a browser page could not read these responses.
  server = http.createServer((request, response) => {
    if (request.url?.startsWith('/stall')) return void response.write('start')
    response.writeHead(201, { 'content-type': 'text/plain' })
    response.end(`${request.method} ${request.url}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://localhost:${(server.address() as AddressInfo).port}`

  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app?.close()
  server.closeAllConnections()
  server.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const input = (url: string, executionId: string = crypto.randomUUID()): HttpRequest => ({
  executionId,
  method: 'PUT',
  url,
  query: [{ name: 'a', value: '1' }],
  headers: [],
  body: { type: 'none' },
  settings: {
    timeoutMs: 10_000,
    followRedirects: true,
    maxRedirects: 5,
    verifyTls: true,
    useCookies: true,
    proxyUrl: null,
  },
})

test('sends a request from the main process, free of browser CORS rules', async () => {
  const { result, stages, body } = await page.evaluate(
    async (request) => {
      const stages: string[] = []
      const reported = new Promise<void>((resolve) => {
        const stop = window.flitzer.http.onProgress((progress) => {
          stages.push(progress.stage)
          stop()
          resolve()
        })
      })
      const result = await window.flitzer.http.execute(request)
      // Progress has its own channel, so it can arrive after the result.
      await reported
      if (!result.ok || result.data.status !== 'completed') return { result, stages, body: null }
      const read = await window.flitzer.http.readBody(result.data.response.body.id, 0, 100)
      return { result, stages, body: read.ok ? atob(read.data.base64) : null }
    },
    input(`${base}/users`),
  )

  expect(result).toMatchObject({
    ok: true,
    data: { status: 'completed', response: { status: 201, body: { preview: 'PUT /users?a=1' } } },
  })
  expect(body).toBe('PUT /users?a=1')
  expect(stages).toContain('sending')
})

test('cancels a request that is in flight', async () => {
  const result = await page.evaluate(
    async (request) => {
      const running = window.flitzer.http.execute(request)
      await new Promise((resolve) => setTimeout(resolve, 200))
      await window.flitzer.http.cancel(request.executionId)
      return running
    },
    input(`${base}/stall`),
  )

  expect(result).toMatchObject({
    ok: true,
    data: { status: 'failed', error: { code: 'CANCELLED' } },
  })
})

test('refuses a payload outside the contract', async () => {
  const result = await page.evaluate(
    (request) => window.flitzer.http.execute({ ...request, method: 'TRACE' as 'GET' }),
    input(`${base}/users`),
  )
  expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } })
})

test('checks certificates with the TLS library Electron ships', async () => {
  const secure = await startHttps()
  const proxy = await startProxy()
  const strict = input(`${secure.url}/echo`)
  const relaxed = input(`${secure.url}/echo`)
  relaxed.settings.verifyTls = false
  relaxed.settings.proxyUrl = proxy.url

  const [rejected, accepted] = await page.evaluate(
    async (requests) => Promise.all(requests.map((r) => window.flitzer.http.execute(r))),
    [strict, relaxed],
  )

  expect(rejected).toMatchObject({
    ok: true,
    data: { status: 'failed', error: { code: 'TLS', phase: 'tls' } },
  })
  expect(accepted).toMatchObject({
    ok: true,
    data: {
      status: 'completed',
      response: { status: 200, viaProxy: true, tls: { authorized: false, subject: 'localhost' } },
    },
  })
  await proxy.close()
  await secure.close()
})
