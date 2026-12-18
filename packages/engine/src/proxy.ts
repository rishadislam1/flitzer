import http from 'node:http'
import https from 'node:https'
import type net from 'node:net'
import { EngineError } from './errors'
import type { Header } from './headers'

export function parseProxy(value: string | null): URL | null {
  if (!value?.trim()) return null
  let url: URL
  try {
    url = new URL(value.includes('://') ? value : `http://${value}`)
  } catch {
    throw new EngineError('PROXY', 'The proxy address is not valid')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EngineError('PROXY', 'Only HTTP and HTTPS proxies are supported')
  }
  return url
}

export function proxyAuthorization(proxy: URL): Header[] {
  if (!proxy.username) return []
  const pair = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`
  return [['Proxy-Authorization', `Basic ${Buffer.from(pair).toString('base64')}`]]
}

/** Asks the proxy for a raw connection to the target (HTTP CONNECT), for HTTPS requests. */
export function openProxyTunnel(
  proxy: URL,
  hostname: string,
  port: number,
  ca: string[],
  signal: AbortSignal,
): Promise<net.Socket> {
  const target = `${hostname.includes(':') ? `[${hostname}]` : hostname}:${port}`
  const module = proxy.protocol === 'https:' ? https : http

  return new Promise((resolve, reject) => {
    const failed = (detail: string, cause: string | null = null) =>
      new EngineError('PROXY', `The proxy could not connect: ${detail}`, 'connect', cause)

    const request = module.request({
      method: 'CONNECT',
      hostname: proxy.hostname,
      port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80),
      path: target,
      headers: ['Host', target, ...proxyAuthorization(proxy).flat()],
      agent: false,
      signal,
      ...(proxy.protocol === 'https:' ? { ca } : {}),
    })
    request.on('error', (error: NodeJS.ErrnoException) =>
      reject(failed(error.message, error.code ?? null)),
    )
    request.on('connect', (response, socket) => {
      if (response.statusCode === 200) return resolve(socket)
      socket.destroy()
      reject(failed(`${response.statusCode} ${response.statusMessage}`))
    })
    request.end()
  })
}
