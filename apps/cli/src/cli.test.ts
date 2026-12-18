// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { main } from './cli'

let server: http.Server
let folder: string
let base: string

beforeAll(async () => {
  folder = mkdtempSync(path.join(os.tmpdir(), 'flitzer-cli-test-'))
  server = http.createServer((request, response) => {
    const allowed = request.headers.authorization === 'Bearer from-ci'
    response.writeHead(allowed ? 200 : 401, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok: allowed }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
  server.closeAllConnections()
  server.close()
  rmSync(folder, { recursive: true, force: true })
})

const file = (name: string, content: unknown) => {
  const target = path.join(folder, name)
  writeFileSync(target, JSON.stringify(content))
  return target
}

const collection = (url: string, method = 'GET') => ({
  format: 'flitzer.collection',
  version: 1,
  collection: {
    kind: 'collection',
    name: 'Shop',
    variables: [{ id: 't', enabled: true, key: 'token', value: '', secret: true }],
    children: [
      {
        kind: 'request',
        name: 'Orders',
        definition: {
          method,
          url,
          params: [],
          headers: [],
          auth: {
            type: 'bearer',
            token: '{{token}}',
            username: '',
            password: '',
            keyName: '',
            keyValue: '',
            keyIn: 'header',
          },
          body: { type: 'none', text: '', fields: [], parts: [] },
          scripts: {
            preRequest: '',
            postResponse: 'pm.test("ok", () => pm.expect(pm.response.json().ok).to.equal(true))',
          },
          settings: { timeoutMs: 0, followRedirects: true, verifyTls: true },
        },
      },
    ],
  },
})

async function cli(args: string[], env: Record<string, string> = {}) {
  const out: string[] = []
  const code = await main(args, {
    env,
    out: (line) => out.push(line),
    err: (line) => out.push(line),
  })
  return { code, out: out.join('\n') }
}

describe('flitzer run', () => {
  it('passes with a secret from the environment, and writes reports', async () => {
    const report = path.join(folder, 'junit.xml')
    const result = await cli(
      [
        'run',
        file('c.json', collection('{{host}}/orders')),
        '--env',
        file('env.json', { host: base }),
        '--secret',
        'token=CI_TOKEN',
        '--report',
        `junit=${report}`,
      ],
      { CI_TOKEN: 'from-ci' },
    )
    expect(result.out).toContain('1 requests, 0 failed; 1 tests, 0 failed')
    expect(result.code).toBe(0)
    expect(readFileSync(report, 'utf8')).toContain('<testsuite')
    expect(result.out + readFileSync(report, 'utf8')).not.toContain('from-ci')
  })

  it('exits 1 when a request fails and 2 when it cannot run', async () => {
    const target = file('c2.json', collection(`${base}/orders`))
    expect((await cli(['run', target, '--var', 'token=wrong'])).code).toBe(1)
    expect((await cli(['run', path.join(folder, 'none.json')])).code).toBe(2)
    expect((await cli(['run', target, '--secret', 'token=UNSET'])).code).toBe(2)
    expect((await cli(['run', target, '--report', 'pdf=x'])).code).toBe(2)
  })
})

describe('flitzer diff', () => {
  it('can fail a build on a breaking change', async () => {
    const old = file('old.json', collection(`${base}/a`))
    const changed = file('new.json', collection(`${base}/a`, 'POST'))
    expect((await cli(['diff', old, changed])).code).toBe(0)
    const result = await cli(['diff', old, changed, '--fail-on-breaking'])
    expect(result.code).toBe(1)
    expect(result.out).toContain('Method GET → POST')
  })
})
