import { describe, expect, it } from 'vitest'
import { httpRequestSchema } from '@flitzer/contracts'
import { createDraft, type KeyValueRow, type RequestDraft } from '@/store/workspace'
import { buildRequest } from '@flitzer/runner'

const row = (key: string, value: string, extra: Partial<KeyValueRow> = {}): KeyValueRow => ({
  id: crypto.randomUUID(),
  enabled: true,
  key,
  value,
  ...extra,
})

function draft(patch: Partial<RequestDraft> = {}): RequestDraft {
  return { ...createDraft(), url: ' http://api.test/users ', ...patch }
}

const build = (input: RequestDraft) =>
  httpRequestSchema.parse(buildRequest(input, crypto.randomUUID()))
const body = (patch: Partial<RequestDraft['body']>) =>
  build(draft({ body: { ...createDraft().body, ...patch } })).body
const auth = (patch: Partial<RequestDraft['auth']>) => ({ ...createDraft().auth, ...patch })

describe('buildRequest', () => {
  it('sends enabled, named rows only and trims the URL', () => {
    const request = build(
      draft({
        params: [row('q', 'a'), row('off', 'x', { enabled: false }), row('  ', 'y')],
        headers: [row(' Accept ', 'text/plain')],
      }),
    )
    expect(request.url).toBe('http://api.test/users')
    expect(request.query).toEqual([{ name: 'q', value: 'a' }])
    expect(request.headers).toEqual([{ name: 'Accept', value: 'text/plain' }])
  })

  it('applies authorization over a typed header', () => {
    const headers = [row('authorization', 'old')]
    const bearer = build(draft({ headers, auth: auth({ type: 'bearer', token: 't0k' }) }))
    expect(bearer.headers).toEqual([{ name: 'Authorization', value: 'Bearer t0k' }])
    const basic = build(draft({ auth: auth({ type: 'basic', username: 'ü', password: 'p' }) }))
    expect(basic.headers[0]!.value).toBe('Basic w7w6cA==')
  })

  it('puts an API key in a header or the query', () => {
    const key = { type: 'apikey', keyName: 'x-key', keyValue: '1' } as const
    expect(build(draft({ auth: auth(key) })).headers).toEqual([{ name: 'x-key', value: '1' }])
    const inQuery = build(draft({ auth: auth({ ...key, keyIn: 'query' }) }))
    expect(inQuery.query).toEqual([{ name: 'x-key', value: '1' }])
    expect(inQuery.headers).toEqual([])
  })

  it.each([
    ['json', 'application/json'],
    ['xml', 'application/xml'],
    ['text', 'text/plain'],
  ] as const)('sends %s as text with its content type', (type, contentType) => {
    expect(body({ type, text: 'data' })).toEqual({ type: 'text', content: 'data', contentType })
  })

  it('builds URL-encoded, form-data and binary bodies', () => {
    const file = { id: crypto.randomUUID(), name: 'a.png', sizeBytes: 3, contentType: 'image/png' }
    expect(body({ type: 'urlencoded', fields: [row('a', '1')] })).toEqual({
      type: 'urlencoded',
      fields: [{ name: 'a', value: '1' }],
    })
    expect(
      body({ type: 'formdata', parts: [row('n', 'v'), row('f', '', { kind: 'file', file })] }),
    ).toEqual({
      type: 'multipart',
      parts: [
        { kind: 'text', name: 'n', value: 'v' },
        { kind: 'file', name: 'f', fileId: file.id },
      ],
    })
    expect(body({ type: 'binary', file })).toEqual({
      type: 'file',
      fileId: file.id,
      contentType: 'image/png',
    })
  })

  it('explains why a draft cannot be sent', () => {
    expect(() => build(draft({ url: '  ' }))).toThrow('Enter a URL')
    expect(() => body({ type: 'binary' })).toThrow('Choose a file')
    expect(() => body({ type: 'formdata', parts: [row('f', '', { kind: 'file' })] })).toThrow('"f"')
  })
})

describe('GraphQL requests', () => {
  const draft = (variables: string, method: 'GET' | 'POST' = 'POST') => {
    const base = createDraft()
    return {
      ...base,
      method,
      url: 'https://api.test/graphql',
      body: {
        ...base.body,
        type: 'graphql' as const,
        text: 'query Q($id: ID) { item(id: $id) { name } }',
        variables,
        operationName: 'Q',
      },
    }
  }
  const scope = [{ id: '1', key: 'id', value: '7', enabled: true, secret: false }]

  it('posts the query, variables and operation name as JSON', () => {
    const request = buildRequest(draft('{"id":"{{id}}"}'), 'x', scope)
    expect(request.body).toMatchObject({ type: 'text', contentType: 'application/json' })
    expect(JSON.parse((request.body as { content: string }).content)).toEqual({
      query: 'query Q($id: ID) { item(id: $id) { name } }',
      variables: { id: '7' },
      operationName: 'Q',
    })
  })

  it('travels in the query string over GET', () => {
    const request = buildRequest(draft('', 'GET'), 'x')
    expect(request.body).toEqual({ type: 'none' })
    expect(request.query.map((pair) => pair.name)).toEqual(['query', 'operationName'])
  })

  it('refuses variables that are not a JSON object', () => {
    expect(() => buildRequest(draft('{'), 'x')).toThrow('not valid JSON')
    expect(() => buildRequest(draft('[1]'), 'x')).toThrow('JSON object')
  })
})
