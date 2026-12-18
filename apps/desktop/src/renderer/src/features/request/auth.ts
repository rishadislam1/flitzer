/** Turns the Authorization tab into a header or a query parameter. */
import type { NameValue } from '@flitzer/contracts'
import type { RequestDraft } from '@/store/workspace'

/** btoa handles Latin-1 only, so encode as UTF-8 first. */
function toBase64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)))
}

/** The tab wins over a header of the same name typed by hand. `query` is added to. */
export function applyAuth(
  auth: RequestDraft['auth'],
  resolve: (text: string) => string,
  headers: NameValue[],
  query: NameValue[],
): NameValue[] {
  const withHeader = (name: string, value: string) => [
    ...headers.filter((header) => header.name.toLowerCase() !== name.toLowerCase()),
    { name, value },
  ]
  if (auth.type === 'bearer' && auth.token) {
    return withHeader('Authorization', `Bearer ${resolve(auth.token)}`)
  }
  if (auth.type === 'basic' && (auth.username || auth.password)) {
    const pair = `${resolve(auth.username)}:${resolve(auth.password)}`
    return withHeader('Authorization', `Basic ${toBase64(pair)}`)
  }
  if (auth.type === 'apikey' && auth.keyName.trim()) {
    const name = resolve(auth.keyName.trim())
    if (auth.keyIn === 'header') return withHeader(name, resolve(auth.keyValue))
    query.push({ name, value: resolve(auth.keyValue) })
  }
  return headers
}
