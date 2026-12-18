import type { NameValue } from '@apiforge/contracts'
import { EngineError } from './errors'

const invalid = (message: string) => new EngineError('INVALID_REQUEST', message)

/** Accepts "localhost:3000/x" as well as full URLs, and appends the query rows. */
export function buildUrl(input: string, query: NameValue[]): URL {
  const trimmed = input.trim()
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`)
  } catch {
    throw invalid('The URL is not valid')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw invalid(`Only http and https URLs can be sent, not ${url.protocol}`)
  }
  url.hash = ''

  // Appending text leaves whatever the user already typed exactly as it was.
  const added = query
    .filter((row) => row.name !== '')
    .map((row) => `${encodeURIComponent(row.name)}=${encodeURIComponent(row.value)}`)
  if (added.length > 0) {
    url.search = [url.search.slice(1), ...added].filter(Boolean).join('&')
  }
  return url
}
