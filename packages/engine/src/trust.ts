import tls from 'node:tls'

let cached: string[] | undefined

/**
 * Node ships its own root list and ignores the operating system's. Adding the system store lets
 * company certificate authorities and trusted local development certificates work.
 */
export function systemTrust(): string[] {
  cached ??= [...tls.getCACertificates('default'), ...tls.getCACertificates('system')]
  return cached
}
