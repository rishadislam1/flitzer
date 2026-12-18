/**
 * Talks to the Flitzer server: keeps the session, renews access tokens and listens for change
 * notifications. The refresh token is handed to `remember`, which stores it encrypted; the access
 * token is only ever held in memory.
 */
import { tunnelAgent } from '@flitzer/engine'
import tls from 'node:tls'
import WebSocket from 'ws'
import type { GoogleGrant } from './google'

export interface Session {
  serverUrl: string
  userId: string
  email: string
  name: string
  refreshToken: string
}

/** A message that is fit to show. */
export class CloudError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status = 0, code = '') {
    super(message)
    this.name = 'CloudError'
    this.status = status
    this.code = code
  }
}

interface Tokens {
  accessToken: string
  accessTokenExpiresAt: string
  refreshToken: string
}

/** Unencrypted connections are only allowed to this computer. */
export function serverAddress(input: string): string {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new CloudError('Enter the server address, for example https://flitzer.example.com')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new CloudError('Use an https address. Plain http is only allowed for this computer.')
  }
  if (url.username || url.password) throw new CloudError('Leave credentials out of the address.')
  return url.origin + url.pathname.replace(/\/+$/, '')
}

export class CloudClient {
  private session: Session | null
  private access: { token: string; expires: number } | null = null
  private renewing: Promise<void> | null = null
  private readonly remember: (session: Session | null) => void
  private readonly fetch: typeof fetch
  private readonly proxyFor: (url: URL) => Promise<string | null>

  constructor(
    session: Session | null,
    remember: (session: Session | null) => void,
    fetcher: typeof fetch = fetch,
    proxyFor: (url: URL) => Promise<string | null> = async () => null,
  ) {
    this.proxyFor = proxyFor
    this.session = session
    this.remember = remember
    this.fetch = fetcher
  }

  get account(): Session | null {
    return this.session
  }

  async signIn(serverUrl: string, email: string, password: string, deviceName: string) {
    const base = serverAddress(serverUrl)
    const tokens = await this.send<Tokens>(base, 'POST', '/auth/login', {
      email,
      password,
      deviceName,
    })
    await this.adopt(base, tokens)
  }

  /** The client id to send people to Google with, if the server offers it. */
  async googleClientId(serverUrl: string): Promise<string> {
    const { google } = await this.send<{ google: { clientId: string } | null }>(
      serverAddress(serverUrl),
      'GET',
      '/auth/providers',
    )
    if (!google) throw new CloudError('This server does not offer Google sign-in.')
    return google.clientId
  }

  async signInWithGoogle(serverUrl: string, grant: GoogleGrant, deviceName: string) {
    const base = serverAddress(serverUrl)
    const tokens = await this.send<Tokens>(base, 'POST', '/auth/google', { ...grant, deviceName })
    await this.adopt(base, tokens)
  }

  private async adopt(base: string, tokens: Tokens) {
    const me = await this.send<{ id: string; email: string; displayName: string }>(
      base,
      'GET',
      '/me',
      undefined,
      tokens.accessToken,
    )
    this.keep(tokens, {
      serverUrl: base,
      userId: me.id,
      email: me.email,
      name: me.displayName,
      refreshToken: tokens.refreshToken,
    })
  }

  register(serverUrl: string, body: { email: string; password: string; displayName: string }) {
    return this.send(serverAddress(serverUrl), 'POST', '/auth/register', body)
  }

  /** Ends the session on the server if it can be reached, and forgets it here either way. */
  async signOut(): Promise<void> {
    try {
      if (this.session) await this.request('POST', '/auth/logout')
    } catch {
      // Offline or already ended: the local copy is dropped regardless.
    }
    this.session = null
    this.access = null
    this.remember(null)
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const session = this.signedIn()
    try {
      return await this.send<T>(session.serverUrl, method, path, body, await this.token())
    } catch (error) {
      if (!(error instanceof CloudError) || error.status !== 401) throw error
      this.access = null
      return this.send<T>(session.serverUrl, method, path, body, await this.token())
    }
  }

