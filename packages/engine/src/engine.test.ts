import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import net, { type AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { HttpRequest, HttpResponse, RequestSettings } from '@flitzer/contracts'
import { closedPort, startHttp, startHttps, startProxy, type Echo } from '../test/server'
import { HttpEngine } from './engine'

let server: Awaited<ReturnType<typeof startHttp>>
let secure: Awaited<ReturnType<typeof startHttps>>
let engine: HttpEngine
let directory: string

beforeAll(async () => {
  server = await startHttp()
  secure = await startHttps()
  directory = mkdtempSync(path.join(os.tmpdir(), 'flitzer-engine-'))
})

beforeEach(async () => {
  await engine?.dispose()
  engine = new HttpEngine({
    bodyDirectory: path.join(directory, 'bodies'),
    userAgent: 'Flitzer/test',
    ca: [...tls.rootCertificates],
  })
})

afterAll(async () => {
  await engine.dispose()
  await server.close()
  await secure.close()
  rmSync(directory, { recursive: true, force: true })
})

type Overrides = Partial<Omit<HttpRequest, 'settings'>> & { settings?: Partial<RequestSettings> }

function request(url: string, overrides: Overrides = {}): HttpRequest {
  return {
    executionId: randomUUID(),
    method: 'GET',
    url,
    query: [],
    headers: [],
    body: { type: 'none' },
    ...overrides,
    settings: {
      timeoutMs: 5_000,
      followRedirects: true,
      maxRedirects: 5,
      verifyTls: true,
      useCookies: true,
      proxyUrl: null,
      ...overrides.settings,
    },
  }
}

async function ok(input: HttpRequest, using = engine): Promise<HttpResponse> {
  const result = await using.execute(input)
  if (result.status !== 'completed') throw new Error(JSON.stringify(result.error))
  return result.response
}

async function failure(input: HttpRequest, using = engine) {
  const result = await using.execute(input)
  if (result.status !== 'failed') throw new Error('Expected the request to fail')
  return result.error
}

const echo = (response: HttpResponse) => JSON.parse(response.body.preview) as Echo

describe('requests', () => {
  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const)(
    'sends %s',
    async (method) => {
      expect(echo(await ok(request(`${server.url}/echo`, { method }))).method).toBe(method)
    },
  )

  it('sends HEAD and reads no body', async () => {
    const response = await ok(request(`${server.url}/echo`, { method: 'HEAD' }))
    expect(response.status).toBe(200)
    expect(response.body.sizeBytes).toBe(0)
  })

  it('merges query parameters and keeps repeated headers', async () => {
    const response = await ok(
      request(`${server.url}/echo?a=1`, {
        query: [
          { name: 'q', value: 'a b&c' },
          { name: '', value: 'ignored' },
        ],
        headers: [
          { name: 'X-Tag', value: 'one' },
          { name: 'X-Tag', value: 'two' },
        ],
      }),
    )
    const sent = echo(response)
    expect(sent.url).toBe('/echo?a=1&q=a%20b%26c')
    expect(sent.rawHeaders.filter((value) => value === 'X-Tag')).toHaveLength(2)
    expect(sent.headers['user-agent']).toBe('Flitzer/test')
    expect(sent.headers.host).toBe(`127.0.0.1:${server.port}`)
  })

  it.each([
    [{ type: 'text', content: '{"a":"é"}', contentType: 'application/json' }, '{"a":"é"}'],
    [{ type: 'urlencoded', fields: [{ name: 'a b', value: '&' }] }, 'a+b=%26'],
    [{ type: 'binary', base64: 'aGk=', contentType: 'application/octet-stream' }, 'hi'],
  ] as const)('sends a $type body', async (body, expected) => {
    const sent = echo(
      await ok(
        request(`${server.url}/echo`, {
          method: 'POST',
          body: body as HttpRequest['body'],
          headers: [{ name: 'content-length', value: '1' }],
        }),
      ),
    )
    expect(sent.body).toBe(expected)
    expect(sent.headers['content-length']).toBe(String(Buffer.byteLength(expected)))
  })

  it('adds http:// and uses credentials in the URL as Basic auth', async () => {
    const response = await ok(request(`user:p%40ss@127.0.0.1:${server.port}/echo`))
    expect(echo(response).headers.authorization).toBe(
      `Basic ${Buffer.from('user:p@ss').toString('base64')}`,
    )
    expect(response.url).not.toContain('user')
  })

  it('reaches a server on localhost by name', async () => {
    expect((await ok(request(`http://localhost:${server.port}/echo`))).status).toBe(200)
  })
})

