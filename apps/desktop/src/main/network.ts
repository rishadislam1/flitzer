/**
 * The app's proxy: the computer's own by default, a chosen one, or none. Chromium applies it to
 * everything it fetches, and is also asked which proxy to use for the app's own connections.
 */
import type { NetworkSettings, NetworkSettingsInput } from '@flitzer/contracts'
import { StorageError, type Storage } from '@flitzer/storage'

/** What Electron's session provides. */
export interface ProxySession {
  setProxy(config: {
    mode: 'system' | 'direct' | 'fixed_servers'
    proxyRules?: string
    proxyBypassRules?: string
  }): Promise<void>
  resolveProxy(url: string): Promise<string>
  closeAllConnections(): Promise<void>
}

interface Stored {
  mode: NetworkSettings['mode']
  url: string
  bypass: string
  username: string
  password: string
}

const DEFAULTS: Stored = { mode: 'system', url: '', bypass: '', username: '', password: '' }

/** `host:port` or an http(s) address, without credentials. */
function address(value: string): URL {
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch {
    // Reported below.
  }
  throw new StorageError('Enter the proxy as host:port, without a user name or password.')
}

export function createNetwork(storage: Storage, session: ProxySession) {
  const stored = () => storage.settings.get<Stored>('network') ?? DEFAULTS

  async function apply(): Promise<void> {
    const { mode, url, bypass } = stored()
    await session.setProxy(
      mode === 'system'
        ? { mode: 'system' }
        : mode === 'off'
          ? { mode: 'direct' }
          : { mode: 'fixed_servers', proxyRules: address(url).origin, proxyBypassRules: bypass },
    )
    await session.closeAllConnections()
  }

  const view = (): NetworkSettings => {
    const { password, ...rest } = stored()
    return { ...rest, hasPassword: password !== '' }
  }

  /** The proxy address for `url`, or null to connect directly. */
  async function proxyFor(url: URL): Promise<string | null> {
    // PAC form: "PROXY host:port; DIRECT". The first entry is the one to use.
    const [first = 'DIRECT'] = (await session.resolveProxy(url.href)).split(';')
    const [kind = 'DIRECT', host] = first.trim().split(/\s+/)
    if (kind === 'DIRECT' || !host) return null
    if (kind !== 'PROXY' && kind !== 'HTTPS') {
      throw new StorageError('SOCKS proxies are not supported. Choose an HTTP proxy in Settings.')
    }
    const proxy = new URL(`${kind === 'HTTPS' ? 'https' : 'http'}://${host}`)
    const { mode, url: chosen, username, password } = stored()
    // Credentials go to the proxy they were entered for and no other.
    if (mode === 'manual' && username && address(chosen).host === proxy.host) {
      proxy.username = encodeURIComponent(username)
      proxy.password = encodeURIComponent(password)
    }
    return proxy.href
  }

  return {
    apply,
    view,
    proxyFor,
    async save({ password, ...input }: NetworkSettingsInput): Promise<NetworkSettings> {
      if (input.mode === 'manual') address(input.url)
      storage.settings.set('network', {
        ...input,
        password: password === undefined ? stored().password : (password ?? ''),
      })
      await apply()
      return view()
    },
    /** What would be used for an address, without its credentials. */
    async describe(target: string): Promise<string> {
      const value = URL.canParse(target) ? target : `https://${target}`
      if (!URL.canParse(value)) throw new StorageError('That is not an address.')
      const proxy = await proxyFor(new URL(value))
      return proxy ? `Through the proxy ${new URL(proxy).host}` : 'Directly, without a proxy'
    },
  }
}

export type Network = ReturnType<typeof createNetwork>
