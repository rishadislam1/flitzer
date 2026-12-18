/** WebSocket, SSE, Socket.IO, gRPC and GraphQL in the real app, against servers on this computer. */
import * as grpc from '@grpc/grpc-js'
import * as protoLoader from '@grpc/proto-loader'
import { ReflectionService } from '@grpc/reflection'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Server as SocketServer } from 'socket.io'
import { WebSocketServer } from 'ws'

test.describe.configure({ mode: 'serial' })

const PROTO = `
syntax = "proto3";
package demo;
message Ask { string name = 1; }
message Answer { string text = 1; }
service Greeter {
  rpc Hello(Ask) returns (Answer);
}
`

let app: ElectronApplication
let page: Page
let profile: string
let server: http.Server
let sockets: WebSocketServer
let io: SocketServer
let rpc: grpc.Server
let address = ''
let rpcAddress = ''

test.beforeAll(async () => {
  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))

  server = http.createServer((request, response) => {
    if (request.url === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      return void response.write('event: tick\nid: 1\ndata: first tick\n\n')
    }
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const { query, variables } = JSON.parse(body || '{}')
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          data: { asked: query, name: variables?.name ?? null },
          errors: [{ message: 'one field failed', path: ['extra'] }],
        }),
      )
    })
  })
  io = new SocketServer(server)
  io.on('connection', (socket) => {
    socket.on('say', (value, done) => done?.({ heard: value }))
  })
  sockets = new WebSocketServer({ noServer: true })
  server.on('upgrade', (request, socket, head) => {
    if (request.url!.startsWith('/socket.io')) return
    sockets.handleUpgrade(request, socket, head, (client) => {
      client.send(`hello ${request.headers.authorization ?? 'stranger'}`)
      client.on('message', (data) => client.send(`echo ${String(data)}`))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  address = `127.0.0.1:${(server.address() as AddressInfo).port}`

  const protoFile = path.join(profile, 'demo.proto')
  writeFileSync(protoFile, PROTO)
  const definition = protoLoader.loadSync(protoFile)
  rpc = new grpc.Server()
  const loaded = grpc.loadPackageDefinition(definition) as unknown as {
    demo: { Greeter: { service: grpc.ServiceDefinition } }
  }
  rpc.addService(loaded.demo.Greeter.service, {
    Hello: (
      call: grpc.ServerUnaryCall<{ name: string }, object>,
      done: grpc.sendUnaryData<object>,
    ) => done(null, { text: `hi ${call.request.name}` }),
  })
  new ReflectionService(definition).addToServer(rpc)
  rpcAddress = await new Promise((resolve, reject) =>
    rpc.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, port) =>
      error ? reject(error) : resolve(`127.0.0.1:${port}`),
    ),
  )

  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
})

test.afterAll(async () => {
  await app?.close()
  rpc?.forceShutdown()
  sockets?.close()
  server?.closeAllConnections()
  await io?.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const log = () => page.getByRole('region', { name: 'Connection log' })
const connectionStatus = () => page.getByRole('main').getByRole('status')

async function newConnection(name: string, url: string) {
  await page.getByRole('button', { name: 'New connection' }).click()
  await page.getByRole('menuitem', { name }).click()
  await page.getByLabel('Connection URL').fill(url)
}

/** Replaces what an editor holds. */
async function type(label: string, text: string) {
  const editor = page
    .locator('.monaco-editor')
    .filter({ has: page.getByRole('textbox', { name: label }) })
  await editor.locator('.view-lines').click()
  await page.keyboard.press('Control+A')
  await page.keyboard.insertText(text)
  // Drop the closing brackets the editor added by itself.
  await page.keyboard.press('Control+Shift+End')
  await page.keyboard.press('Delete')
}

test('talks over a WebSocket with its authorization, then disconnects', async () => {
  await newConnection('WebSocket', `ws://${address}/chat`)
  await page.getByRole('tab', { name: 'Authorization' }).click()
  await page.getByRole('radiogroup', { name: 'Authorization type' }).getByText('Bearer').click()
  await page.getByRole('textbox', { name: 'Token' }).fill('secret')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(connectionStatus()).toHaveText('Connected')
  await expect(log()).toContainText('hello Bearer secret')

  await page.getByRole('tab', { name: 'Message' }).click()
  await type('Message', 'ping')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(log()).toContainText('echo ping')

  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(connectionStatus()).toHaveText('Disconnected')
  await expect(log()).toContainText('Closed (1000)')
})

test('lists server-sent events as they arrive', async () => {
  await newConnection('Server-Sent Events', `http://${address}/events`)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(log()).toContainText('tick #1')
  await expect(log()).toContainText('first tick')
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(connectionStatus()).toHaveText('Disconnected')
})

test('emits a Socket.IO event and shows the acknowledgement', async () => {
  await newConnection('Socket.IO', `http://${address}`)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(connectionStatus()).toHaveText('Connected')
  await page.getByRole('main').getByRole('textbox', { name: 'Event' }).fill('say')
  await page.getByLabel('Expect an acknowledgement').check()
  await type('Message', '{"n":41}')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(log()).toContainText('ack say')
  await expect(log()).toContainText('"heard": { "n": 41 }')
})

test('finds gRPC methods by reflection and calls one', async () => {
  await newConnection('gRPC', `grpc://${rpcAddress}`)
  await page.getByRole('button', { name: 'Load services' }).click()
  await page.getByLabel('Service').selectOption('demo.Greeter')
  await page.getByLabel('Method').selectOption('Hello')
  await type('Message', '{"name":"Ada"}')
  await page.getByRole('button', { name: 'Invoke' }).click()
  await expect(log()).toContainText('hi Ada')
  await expect(log()).toContainText('Finished with 0 OK')
})

test('sends a GraphQL query with variables and reads data and errors', async () => {
  await page.getByRole('button', { name: 'Open a new tab' }).click()
  await page.getByLabel('Request URL').fill(`http://${address}/graphql`)
  await page.getByRole('tab', { name: /^Body/ }).click()
  await page.getByRole('radiogroup', { name: 'Body type' }).getByText('GraphQL').click()
  await type('GraphQL query', 'query Who { me }')
  await type('GraphQL variables', '{"name":"Ada"}')
  await page.getByRole('button', { name: 'Send', exact: true }).click()

  const response = page.getByRole('region', { name: /Response/ })
  await expect(response.getByRole('list', { name: 'GraphQL errors' })).toContainText(
    'one field failed',
  )
  await expect(response).toContainText('query Who { me }')
  await expect(response).toContainText('Ada')
})

test('keeps connections in history, and opens one again', async () => {
  await page.getByRole('button', { name: 'History' }).click()
  const sidebar = page.getByRole('complementary')
  await sidebar
    .getByRole('radiogroup', { name: 'Kind of history' })
    .getByText('Connections')
    .click()
  const list = sidebar.getByRole('list', { name: 'Connection history' })
  await expect(list.getByRole('listitem')).toHaveCount(4)
  await expect(list).toContainText('2 received')

  await list.getByRole('button', { name: /^WS / }).click()
  await expect(page.getByLabel('Connection URL')).toHaveValue(`ws://${address}/chat`)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(log()).toContainText('hello Bearer secret')
})
