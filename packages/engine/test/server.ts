/** Local servers for the integration tests: no test depends on the internet. */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import https from 'node:https'
import net, { type AddressInfo } from 'node:net'
import zlib from 'node:zlib'
import { generate } from 'selfsigned'

export interface Echo {
  method: string
  url: string
  headers: Record<string, string>
  rawHeaders: string[]
  body: string
}

function handle(request: IncomingMessage, response: ServerResponse) {
  const chunks: Buffer[] = []
  request.on('data', (chunk) => chunks.push(chunk))
  request.on('end', () => {
    const url = new URL(request.url!, 'http://local')
    const param = url.searchParams
    const send = (
      status: number,
      body: string | Buffer,
      headers: http.OutgoingHttpHeaders = {},
    ) => {
      response.writeHead(status, headers)
      response.end(body)
    }

    switch (url.pathname) {
      case '/status':
        return send(Number(param.get('code')), 'status')
      case '/redirect':
        return send(Number(param.get('code') ?? 302), '', { location: param.get('to')! })
      case '/loop':
        return send(302, '', { location: '/loop' })
      case '/gzip':
        return send(200, zlib.gzipSync('compressed '.repeat(100)), { 'content-encoding': 'gzip' })
      case '/br':
        return send(200, zlib.brotliCompressSync('brotli'), { 'content-encoding': 'br' })
      case '/bad-gzip':
        return send(200, 'not gzip', { 'content-encoding': 'gzip' })
      case '/large':
        return send(200, Buffer.alloc(Number(param.get('bytes')), 'a'))
      case '/binary':
        return send(200, Buffer.from([0, 255, 1, 254]))
      case '/set-cookie':
        return send(200, 'ok', { 'set-cookie': ['session=abc; Path=/; HttpOnly', 'theme=dark'] })
      case '/slow':
        return // never answers
      case '/stall':
        response.writeHead(200)
        response.write('start')
        return // never finishes
      case '/cut':
        response.writeHead(200, { 'content-length': '100' })
        response.write('short')
        return setImmediate(() => response.socket?.destroy())
      default: {
        const echo: Echo = {
          method: request.method!,
          url: request.url!,
          headers: request.headers as Record<string, string>,
          rawHeaders: request.rawHeaders,
          body: Buffer.concat(chunks).toString('utf8'),
        }
        return send(200, JSON.stringify(echo), { 'content-type': 'application/json' })
      }
    }
  })
}

export interface Running {
  url: string
  port: number
  close: () => Promise<void>
}

async function listen(server: net.Server, protocol: 'http' | 'https'): Promise<Running> {
  const sockets = new Set<net.Socket>()
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    port,
    url: `${protocol}://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

export const startHttp = () => listen(http.createServer(handle), 'http')

export async function startHttps() {
  const pems = await generate([{ name: 'commonName', value: 'localhost' }], {
    keySize: 2048,
    extensions: [
      { name: 'basicConstraints', cA: true },
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
        ],
      },
    ],
  })
  const server = https.createServer({ key: pems.private, cert: pems.cert }, handle)
  return { ...(await listen(server, 'https')), certificate: pems.cert }
}

/** A forward proxy: plain requests are relayed, CONNECT opens a tunnel. */
export async function startProxy(requiredAuth?: string) {
  const seen: string[] = []
  const allowed = (request: IncomingMessage) =>
    !requiredAuth ||
    request.headers['proxy-authorization'] ===
      `Basic ${Buffer.from(requiredAuth).toString('base64')}`

  const server = http.createServer((request, response) => {
    seen.push(`${request.method} ${request.url}`)
    if (!allowed(request)) {
      response.writeHead(407)
      return response.end()
    }
    const upstream = http.request(
      request.url!,
      { method: request.method, headers: request.headers },
      (reply) => {
        response.writeHead(reply.statusCode!, reply.headers)
        reply.pipe(response)
      },
    )
    request.pipe(upstream)
  })
  server.on('connect', (request, client: net.Socket, head) => {
    seen.push(`CONNECT ${request.url}`)
    if (!allowed(request)) {
      return client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
    }
    const [host, port] = request.url!.split(':')
    const upstream = net.connect(Number(port), host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      upstream.write(head)
      upstream.pipe(client).pipe(upstream)
    })
    upstream.on('error', () => client.destroy())
    client.on('error', () => upstream.destroy())
  })
  return { ...(await listen(server, 'http')), seen }
}

/** A port with nothing listening on it. */
export async function closedPort(): Promise<number> {
  const server = await startHttp()
  await server.close()
  return server.port
}
