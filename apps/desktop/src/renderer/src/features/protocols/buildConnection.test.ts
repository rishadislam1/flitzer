import { connectRequestSchema } from '@flitzer/contracts'
import { describe, expect, it } from 'vitest'
import { createProtocolDraft } from '@/store/workspace'
import { buildConnection, buildDescribe } from './buildConnection'

const scope = [
  { id: '1', key: 'host', value: 'api.test', enabled: true, secret: false },
  { id: '2', key: 'token', value: 't0', enabled: true, secret: true },
]

describe('building a connection', () => {
  it('resolves variables and applies protocol authorization', () => {
    const draft = createProtocolDraft('websocket')
    draft.url = 'wss://{{host}}/live'
    draft.auth = { ...draft.auth, type: 'bearer', token: '{{token}}' }
    const config = { ...draft.protocol!, subprotocols: ' a, b ,' }
    const request = buildConnection(draft, config, crypto.randomUUID(), scope)
    expect(request).toMatchObject({
      url: 'wss://api.test/live',
      headers: [{ name: 'Authorization', value: 'Bearer t0' }],
      subprotocols: ['a', 'b'],
    })
    expect(connectRequestSchema.safeParse(request).success).toBe(true)
  })

  it('puts an API key in the query, which gRPC does not have', () => {
    const draft = createProtocolDraft('sse')
    draft.url = 'https://api.test/events'
    draft.auth = { ...draft.auth, type: 'apikey', keyName: 'k', keyValue: 'v', keyIn: 'query' }
    const request = buildConnection(draft, draft.protocol!, crypto.randomUUID())
    expect(request.query).toEqual([{ name: 'k', value: 'v' }])
    expect(() => buildDescribe(draft, draft.protocol!)).toThrow('no query parameters')
  })

  it('asks for what is missing', () => {
    const draft = createProtocolDraft('grpc')
    expect(() => buildConnection(draft, draft.protocol!, 'x')).toThrow('Enter a URL')
    draft.url = 'localhost:1'
    expect(() => buildConnection(draft, draft.protocol!, 'x')).toThrow('choose a method')
    draft.url = '{{nope}}'
    expect(() => buildDescribe(draft, draft.protocol!)).toThrow('{{nope}}')
  })
})
