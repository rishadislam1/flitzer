/** An agent for long-lived connections (WebSocket, Socket.IO, event streams) through a proxy. */
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { openProxyTunnel, parseProxy } from './proxy'
import { systemTrust } from './trust'

export function tunnelAgent(proxyUrl: string, secure: boolean, verifyTls: boolean): http.Agent {
  const proxy = parseProxy(proxyUrl)!
  const ca = systemTrust()
  const agent = secure ? new https.Agent() : new http.Agent()
  // Node waits for the callback when nothing is returned.
  agent.createConnection = ((
    options: { host?: string; hostname?: string; port?: number | string },
    callback: (error: Error | null, socket?: net.Socket) => void,
  ) => {
    const host = String(options.host ?? options.hostname).replace(/^\[|\]$/g, '')
    const port = Number(options.port) || (secure ? 443 : 80)
    openProxyTunnel(proxy, host, port, ca, new AbortController().signal).then(
      (tunnel) =>
        callback(
          null,
          secure
            ? tls.connect({
                socket: tunnel,
                servername: net.isIP(host) ? '' : host,
                rejectUnauthorized: verifyTls,
                ca,
              })
            : tunnel,
        ),
      (error: Error) => callback(error),
    )
    return undefined
  }) as http.Agent['createConnection']
  return agent
}
