/** Pieces every converter needs. */
import {
  HTTP_REQUEST_METHODS,
  type CollectionTree,
  type Example,
  type KeyValueRow,
  type RequestDefinition,
  type Variable,
} from '@flitzer/contracts'

/** A message for the user: the file cannot be used. */
export class ImportError extends Error {}

export interface Imported {
  tree: CollectionTree
  /** What could not be carried over, or only partly. */
  warnings: string[]
}

/** Collects warnings once each, and only so many. */
export function warningList() {
  const seen = new Set<string>()
  return {
    add: (text: string) => void seen.add(text),
    list: () => {
      const all = [...seen]
      return all.length > 200 ? [...all.slice(0, 200), `…and ${all.length - 200} more`] : all
    },
  }
}

export type Warnings = ReturnType<typeof warningList>

export const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const object = (value: unknown): Record<string, unknown> => (isObject(value) ? value : {})
export const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const string = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback

export const cut = (text: string, length: number) => text.slice(0, length)

export const title = (value: unknown, fallback: string) =>
  cut(string(value).trim() || fallback, 200)

let counter = 0
export const rowId = () => `i${Date.now().toString(36)}-${(counter++).toString(36)}`

export function row(key: string, value: string, patch: Partial<KeyValueRow> = {}): KeyValueRow {
  return { id: rowId(), enabled: true, key: cut(key, 1000), value: cut(value, 64_000), ...patch }
}

export const variable = (key: string, value: string, secret = false): Variable => ({
  id: rowId(),
  enabled: true,
  key: cut(key, 200),
  value: cut(value, 64_000),
  secret,
})

export const isMethod = (value: string): value is RequestDefinition['method'] =>
  (HTTP_REQUEST_METHODS as readonly string[]).includes(value)

export function emptyDefinition(method: RequestDefinition['method'] = 'GET'): RequestDefinition {
  return {
    method,
    url: '',
    params: [],
    headers: [],
    auth: {
      type: 'none',
      token: '',
      username: '',
      password: '',
      keyName: '',
      keyValue: '',
      keyIn: 'header',
    },
    body: { type: 'none', text: '', fields: [], parts: [] },
    scripts: { preRequest: '', postResponse: '' },
    settings: { timeoutMs: 30_000, followRedirects: true, verifyTls: true },
  }
}

export function example(patch: Partial<Example> & Pick<Example, 'name'>): Example {
  return { id: rowId(), status: 200, headers: [], body: '', delayMs: 0, ...patch }
}

/** Leaves out keys whose value is empty, so exported files stay readable. */
export function compact<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, item]) =>
        item !== undefined &&
        item !== '' &&
        !(Array.isArray(item) && item.length === 0) &&
        !(isObject(item) && Object.keys(item).length === 0),
    ),
  ) as Partial<T>
}

/** Splits a URL into what precedes the path, the path, and the query. */
export function splitUrl(url: string) {
  const [before = '', query = ''] = url.split('#')[0]!.split(/\?(.*)/s)
  const match = /^([a-z][a-z0-9+.-]*:\/\/[^/]*|\{\{[^{}]+\}\}|[^/{]*[.:][^/]*)?(.*)$/i.exec(before)!
  const path = match[2] ?? ''
  return { base: match[1] ?? '', path: path.startsWith('/') ? path : `/${path}`, query }
}