describe('responses', () => {
  it('reports 4xx and 5xx as responses, not failures', async () => {
    const missing = await ok(request(`${server.url}/status?code=404`))
    expect([missing.status, missing.httpError]).toEqual([404, 'client'])
    const broken = await ok(request(`${server.url}/status?code=503`))
    expect(broken.httpError).toBe('server')
  })

  it('measures sizes and timings', async () => {
    const response = await ok(request(`http://localhost:${server.port}/gzip`))
    expect(response.body.sizeBytes).toBe(1100)
    expect(response.sizes.responseWireBytes).toBeLessThan(100)
    expect(response.sizes.requestHeaderBytes).toBeGreaterThan(50)
    expect(response.sizes.responseHeaderBytes).toBeGreaterThan(20)
    expect(response.timings.dnsMs).not.toBeNull()
    expect(response.timings.connectMs).not.toBeNull()
    expect(response.timings.tlsMs).toBeNull()
    expect(response.timings.totalMs).toBeGreaterThanOrEqual(response.timings.firstByteMs)
  })

  it('decodes brotli and returns binary data as base64', async () => {
    expect((await ok(request(`${server.url}/br`))).body.preview).toBe('brotli')
    const binary = await ok(request(`${server.url}/binary`))
    expect(binary.body).toMatchObject({ encoding: 'base64', preview: 'AP8B/g==' })
  })

  it('keeps large bodies on disk, previews the start and reads any part', async () => {
    const response = await ok(request(`${server.url}/large?bytes=${3 * 1024 * 1024}`))
    expect(response.body).toMatchObject({ sizeBytes: 3 * 1024 * 1024, previewTruncated: true })
    expect(response.body.preview).toHaveLength(1024 * 1024)
    const tail = await engine.readBody(response.body.id, 3 * 1024 * 1024 - 4, 100)
    expect(tail.data.toString()).toBe('aaaa')
    expect(readdirSync(path.join(directory, 'bodies'))).toHaveLength(1)
    await engine.dispose()
    expect(existsSync(path.join(directory, 'bodies'))).toBe(false)
    await expect(engine.readBody(response.body.id, 0, 1)).rejects.toThrow('no longer available')
  })

  it('stops at the size limit and says so', async () => {
    const limited = new HttpEngine({
      bodyDirectory: path.join(directory, 'limited'),
      userAgent: 't',
      maxBodyBytes: 10,
    })
    const response = await ok(request(`${server.url}/large?bytes=100000`), limited)
    expect(response.body).toMatchObject({ sizeBytes: 10, incomplete: true })
  })

  it('reports progress', async () => {
    const stages: string[] = []
    await engine.execute(request(`${server.url}/large?bytes=1000000`), (p) => stages.push(p.stage))
    expect(stages[0]).toBe('sending')
    expect(stages).toContain('waiting')
    expect(stages).toContain('receiving')
  })
})

describe('redirects', () => {
  const redirect = (code: number, to: string) =>
    `${server.url}/redirect?code=${code}&to=${encodeURIComponent(to)}`

  it.each([
    [301, 'GET', ''],
    [302, 'GET', ''],
    [303, 'GET', ''],
    [307, 'POST', 'data'],
    [308, 'POST', 'data'],
  ])('follows %i from a POST as %s', async (code, method, body) => {
    const response = await ok(
      request(redirect(code, '/echo'), {
        method: 'POST',
        body: { type: 'text', content: 'data', contentType: 'text/plain' },
      }),
    )
    expect(echo(response)).toMatchObject({ method, body })
    expect(response.redirects).toMatchObject([{ status: code }])
  })

  it('drops credentials when the redirect leaves the origin', async () => {
    const headers = [
      { name: 'Authorization', value: 'Bearer secret' },
      { name: 'Cookie', value: 'a=1' },
      { name: 'X-Keep', value: 'yes' },
    ]
    const away = await ok(
      request(redirect(302, `http://localhost:${server.port}/echo`), { headers }),
    )
    expect(echo(away).headers).not.toHaveProperty('authorization')
    expect(echo(away).headers).not.toHaveProperty('cookie')
    expect(echo(away).headers['x-keep']).toBe('yes')
    const same = await ok(request(redirect(302, '/echo'), { headers }))
    expect(echo(same).headers.authorization).toBe('Bearer secret')
  })

  it('can return the redirect itself, and stops loops', async () => {
    const response = await ok(
      request(redirect(302, '/echo'), { settings: { followRedirects: false } }),
    )
    expect(response.status).toBe(302)
    expect((await failure(request(`${server.url}/loop`))).code).toBe('TOO_MANY_REDIRECTS')
  })
})

