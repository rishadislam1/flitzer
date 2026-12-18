/** One request and one response over Node's http stack. Redirects are handled above this. */
import http, { type IncomingMessage } from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { performance } from 'node:perf_hooks'
import tls from 'node:tls'
import type { RequestPhase, TlsInfo } from '@flitzer/contracts'
import { classifyError, EngineError } from './errors'
import type { Header } from './headers'
import { openProxyTunnel, proxyAuthorization } from './proxy'

/**
 * Restricts where requests may go. Used where the person asking is not the owner of the network,
 * as in the cloud worker. Every connection is checked, redirects included.
 */
export interface NetworkGuard {
  /** Throws if the URL itself is not allowed: scheme, port, host or an address written in it. */
  check: (url: URL) => void
  /** Resolves a name, failing if it leads somewhere forbidden. The socket uses this answer. */
  lookup: net.LookupFunction
}

export interface HopOptions {
  guard?: NetworkGuard

  method: string
  url: URL
  headers: Header[]
  body: Buffer | null
  verifyTls: boolean
  ca: string[]
  proxy: URL | null
  signal: AbortSignal
  onPhase: (phase: RequestPhase) => void
}

export interface Marks {
  dnsMs: number | null
  connectMs: number | null
  tlsMs: number | null
  firstByteMs: number
}

export interface Hop {
  response: IncomingMessage
  marks: Marks
  tls: TlsInfo | null
}

const name = (part: tls.PeerCertificate['subject'] | undefined) =>
  [part?.CN, part?.O].flat().filter(Boolean).join(', ')

function describeTls(socket: tls.TLSSocket): TlsInfo {
  const certificate = socket.getPeerCertificate()
  return {
    protocol: socket.getProtocol() ?? '',
    cipher: socket.getCipher()?.name ?? '',
    authorized: socket.authorized,
    authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
    subject: name(certificate.subject),
    issuer: name(certificate.issuer),
    validFrom: certificate.valid_from ?? '',
    validTo: certificate.valid_to ?? '',
  }
}

export function sendHop(options: HopOptions): Promise<Hop> {
  const { url, proxy, signal } = options
  const secure = url.protocol === 'https:'
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const port = Number(url.port) || (secure ? 443 : 80)
  const started = performance.now()
  const since = (from: number) => performance.now() - from
  const marks: Marks = { dnsMs: null, connectMs: null, tlsMs: null, firstByteMs: 0 }
  let phase: RequestPhase = net.isIP(hostname) ? 'connect' : 'dns'
  const enter = (next: RequestPhase) => {
    phase = next
    options.onPhase(next)
  }
  enter(phase)

  /** Records name resolution, connection and handshake as the socket goes through them. */
  const watch = (socket: net.Socket, encrypted: boolean) => {
    let mark = performance.now()
    socket.once('lookup', (error) => {
      if (error) return // Stay in the DNS phase, so the failure is reported there.
      marks.dnsMs = since(mark)
      mark = performance.now()
      enter('connect')
    })
    socket.once('connect', () => {
      marks.connectMs = since(mark)
      mark = performance.now()
      enter(encrypted ? 'tls' : 'response')
    })
    if (encrypted) {
      socket.once('secureConnect', () => {
        marks.tlsMs = since(mark)
        enter('response')
      })
    }
  }

  const tlsOptions: tls.ConnectionOptions = {
    rejectUnauthorized: options.verifyTls,
    ca: options.ca,
    // Server Name Indication must not be an IP address.
    servername: net.isIP(hostname) ? '' : hostname,
  }

  return new Promise<Hop>((resolve, reject) => {
    const fail = (error: unknown) => reject(classifyError(error, phase))

    const start = (tunnel: net.Socket | null) => {
      let tlsInfo: TlsInfo | null = null
      const forwardThroughProxy = proxy !== null && !secure
      const headers: Header[] = [...options.headers]
      if (forwardThroughProxy) headers.push(...proxyAuthorization(proxy))

      const requestOptions: https.RequestOptions = {
        ...(options.guard ? { lookup: options.guard.lookup } : {}),
        method: options.method,
        headers: headers.flat(),
        signal,
        // A fresh connection per request, so every timing is real.
        agent: false,
        ...(forwardThroughProxy
          ? {
              protocol: proxy.protocol,
              hostname: proxy.hostname,
              port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80),
              path: url.href,
              ...(proxy.protocol === 'https:' ? { rejectUnauthorized: true, ca: options.ca } : {}),
            }
          : { protocol: url.protocol, hostname, port, path: url.pathname + url.search }),
      }

      if (tunnel) {
        const socket = tls.connect({ ...tlsOptions, socket: tunnel })
        const handshake = performance.now()
        enter('tls')
        socket.once('secureConnect', () => {
          marks.tlsMs = since(handshake)
          enter('response')
        })
        requestOptions.createConnection = () => socket
        delete requestOptions.agent
      } else if (secure) {
        Object.assign(requestOptions, tlsOptions)
      }

      const module =
        (forwardThroughProxy ? proxy.protocol : url.protocol) === 'https:' ? https : http
      let request: http.ClientRequest
      try {
        request = module.request(requestOptions)
      } catch (error) {
        // Invalid header names and values are rejected here.
        tunnel?.destroy()
        fail(error)
        return
      }

      request.on('socket', (socket) => {
        if (!tunnel) watch(socket, socket instanceof tls.TLSSocket)
        if (socket instanceof tls.TLSSocket && secure) {
          socket.once('secureConnect', () => (tlsInfo = describeTls(socket)))
        }
      })
      request.on('error', fail)
      request.on('response', (response) => {
        marks.firstByteMs = since(started)
        enter('download')
        resolve({ response, marks, tls: tlsInfo })
      })
      // A HEAD or GET without a body must not be sent as chunked.
      request.end(options.body ?? undefined)
    }

    try {
      if (options.guard) {
        // A proxy would connect on our behalf, out of the guard's sight.
        if (proxy) throw new EngineError('INVALID_REQUEST', 'A proxy cannot be used here')
        options.guard.check(url)
      }
    } catch (error) {
      fail(error)
      return
    }

    if (proxy && secure) {
      openProxyTunnel(proxy, hostname, port, options.ca, signal).then(start, fail)
    } else {
      start(null)
    }
  }).catch((error) => {
    if (signal.aborted) throw new EngineError('CANCELLED', 'The request was cancelled', phase)
    throw error
  })
}
