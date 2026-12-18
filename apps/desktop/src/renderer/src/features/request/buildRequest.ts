/** Turns what the user typed into the engine's request contract. */
import type { HttpRequest, NameValue } from '@flitzer/contracts'
import type { KeyValueRow, RequestDraft } from '@/store/workspace'

const active = (rows: KeyValueRow[]) => rows.filter((row) => row.enabled && row.key.trim() !== '')

const pairs = (rows: KeyValueRow[]): NameValue[] =>
  active(rows).map((row) => ({ name: row.key.trim(), value: row.value }))

/** btoa handles Latin-1 only, so encode as UTF-8 first. */
function toBase64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)))
}

const TEXT_TYPES = { json: 'application/json', xml: 'application/xml', text: 'text/plain' } as const

function buildBody(body: RequestDraft['body']): HttpRequest['body'] {
  switch (body.type) {
    case 'none':
      return { type: 'none' }
    case 'json':
    case 'xml':
    case 'text':
      return { type: 'text', content: body.text, contentType: TEXT_TYPES[body.type] }
    case 'urlencoded':
      return { type: 'urlencoded', fields: pairs(body.fields) }
    case 'formdata':
      return {
        type: 'multipart',
        parts: active(body.parts).map((row) => {
          const name = row.key.trim()
          if (row.kind !== 'file') return { kind: 'text', name, value: row.value }
          if (!row.file) throw new Error(`Choose a file for the form field "${name}".`)
          return { kind: 'file', name, fileId: row.file.id }
        }),
      }
    case 'binary':
      if (!body.file) throw new Error('Choose a file to send as the body.')
      return { type: 'file', fileId: body.file.id, contentType: body.file.contentType }
  }
}

/** Throws with a message for the user when the draft cannot be sent. */
export function buildRequest(draft: RequestDraft, executionId: string): HttpRequest {
  const url = draft.url.trim()
  if (!url) throw new Error('Enter a URL to send the request to.')

  let headers = pairs(draft.headers)
  const query = pairs(draft.params)

  // The Authorization tab wins over a header of the same name typed by hand.
  const setHeader = (name: string, value: string) => {
    headers = headers.filter((header) => header.name.toLowerCase() !== name.toLowerCase())
    headers.push({ name, value })
  }
  const { auth } = draft
  if (auth.type === 'bearer' && auth.token) setHeader('Authorization', `Bearer ${auth.token}`)
  if (auth.type === 'basic' && (auth.username || auth.password)) {
    setHeader('Authorization', `Basic ${toBase64(`${auth.username}:${auth.password}`)}`)
  }
  if (auth.type === 'apikey' && auth.keyName.trim()) {
    if (auth.keyIn === 'query') query.push({ name: auth.keyName.trim(), value: auth.keyValue })
    else setHeader(auth.keyName.trim(), auth.keyValue)
  }

  return {
    executionId,
    method: draft.method,
    url,
    query,
    headers,
    body: buildBody(draft.body),
    settings: { ...draft.settings, maxRedirects: 10, useCookies: true, proxyUrl: null },
  }
}