describe('cookies', () => {
  it('stores cookies, sends them back, lists and clears them', async () => {
    await ok(request(`${server.url}/set-cookie`))
    const sent = echo(await ok(request(`${server.url}/echo`)))
    expect(sent.headers.cookie).toBe('session=abc; theme=dark')
    expect(await engine.listCookies()).toHaveLength(2)
    await engine.clearCookies()
    expect(await engine.listCookies()).toEqual([])
  })

  it('neither sends nor stores cookies when disabled', async () => {
    await ok(request(`${server.url}/set-cookie`, { settings: { useCookies: false } }))
    expect(await engine.listCookies()).toEqual([])
  })
})

describe('TLS', () => {
  it('rejects an untrusted certificate', async () => {
    const error = await failure(request(`${secure.url}/echo`))
    expect(error).toMatchObject({ code: 'TLS', phase: 'tls' })
    expect(error.cause).toMatch(/SELF_SIGNED|UNABLE_TO/)
  })

  it('can skip verification, and says the certificate is not trusted', async () => {
    const response = await ok(request(`${secure.url}/echo`, { settings: { verifyTls: false } }))
    expect(response.tls).toMatchObject({ authorized: false, subject: 'localhost' })
    expect(response.timings.tlsMs).not.toBeNull()
  })

  it('accepts a certificate from a trusted authority', async () => {
    const trusting = new HttpEngine({
      bodyDirectory: path.join(directory, 'trusting'),
      userAgent: 't',
      ca: [secure.certificate],
    })
    const response = await ok(request(`https://localhost:${secure.port}/echo`), trusting)
    expect(response.tls).toMatchObject({ authorized: true })
    expect(response.tls!.protocol).toMatch(/^TLSv1\./)
  })

  it('reports a plain server spoken to with TLS', async () => {
    expect((await failure(request(`https://127.0.0.1:${server.port}/`))).code).toBe('TLS')
  })
})

describe('proxy', () => {
  it('relays http and tunnels https, with authentication', async () => {
    const proxy = await startProxy('me:secret')
    const proxyUrl = `http://me:secret@127.0.0.1:${proxy.port}`
    const plain = await ok(request(`${server.url}/echo`, { settings: { proxyUrl } }))
    const tunneled = await ok(
      request(`${secure.url}/echo`, { settings: { proxyUrl, verifyTls: false } }),
    )
    expect([plain.viaProxy, tunneled.viaProxy]).toEqual([true, true])
    expect(echo(tunneled).headers).not.toHaveProperty('proxy-authorization')
    expect(proxy.seen).toEqual([`GET ${server.url}/echo`, `CONNECT 127.0.0.1:${secure.port}`])
    await proxy.close()
  })

  it('reports a refused tunnel and an unreachable proxy', async () => {
    const proxy = await startProxy('me:secret')
    const denied = await failure(request(`${secure.url}/`, { settings: { proxyUrl: proxy.url } }))
    expect(denied).toMatchObject({ code: 'PROXY' })
    expect(denied.message).toContain('407')
    await proxy.close()
    const gone = await failure(request(`${secure.url}/`, { settings: { proxyUrl: proxy.url } }))
    expect(gone.code).toBe('PROXY')
  })
})

