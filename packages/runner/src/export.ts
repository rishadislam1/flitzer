/** A request, and its response, as something to paste or attach elsewhere. */

export interface ExportedRequest {
  method: string
  url: string
  headers: [string, string][]
  /** Text bodies only; other kinds are described. */
  body: string | null
}

export interface ExportedResponse {
  status: number
  statusText: string
  httpVersion: string
  headers: [string, string][]
  body: string
  sizeBytes: number
  timeMs: number
}

const SECRET_NAME =
  /authorization|cookie|token|secret|passw|pwd|api[-_]?key|^key$|^sig|signature|credential|session/i
const HIDDEN = 'REDACTED'

/** Blanks credentials in the address, the headers and a JSON body. */
export function redactRequest(request: ExportedRequest): ExportedRequest {
  const url = request.url
    .replace(/^([a-z]+:\/\/)[^/?#@]+@/i, '$1')
    .replace(/([?&])([^=&#]+)=([^&#]*)/g, (match, mark: string, key: string) =>
      SECRET_NAME.test(key) ? `${mark}${key}=${HIDDEN}` : match,
    )
  return {
    ...request,
    url,
    headers: redactHeaders(request.headers),
    body: request.body === null ? null : redactJson(request.body),
  }
}

export const redactHeaders = (headers: [string, string][]): [string, string][] =>
  headers.map(([name, value]) => [name, SECRET_NAME.test(name) ? HIDDEN : value])

export function redactJson(text: string): string {
  try {
    let changed = false
    const out = JSON.stringify(
      JSON.parse(text),
      (key, value: unknown) => {
        if (!SECRET_NAME.test(key) || typeof value !== 'string') return value
        changed = true
        return HIDDEN
      },
      2,
    )
    return changed ? out : text
  } catch {
    return text
  }
}

/** Single quotes keep a POSIX shell from reading anything inside. */
const shell = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

export function toCurl(request: ExportedRequest): string {
  const parts = [
    `curl --request ${request.method}`,
    `--url ${shell(request.url)}`,
    ...request.headers.map(([name, value]) => `--header ${shell(`${name}: ${value}`)}`),
    ...(request.body === null ? [] : [`--data-raw ${shell(request.body)}`]),
  ]
  return parts.join(' \\\n  ')
}

export function toFetch(request: ExportedRequest): string {
  const options = {
    method: request.method,
    headers: Object.fromEntries(request.headers),
    ...(request.body === null ? {} : { body: request.body }),
  }
  return `await fetch(${JSON.stringify(request.url)}, ${JSON.stringify(options, null, 2)})`
}

/** HTTP Archive 1.2, which browsers and many tools can open. */
export function toHar(
  request: ExportedRequest,
  response: ExportedResponse | null,
  startedAt: string,
): string {
  const list = (headers: [string, string][]) => headers.map(([name, value]) => ({ name, value }))
  const query = (url: string) => {
    try {
      return [...new URL(url).searchParams].map(([name, value]) => ({ name, value }))
    } catch {
      return []
    }
  }
  const entry = {
    startedDateTime: startedAt,
    time: response?.timeMs ?? 0,
    request: {
      method: request.method,
      url: request.url,
      httpVersion: response?.httpVersion ?? 'HTTP/1.1',
      cookies: [],
      headers: list(request.headers),
      queryString: query(request.url),
      headersSize: -1,
      bodySize: -1,
      ...(request.body === null
        ? {}
        : {
            postData: {
              mimeType:
                request.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '',
              text: request.body,
            },
          }),
    },
    response: {
      status: response?.status ?? 0,
      statusText: response?.statusText ?? '',
      httpVersion: response?.httpVersion ?? 'HTTP/1.1',
      cookies: [],
      headers: list(response?.headers ?? []),
      content: {
        size: response?.sizeBytes ?? 0,
        mimeType:
          response?.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '',
        text: response?.body ?? '',
      },
      redirectURL: '',
      headersSize: -1,
      bodySize: response?.sizeBytes ?? -1,
    },
    cache: {},
    timings: { send: 0, wait: response?.timeMs ?? 0, receive: 0 },
  }
  return `${JSON.stringify(
    { log: { version: '1.2', creator: { name: 'Flitzer', version: '0.1.0' }, entries: [entry] } },
    null,
    2,
  )}\n`
}