  async token(): Promise<string> {
    if (!this.access || this.access.expires - Date.now() < 30_000) {
      // A refresh token works once, so only one renewal may be under way.
      this.renewing ??= this.renew().finally(() => (this.renewing = null))
      await this.renewing
    }
    return this.access!.token
  }

  /** Calls `changed` with a workspace id whenever the server says so. Returns how to stop. */
  listen(changed: (workspaceId: string) => void, live: (connected: boolean) => void): () => void {
    let socket: WebSocket | undefined
    let timer: NodeJS.Timeout | undefined
    let stopped = false
    let wait = 1_000
    const retry = () => {
      live(false)
      if (stopped) return
      timer = setTimeout(() => void connect(), wait)
      wait = Math.min(wait * 2, 30_000)
    }
    const connect = async () => {
      try {
        const token = await this.token()
        if (stopped) return
        const url = `${this.signedIn().serverUrl.replace(/^http/, 'ws')}/hubs/workspaces`
        // SignalR's JSON protocol: records end with a separator character.
        const separator = '\u001e'
        const server = new URL(url.replace(/^ws/, 'http'))
        const proxy = await this.proxyFor(server)
        socket = new WebSocket(url, {
          agent: proxy ? tunnelAgent(proxy, server.protocol === 'https:', true) : undefined,
          headers: { Authorization: `Bearer ${token}` },
          ca: [...tls.rootCertificates, ...tls.getCACertificates('system')],
          maxPayload: 64 * 1024,
        })
        socket.on('open', () => socket!.send(`{"protocol":"json","version":1}${separator}`))
        socket.on('message', (data) => {
          for (const record of String(data).split(separator).filter(Boolean)) {
            const message = JSON.parse(record) as {
              type?: number
              target?: string
              arguments?: unknown[]
              error?: string
            }
            if (message.type === undefined && !message.error) {
              // The handshake was accepted.
              wait = 1_000
              live(true)
            } else if (message.type === 1 && message.target === 'changed') {
              changed(String(message.arguments?.[0]))
            } else if (message.type === 6) {
              socket!.send(`{"type":6}${separator}`)
            }
          }
        })
        socket.on('error', () => {})
        socket.on('close', retry)
      } catch {
        retry()
      }
    }
    void connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      socket?.close()
    }
  }

  private signedIn(): Session {
    if (!this.session) throw new CloudError('Sign in first.', 401)
    return this.session
  }

  private async renew(): Promise<void> {
    const session = this.signedIn()
    try {
      const tokens = await this.send<Tokens>(session.serverUrl, 'POST', '/auth/refresh', {
        refreshToken: session.refreshToken,
      })
      if (this.session !== session) return
      this.keep(tokens, { ...session, refreshToken: tokens.refreshToken })
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) {
        this.session = null
        this.remember(null)
        throw new CloudError('Your session has ended. Sign in again.', 401)
      }
      throw error
    }
  }

  private keep(tokens: Tokens, session: Session) {
    this.session = session
    this.access = {
      token: tokens.accessToken,
      expires: Date.parse(tokens.accessTokenExpiresAt),
    }
    this.remember(session)
  }

  private async send<T>(
    base: string,
    method: string,
    path: string,
    body?: unknown,
    token?: string,
  ): Promise<T> {
    let response: Response
    try {
      response = await this.fetch(`${base}/api/v1${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        // A redirect could carry the password or token somewhere else.
        redirect: 'error',
        // A free hosted server sleeps when idle and takes about a minute to wake.
        signal: AbortSignal.timeout(90_000),
      })
    } catch {
      throw new CloudError('The server cannot be reached.')
    }
    const text = await response.text()
    let json: unknown
    try {
      json = text ? JSON.parse(text) : undefined
    } catch {
      throw new CloudError('That address does not answer like a Flitzer server.', response.status)
    }
    if (!response.ok) {
      const problem = (json ?? {}) as {
        detail?: string
        title?: string
        code?: string
        errors?: Record<string, string[]>
      }
      const message =
        problem.detail ??
        Object.values(problem.errors ?? {})
          .flat()
          .join(' ')
      throw new CloudError(
        message || problem.title || 'The server refused this.',
        response.status,
        problem.code,
      )
    }
    return json as T
  }
}
