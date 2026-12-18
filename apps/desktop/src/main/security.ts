/** Pure security rules, kept free of Electron imports so they can be unit tested. */
import path from 'node:path'

export const APP_SCHEME = 'app'
export const APP_HOST = 'renderer'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

export const PRODUCTION_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  // Monaco creates style elements and style attributes at runtime. Scripts stay locked down.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

/** Vite's dev server injects inline scripts and styles and uses a websocket for reloading. */
export function developmentCsp(devServerUrl: string): string {
  const { host } = new URL(devServerUrl)
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self' ws://${host}`,
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ')
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

/** True only for pages that belong to this application. */
export function isAppUrl(value: string, devServerUrl?: string): boolean {
  const url = parseUrl(value)
  if (!url) return false
  if (url.protocol === `${APP_SCHEME}:`) return url.host === APP_HOST
  return devServerUrl !== undefined && url.origin === new URL(devServerUrl).origin
}

/** Only web links may be handed to the operating system. */
export function isSafeExternalUrl(value: string): boolean {
  const protocol = parseUrl(value)?.protocol
  return protocol === 'https:' || protocol === 'http:'
}

/** Maps an app:// URL to a file inside `root`, or undefined if it would escape it. */
export function resolveAppFile(root: string, requestUrl: string): string | undefined {
  const url = parseUrl(requestUrl)
  if (!url || url.host !== APP_HOST) return undefined
  let pathname: string
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return undefined
  }
  if (pathname.includes('\0')) return undefined
  const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
  const relative = path.relative(root, file)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return undefined
  return file
}
