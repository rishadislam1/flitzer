import type { CollectionTree, Example, MockConfig, RequestDefinition } from '@flitzer/contracts'
import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { routesFrom, segmentsOf, startMockServer, type MockServer } from './index'

const example = (name: string, patch: Partial<Example> = {}): Example => ({
  id: name,
  name,
  status: 200,
  headers: [{ id: 'h', enabled: true, key: 'X-Name', value: name }],
  body: name,
  delayMs: 0,
  ...patch,
})

const item = (method: string, url: string, examples: Example[]): CollectionTree => ({
  kind: 'request',
  name: `${method} ${url}`,
  definition: { method, url, examples } as RequestDefinition,
})

const tree: CollectionTree = {
  kind: 'collection',
  name: 'c',
  children: [
    item('GET', '{{baseUrl}}/users/{{id}}', [
      example('missing', { status: 404 }),
      example('one', { body: '{"id":"{{id}}","site":"{{site}}","other":"{{nope}}"}' }),
    ]),
    item('GET', 'https://api.test/users/me?x=1', [example('me')]),
    item('GET', '/items', [
      example('all'),
      example('page two', { requestQuery: 'page=2' }),
      example('broken', { status: 500 }),
    ]),
    item('POST', 'localhost:3000/items', [example('made', { status: 201 })]),
    item('GET', '/empty', []),
  ],
}

let server: MockServer | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

const config: MockConfig = { port: 0, delayMs: 0, cors: false, accessKey: '' }
async function start(patch: Partial<MockConfig> = {}) {
  server = await startMockServer({
    config: { ...config, ...patch },
    routes: () => routesFrom(tree),
    variables: () => ({ site: 'shop', id: 'variable' }),
  })
  return server
}

/** fetch() will not send a chosen Host header. */
function get(url: string, headers: Record<string, string>) {
  return new Promise<number>((resolve, reject) => {
    request(url, { headers }, (response) => {
      response.resume()
      resolve(response.statusCode!)
    })
      .on('error', reject)
      .end()
  })
}

describe('routes', () => {
  it('reads paths out of saved addresses', () => {
    expect(segmentsOf('{{baseUrl}}/a/{{id}}/:part?q=1')).toEqual(['a', '{id}', '{part}'])
    expect(segmentsOf('https://h.test:8/x')).toEqual(['x'])
    expect(segmentsOf('example.com/y')).toEqual(['y'])
    expect(segmentsOf('{{baseUrl}}')).toEqual([])
    expect(routesFrom(tree)).toHaveLength(4)
  })
})

describe('mock server', () => {
  it('listens on the loopback address and answers from examples', async () => {
    const { url } = await start()
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const one = await fetch(`${url}/users/42`)
    expect(one.status).toBe(200)
    // Path values win over variables; unknown names are left alone.
    expect(await one.json()).toEqual({ id: '42', site: 'shop', other: '{{nope}}' })
    expect(await (await fetch(`${url}/users/me`)).text()).toBe('me')
    expect(await (await fetch(`${url}/items`)).text()).toBe('all')
    expect(await (await fetch(`${url}/items?page=2`)).text()).toBe('page two')
    expect((await fetch(`${url}/items`, { method: 'POST', body: 'x' })).status).toBe(201)
    const head = await fetch(`${url}/items`, { method: 'HEAD' })
    expect([head.status, head.headers.get('x-name'), await head.text()]).toEqual([200, 'all', ''])
  })

  it('lets the caller choose by name or status', async () => {
    const { url } = await start()
    const byName = await fetch(`${url}/items`, {
      headers: { 'x-mock-response-name': 'page two' },
    })
    expect(await byName.text()).toBe('page two')
    const byCode = await fetch(`${url}/items`, { headers: { 'x-mock-response-code': '500' } })
    expect(byCode.status).toBe(500)
    const none = await fetch(`${url}/items`, { headers: { 'x-mock-response-code': '418' } })
    expect(none.status).toBe(404)
  })

  it('says what is missing and records requests without their contents', async () => {
    const running = await start()
    expect((await fetch(`${running.url}/nowhere?token=abc`)).status).toBe(404)
    const wrong = await fetch(`${running.url}/items`, { method: 'DELETE' })
    expect([wrong.status, wrong.headers.get('allow')]).toEqual([405, 'GET, POST'])
    expect(running.log().map((entry) => [entry.method, entry.path, entry.status])).toEqual([
      ['GET', '/nowhere', 404],
      ['DELETE', '/items', 405],
    ])
    expect(JSON.stringify(running.log())).not.toContain('abc')
  })

  it('refuses other host names and sends no CORS headers unless asked', async () => {
    const { url } = await start()
    expect(await get(`${url}/items`, { host: 'evil.test' })).toBe(403)
    expect(await get(`${url}/items`, { host: 'localhost:1' })).toBe(200)
    const answer = await fetch(`${url}/items`, { headers: { origin: 'http://web.test' } })
    expect(answer.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('answers preflights when CORS is on', async () => {
    const { url } = await start({ cors: true })
    const preflight = await fetch(`${url}/items`, {
      method: 'OPTIONS',
      headers: { origin: 'http://web.test', 'access-control-request-headers': 'x-a' },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-headers')).toBe('x-a')
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('requires the access key', async () => {
    const { url } = await start({ accessKey: 'open sesame' })
    expect((await fetch(`${url}/items`)).status).toBe(401)
    const wrong = await fetch(`${url}/items`, { headers: { 'x-mock-key': 'nope' } })
    expect(wrong.status).toBe(401)
    const right = await fetch(`${url}/items`, { headers: { 'x-mock-key': 'open sesame' } })
    expect(right.status).toBe(200)
  })

  it('waits for the configured delay, and reports a taken port', async () => {
    const running = await start({ delayMs: 150 })
    const started = Date.now()
    await fetch(`${running.url}/items`)
    expect(Date.now() - started).toBeGreaterThanOrEqual(140)
    await expect(
      startMockServer({ config: { ...config, port: running.port }, routes: () => [] }),
    ).rejects.toThrow('already in use')
  })
})
