import type { ConnectionEvent, ConnectRequest } from '@flitzer/contracts'
import * as grpc from '@grpc/grpc-js'
import * as protoLoader from '@grpc/proto-loader'
import { ReflectionService } from '@grpc/reflection'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Server as SocketServer } from 'socket.io'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import {
  createConnectionManager,
  createSseParser,
  describeGrpc,
  grpcTarget,
  MAX_SHOWN,
} from './index'

const events: ConnectionEvent[] = []
const manager = createConnectionManager((event) => events.push(event))
afterEach(async () => {
  manager.closeAll()
  await until(() => manager.size === 0)
  events.length = 0
})

async function until(check: () => unknown, timeout = 5_000): Promise<void> {
  const end = Date.now() + timeout
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out. Events: ${JSON.stringify(events)}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
const of = (id: string) => events.filter((event) => event.connectionId === id)
const has = (id: string, type: ConnectionEvent['type']) => of(id).some((e) => e.type === type)
const incoming = (id: string) => of(id).filter((event) => event.direction === 'in')

function connect(patch: Partial<ConnectRequest> & Pick<ConnectRequest, 'kind' | 'url'>) {
  const connectionId = crypto.randomUUID()
  manager.open(
    {
      connectionId,
      headers: [],
      query: [],
      verifyTls: true,
      timeoutMs: 5_000,
      subprotocols: [],
      authPayload: '',
      socketPath: '',
      reconnect: false,
      service: '',
      method: '',
      message: '',
      protoFileId: null,
      ...patch,
    },
    patch.protoFileId ? { protoPath } : {},
  )
  return connectionId
}
const message = (data: string, event = '', ack = false) => ({ data, event, ack })

const listen = (server: http.Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  )

describe('WebSocket', () => {
  let server: http.Server
  let sockets: WebSocketServer
  let url: string

  beforeAll(async () => {
    server = http.createServer((_request, response) => response.writeHead(401).end())
    sockets = new WebSocketServer({ noServer: true })
    server.on('upgrade', (request, socket, head) => {
      if (request.url!.startsWith('/private'))
        return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n')
      sockets.handleUpgrade(request, socket, head, (client) => {
        client.send(JSON.stringify({ path: request.url, auth: request.headers.authorization }))
        client.on('message', (data) => {
          if (String(data) === 'bye') return client.close(4000, 'done')
          if (String(data) === 'big') return client.send('x'.repeat(MAX_SHOWN + 5))
          if (String(data) === 'bytes') return client.send(Buffer.from([1, 2, 255]))
          client.send(`echo ${String(data)}`)
        })
      })
    })
    url = `ws://127.0.0.1:${await listen(server)}`
  })
  afterAll(() => void server.close())

  it('sends headers and query, exchanges messages and reports the close', async () => {
    const id = connect({
      kind: 'websocket',
      url: `${url}/chat`,
      headers: [{ name: 'Authorization', value: 'Bearer t' }],
      query: [{ name: 'room', value: 'a b' }],
    })
    expect(() => manager.send(id, message('early'))).toThrow('Not connected yet')
    await until(() => incoming(id).length === 1)
    expect(JSON.parse(incoming(id)[0]!.data)).toEqual({ path: '/chat?room=a+b', auth: 'Bearer t' })

    manager.send(id, message('hi'))
    manager.send(id, message('bytes'))
    manager.send(id, message('big'))
    await until(() => incoming(id).length === 4)
    expect(incoming(id)[1]!.data).toBe('echo hi')
    expect(incoming(id)[2]).toMatchObject({ label: 'binary (base64)', data: 'AQL/' })
    expect(incoming(id)[3]).toMatchObject({ truncated: true, size: MAX_SHOWN + 5 })

    manager.send(id, message('bye'))
    await until(() => has(id, 'close'))
    expect(of(id).at(-1)).toMatchObject({ type: 'close', label: '4000' })
    expect(of(id).map((event) => event.seq)).toEqual(of(id).map((_, index) => index))
    expect(() => manager.send(id, message('late'))).toThrow('closed')
  })

  it('reports a refused upgrade and a bad address', async () => {
    const refused = connect({ kind: 'websocket', url: `${url}/private` })
    await until(() => has(refused, 'close'))
    expect(of(refused).find((e) => e.type === 'error')!.data).toContain('401')

    const bad = connect({ kind: 'websocket', url: 'ftp://x' })
    expect(of(bad).map((event) => event.type)).toEqual(['error', 'close'])
    expect(manager.size).toBe(0)
  })
})

describe('Server-Sent Events', () => {
  it('parses the stream format in any pieces', () => {
    const seen: unknown[] = []
    let retry = 0
    const parser = createSseParser(
      (event) => seen.push(event),
      (value) => (retry = value),
    )
    for (const char of ': c\r\nretry: 50\nid: 7\revent: up\r\ndata: a\r\ndata:  b\r\n\r\ndata\n\n') {
      parser.push(char)
    }
    expect(seen).toEqual([
      { event: 'up', data: 'a\n b', id: '7' },
      { event: 'message', data: '', id: '7' },
    ])
    expect(retry).toBe(50)
  })

  let server: http.Server
  let url: string
  const lastIds: (string | undefined)[] = []
  beforeAll(async () => {
    server = http.createServer((request, response) => {
      if (request.url === '/plain') return void response.end('no')
      lastIds.push(request.headers['last-event-id'] as string | undefined)
      response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
      response.end(
        `retry: 1000\nid: ${lastIds.length}\ndata: héllo ${request.headers['x-key']}\n\n`,
      )
    })
    url = `http://127.0.0.1:${await listen(server)}`
  })
  afterAll(() => {
    server.closeAllConnections()
    server.close()
  })

  it('receives events and reconnects from the last one', async () => {
    const id = connect({
      kind: 'sse',
      url,
      headers: [{ name: 'X-Key', value: 'k' }],
      reconnect: true,
    })
    await until(() => incoming(id).length >= 2)
    expect(incoming(id)[0]).toMatchObject({ label: 'message #1', data: 'héllo k' })
    expect(lastIds.slice(0, 2)).toEqual([undefined, '1'])
    expect(() => manager.send(id, message('x'))).toThrow('only travel from the server')
  })

  it('stops at the end of the stream without reconnecting, and refuses other content', async () => {
    const once = connect({ kind: 'sse', url })
    await until(() => has(once, 'close'))
    const wrong = connect({ kind: 'sse', url: `${url}/plain` })
    await until(() => has(wrong, 'close'))
    expect(of(wrong)[0]!.data).toContain('Not an event stream')
  })
})

describe('Socket.IO', () => {
  let server: http.Server
  let io: SocketServer
  let url: string

  beforeAll(async () => {
    server = http.createServer()
    io = new SocketServer(server, { path: '/live' })
    const room = io.of('/room')
    room.use((socket, next) =>
      socket.handshake.auth.token === 'good' ? next() : next(new Error('bad token')),
    )
    room.on('connection', (socket) => {
      socket.emit('welcome', { header: socket.handshake.headers['x-who'] })
      socket.on('say', (value, done) => {
        socket.emit('said', value)
        done?.('got it')
      })
    })
    url = `http://127.0.0.1:${await listen(server)}`
  })
  afterAll(() => void io.close())

  const options = { kind: 'socketio' as const, socketPath: '/live' }

  it('authenticates, emits, acknowledges and listens to every event', async () => {
    const id = connect({
      ...options,
      url: `${url}/room`,
      authPayload: '{"token":"good"}',
      headers: [{ name: 'X-Who', value: 'me' }],
    })
    await until(() => incoming(id).length === 1)
    expect(incoming(id)[0]!.label).toBe('welcome')
    expect(JSON.parse(incoming(id)[0]!.data)).toEqual({ header: 'me' })

    manager.send(id, message('{"n":1}', 'say', true))
    await until(() => incoming(id).length === 3)
    const byLabel = Object.fromEntries(incoming(id).map((event) => [event.label, event.data]))
    expect(JSON.parse(byLabel.said!)).toEqual({ n: 1 })
    expect(byLabel['ack say']).toBe('"got it"')
    expect(() => manager.send(id, message('x', '  '))).toThrow('name of the event')
  })

  it('shows why the server refused', async () => {
    const id = connect({ ...options, url: `${url}/room`, authPayload: '{"token":"no"}' })
    await until(() => has(id, 'close'))
    expect(of(id).find((event) => event.type === 'error')!.data).toContain('bad token')

    const bad = connect({ ...options, url, authPayload: '[1]' })
    expect(of(bad)[0]!.data).toContain('JSON object')
  })
})

const PROTO = `
syntax = "proto3";
package demo.v1;
enum Mood { CALM = 0; LOUD = 1; }
message Ask { string name = 1; int64 count = 2; Mood mood = 3; repeated Tag tags = 4; }
message Tag { string key = 1; }
message Answer { string text = 1; }
service Greeter {
  rpc Hello(Ask) returns (Answer);
  rpc Many(Ask) returns (stream Answer);
  rpc Collect(stream Ask) returns (Answer);
  rpc Chat(stream Ask) returns (stream Answer);
}
`
const directory = mkdtempSync(path.join(os.tmpdir(), 'flitzer-grpc-'))
const protoPath = path.join(directory, 'demo.proto')
writeFileSync(protoPath, PROTO)
afterAll(() => rmSync(directory, { recursive: true, force: true }))

describe('gRPC', () => {
  const definition = protoLoader.loadSync(protoPath, { longs: String, enums: String })
  const service = (grpc.loadPackageDefinition(definition) as never as Demo).demo.v1.Greeter.service
  interface Demo {
    demo: { v1: { Greeter: { service: grpc.ServiceDefinition } } }
  }
  interface Ask {
    name: string
    count: string
  }

  const implementation: grpc.UntypedServiceImplementation = {
    Hello(call: grpc.ServerUnaryCall<Ask, object>, done: grpc.sendUnaryData<object>) {
      if (!call.request.name) {
        return done({ code: grpc.status.INVALID_ARGUMENT, details: 'name is required' })
      }
      const auth = call.metadata.get('authorization')[0] ?? 'anonymous'
      done(null, { text: `${call.request.name} ${call.request.count} ${String(auth)}` })
    },
    Many(call: grpc.ServerWritableStream<Ask, object>) {
      for (const n of [1, 2, 3]) call.write({ text: `${call.request.name} ${n}` })
      call.end()
    },
    Collect(call: grpc.ServerReadableStream<Ask, object>, done: grpc.sendUnaryData<object>) {
      const names: string[] = []
      call.on('data', (ask: Ask) => names.push(ask.name))
      call.on('end', () => done(null, { text: names.join('+') }))
    },
    Chat(call: grpc.ServerDuplexStream<Ask, object>) {
      call.on('data', (ask: Ask) => call.write({ text: `re ${ask.name}` }))
      call.on('end', () => call.end())
    },
  }

  const servers: grpc.Server[] = []
  async function serve(reflection: boolean) {
    const server = new grpc.Server()
    server.addService(service, implementation)
    if (reflection) new ReflectionService(definition).addToServer(server)
    servers.push(server)
    return new Promise<string>((resolve, reject) =>
      server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, port) =>
        error ? reject(error) : resolve(`127.0.0.1:${port}`),
      ),
    )
  }
  let reflecting: string
  let silent: string
  beforeAll(async () => {
    reflecting = await serve(true)
    silent = await serve(false)
  })
  afterAll(() => servers.forEach((server) => server.forceShutdown()))

  const describeWith = (url: string, protoFileId: string | null) =>
    describeGrpc(
      { url, headers: [], verifyTls: true, protoFileId },
      protoFileId ? { protoPath } : {},
    )

  it('chooses TLS by scheme, and for anything that is not this computer', () => {
    expect(grpcTarget('localhost:50051')).toEqual({ address: 'localhost:50051', secure: false })
    expect(grpcTarget('api.test:443').secure).toBe(true)
    expect(grpcTarget('grpc://api.test:80').secure).toBe(false)
    expect(grpcTarget('grpcs://localhost:1').secure).toBe(true)
    expect(() => grpcTarget('http://h/path')).toThrow('host:port')
  })

  it.each([
    ['reflection', null],
    ['a .proto file', 'file-1'],
  ])('discovers services and methods through %s', async (_name, protoFileId) => {
    const found = await describeWith(protoFileId ? silent : reflecting, protoFileId)
    const greeter = found.services.find((item) => item.name === 'demo.v1.Greeter')!
    expect(greeter.methods.map((m) => [m.name, m.clientStream, m.serverStream])).toEqual([
      ['Hello', false, false],
      ['Many', false, true],
      ['Collect', true, false],
      ['Chat', true, true],
    ])
    expect(JSON.parse(greeter.methods[0]!.template)).toEqual({
      name: '',
      count: 0,
      mood: 'CALM',
      tags: [{ key: '' }],
    })
  })

  it('says when there is no reflection', async () => {
    await expect(describeWith(silent, null)).rejects.toThrow('does not offer reflection')
  })

  const call = (method: string, body: string, patch: Partial<ConnectRequest> = {}) =>
    connect({
      kind: 'grpc',
      url: reflecting,
      service: 'demo.v1.Greeter',
      method,
      message: body,
      ...patch,
    })

  it('makes a unary call with metadata and shows the status', async () => {
    const id = call('Hello', '{"name":"Ada","count":"9","extra":1}', {
      headers: [{ name: 'Authorization', value: 'Bearer g' }],
    })
    await until(() => has(id, 'close'))
    expect(JSON.parse(incoming(id)[0]!.data)).toEqual({ text: 'Ada 9 Bearer g' })
    expect(of(id).find((event) => event.type === 'info')!.data).toContain('extra')
    expect(of(id).at(-1)).toMatchObject({ type: 'close', label: 'OK' })

    const failed = call('Hello', '{}')
    await until(() => has(failed, 'close'))
    expect(of(failed).find((event) => event.type === 'error')).toMatchObject({
      label: 'INVALID_ARGUMENT',
      data: 'name is required',
    })
  })

  it('streams from the server, from the client and both ways', async () => {
    const many = call('Many', '{"name":"n"}', { protoFileId: 'file-1', url: silent })
    await until(() => has(many, 'close'))
    expect(incoming(many)).toHaveLength(3)

    for (const [method, expected] of [
      ['Collect', ['a+b']],
      ['Chat', ['re a', 're b']],
    ] as const) {
      const id = call(method, '')
      await until(() => has(id, 'open'))
      manager.send(id, message('{"name":"a"}'))
      manager.send(id, message('{"name":"b"}'))
      manager.end(id)
      await until(() => has(id, 'close'))
      expect(incoming(id).map((event) => JSON.parse(event.data).text)).toEqual(expected)
    }
  })

  it('cancels a call, and reports bad input without sending', async () => {
    const id = call('Chat', '')
    await until(() => has(id, 'open'))
    manager.close(id)
    expect(of(id).at(-1)).toMatchObject({ type: 'close', label: 'CANCELLED' })

    for (const [method, body, text] of [
      ['Nope', '{}', 'no method'],
      ['Hello', '{', 'not valid JSON'],
      ['Hello', '[1]', 'JSON object'],
    ] as const) {
      const bad = call(method, body)
      await until(() => has(bad, 'close'))
      expect(of(bad).find((event) => event.type === 'error')!.data).toContain(text)
    }
  })
})
