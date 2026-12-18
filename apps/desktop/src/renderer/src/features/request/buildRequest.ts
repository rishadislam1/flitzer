/** Turns what the user typed into the engine's request contract. */
import type { HttpRequest, NameValue, Variable } from '@flitzer/contracts'
import { createResolver } from '@/features/variables/resolve'
import type { KeyValueRow, RequestDraft } from '@/store/workspace'
import { applyAuth } from './auth'

export const active = (rows: KeyValueRow[]) =>
  rows.filter((row) => row.enabled && row.key.trim() !== '')

type Resolve = (text: string) => string

export const pairs = (rows: KeyValueRow[], resolve: Resolve): NameValue[] =>
  active(rows).map((row) => ({ name: resolve(row.key.trim()), value: resolve(row.value) }))

const TEXT_TYPES = { json: 'application/json', xml: 'application/xml', text: 'text/plain' } as const

/** What a GraphQL server expects. Throws when the variables are not a JSON object. */
function graphqlPayload(body: RequestDraft['body'], resolve: Resolve) {
  if (!body.text.trim()) throw new Error('Write a GraphQL query or mutation first.')
  let variables: unknown
  const text = resolve(body.variables ?? '').trim()
  if (text) {
    try {
      variables = JSON.parse(text)
    } catch {
      throw new Error('The GraphQL variables are not valid JSON.')
    }
    if (!variables || typeof variables !== 'object' || Array.isArray(variables)) {
      throw new Error('The GraphQL variables must be a JSON object.')
    }
  }
  const operationName = body.operationName?.trim()
  return {
    query: resolve(body.text),
    ...(variables ? { variables } : {}),
    ...(operationName ? { operationName } : {}),
  }
}

function buildBody(body: RequestDraft['body'], resolve: Resolve): HttpRequest['body'] {
  switch (body.type) {
    case 'none':
      return { type: 'none' }
    case 'json':
    case 'xml':
    case 'text':
      return { type: 'text', content: resolve(body.text), contentType: TEXT_TYPES[body.type] }
    case 'graphql':
      return {
        type: 'text',
        content: JSON.stringify(graphqlPayload(body, resolve)),
        contentType: 'application/json',
      }
    case 'urlencoded':
      return { type: 'urlencoded', fields: pairs(body.fields, resolve) }
    case 'formdata':
      return {
        type: 'multipart',
        parts: active(body.parts).map((row) => {
          const name = resolve(row.key.trim())
          if (row.kind !== 'file') return { kind: 'text', name, value: resolve(row.value) }
          if (!row.file) throw new Error(`Choose a file for the form field "${name}".`)
          return { kind: 'file', name, fileId: row.file.id }
        }),
      }
    case 'binary':
      if (!body.file) throw new Error('Choose a file to send as the body.')
      return { type: 'file', fileId: body.file.id, contentType: body.file.contentType }
  }
}

/**
 * Variable scopes are given from weakest to strongest.
 * Throws with a message for the user when the draft cannot be sent.
 */
export function buildRequest(
  draft: RequestDraft,
  executionId: string,
  ...scopes: Variable[][]
): HttpRequest {
  const resolver = createResolver(...scopes)
  const { resolve } = resolver
  const url = resolve(draft.url.trim())
  if (!url) throw new Error('Enter a URL to send the request to.')

  let headers = pairs(draft.headers, resolve)
  const query = pairs(draft.params, resolve)

  headers = applyAuth(draft.auth, resolve, headers, query)
  // Over GET, GraphQL travels in the query string.
  const overGet = draft.method === 'GET' && draft.body.type === 'graphql'
  if (overGet) {
    const { query: document, variables, operationName } = graphqlPayload(draft.body, resolve)
    query.push({ name: 'query', value: document })
    if (variables) query.push({ name: 'variables', value: JSON.stringify(variables) })
    if (operationName) query.push({ name: 'operationName', value: operationName })
  }
  const body: HttpRequest['body'] = overGet ? { type: 'none' } : buildBody(draft.body, resolve)
  resolver.assertComplete()

  return {
    executionId,
    method: draft.method,
    url,
    query,
    headers,
    body,
    settings: { ...draft.settings, maxRedirects: 10, useCookies: true, proxyUrl: null },
  }
}