describe('failures', () => {
  it('classifies DNS errors', async () => {
    const error = await failure(request('http://does-not-exist.invalid/'))
    expect(error).toMatchObject({ code: 'DNS', phase: 'dns' })
  })

  it('classifies refused connections', async () => {
    const error = await failure(request(`http://127.0.0.1:${await closedPort()}/`))
    expect(error).toMatchObject({ code: 'CONNECTION', phase: 'connect', cause: 'ECONNREFUSED' })
  })

  it('times out while waiting and while downloading', async () => {
    const settings = { timeoutMs: 150 }
    expect(await failure(request(`${server.url}/slow`, { settings }))).toMatchObject({
      code: 'TIMEOUT',
      phase: 'response',
    })
    expect(await failure(request(`${server.url}/stall`, { settings }))).toMatchObject({
      code: 'TIMEOUT',
      phase: 'download',
    })
  })

  it('times out during a TLS handshake that never answers', async () => {
    const silent = net.createServer(() => {})
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
    const { port } = silent.address() as AddressInfo
    const error = await failure(
      request(`https://127.0.0.1:${port}/`, { settings: { timeoutMs: 150 } }),
    )
    expect(error).toMatchObject({ code: 'TIMEOUT', phase: 'tls' })
    silent.close()
  })

  it('cancels a running request', async () => {
    const input = request(`${server.url}/stall`)
    const running = engine.execute(input)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect((await engine.execute(input)).status).toBe('failed')
    expect(engine.cancel(input.executionId)).toBe(true)
    expect(await running).toMatchObject({ status: 'failed', error: { code: 'CANCELLED' } })
    expect(engine.cancel(input.executionId)).toBe(false)
  })

  it.each([
    ['ftp://example.test/', 'INVALID_REQUEST'],
    ['http://', 'INVALID_REQUEST'],
  ])('rejects %s', async (url, code) => {
    expect((await failure(request(url))).code).toBe(code)
  })

  it('rejects header injection', async () => {
    const headers = [{ name: 'X-A', value: 'a\r\nX-B: b' }]
    expect((await failure(request(`${server.url}/echo`, { headers }))).code).toBe('INVALID_REQUEST')
  })

  it('reports a cut connection and a corrupt body', async () => {
    expect((await failure(request(`${server.url}/cut`))).code).toBe('CONNECTION')
    expect((await failure(request(`${server.url}/bad-gzip`))).code).toBe('RESPONSE_BODY')
  })
})

describe('uploads', () => {
  const file = async (name: string, content: string) => {
    const location = path.join(directory, name)
    writeFileSync(location, content)
    return { location, ref: await engine.registerFile(location) }
  }

  it('sends a chosen file as the body, described but without its path', async () => {
    const { ref } = await file('data.json', '{"a":1}')
    expect(ref).toMatchObject({ name: 'data.json', sizeBytes: 7, contentType: 'application/json' })
    expect(JSON.stringify(ref)).not.toContain(path.basename(directory))
    const sent = echo(
      await ok(
        request(`${server.url}/echo`, {
          method: 'POST',
          body: { type: 'file', fileId: ref.id, contentType: '' },
        }),
      ),
    )
    expect(sent.body).toBe('{"a":1}')
    expect(sent.headers['content-type']).toBe('application/json')
  })

  it('builds multipart form-data with text and file parts', async () => {
    const { ref } = await file('note.txt', 'file text')
    const sent = echo(
      await ok(
        request(`${server.url}/echo`, {
          method: 'POST',
          body: {
            type: 'multipart',
            parts: [
              { kind: 'text', name: 'title', value: 'héllo' },
              { kind: 'file', name: 'the "doc"', fileId: ref.id },
            ],
          },
        }),
      ),
    )
    const boundary = /boundary=(.+)$/.exec(sent.headers['content-type']!)![1]
    expect(sent.body).toBe(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="title"',
        '',
        'héllo',
        `--${boundary}`,
        'Content-Disposition: form-data; name="the %22doc%22"; filename="note.txt"',
        'Content-Type: text/plain',
        '',
        'file text',
        `--${boundary}--`,
        '',
      ].join('\r\n'),
    )
  })

  it('refuses unknown ids and files that disappeared', async () => {
    const unknown = { type: 'file', fileId: randomUUID(), contentType: '' } as const
    expect((await failure(request(`${server.url}/echo`, { body: unknown }))).message).toContain(
      'Choose the file again',
    )
    const { location, ref } = await file('gone.txt', 'x')
    rmSync(location)
    const body = { type: 'file', fileId: ref.id, contentType: '' } as const
    expect((await failure(request(`${server.url}/echo`, { body }))).message).toContain('gone.txt')
  })
})
