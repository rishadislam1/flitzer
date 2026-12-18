/**
 * What of an item leaves this computer. Secret values are blanked before upload, and a blank one
 * coming back does not overwrite what is stored here. References like {{token}} are not secrets.
 */
import {
  requestDefinitionSchema,
  variableSchema,
  type KeyValueRow,
  type RequestDefinition,
  type Variable,
} from '@flitzer/contracts'
import type { SharedCopy, SyncKind, SyncRecord } from '@flitzer/storage'

type Content = Record<string, unknown>

const SENSITIVE = /authorization|cookie|secret|passw|token|api[-_]?key|credential|session/i

/** Nothing but references, perhaps after a scheme such as "Bearer". */
const isReference = (value: string) =>
  /\{\{[^{}]+\}\}/.test(value) &&
  /^\s*(bearer|basic|token|apikey)?\s*$/i.test(value.replace(/\{\{[^{}]+\}\}/g, ''))

const hide = (value: string) => (isReference(value) ? value : '')

function hideUrl(url: string): string {
  return url
    .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?#@]*:[^/?#@]*@/i, '$1')
    .replace(/([?&]([^=&#]*)=)([^&#]*)/g, (match, start: string, name: string, value: string) =>
      SENSITIVE.test(name) && !isReference(value) ? start : match,
    )
}

const hideRows = (rows: KeyValueRow[]): KeyValueRow[] =>
  rows.map(({ file: _file, ...row }) =>
    SENSITIVE.test(row.key) ? { ...row, value: hide(row.value) } : row,
  )

function hideDefinition(definition: RequestDefinition): RequestDefinition {
  const { auth, body, meta: _meta, description, examples, ...rest } = definition
  const { file: _file, ...sharedBody } = body
  return {
    ...rest,
    url: hideUrl(definition.url),
    params: hideRows(definition.params),
    headers: hideRows(definition.headers),
    auth: {
      ...auth,
      token: hide(auth.token),
      password: hide(auth.password),
      keyValue: hide(auth.keyValue),
    },
    body: { ...sharedBody, fields: hideRows(body.fields), parts: hideRows(body.parts) },
    // Certificate checking is each person's own choice: nobody can switch it off for others.
    settings: { ...definition.settings, verifyTls: true },
    ...(description ? { description } : {}),
    ...(examples?.length
      ? { examples: examples.map((e) => ({ ...e, headers: hideRows(e.headers) })) }
      : {}),
  }
}

const hideVariables = (variables: Variable[]): Variable[] =>
  variables.map((v) => (v.secret || SENSITIVE.test(v.key) ? { ...v, value: hide(v.value) } : v))

/** Key order must not make two equal things differ. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  )
}

/** The content as shared. Throws if it is not what its kind should hold. */
export function sharedContent(kind: SyncKind, content: Content): string {
  if (kind === 'request') {
    const definition = requestDefinitionSchema.parse(content.definition)
    return canonical({ definition: hideDefinition(definition) })
  }
  const description = typeof content.description === 'string' ? content.description : ''
  const variables = variableSchema.array().parse(content.variables ?? [])
  return canonical({
    ...(kind === 'environment' || kind === 'collection'
      ? { variables: hideVariables(variables) }
      : {}),
    ...(kind !== 'environment' && description ? { description } : {}),
  })
}

export const toShared = (record: SyncRecord): SharedCopy => ({
  id: record.id,
  kind: record.kind,
  parentId: record.parentId,
  name: record.name,
  position: record.position,
  content: sharedContent(record.kind, record.content as Content),
})

export const sameShared = (a: SharedCopy, b: SharedCopy) =>
  a.parentId === b.parentId &&
  a.name === b.name &&
  a.position === b.position &&
  a.content === b.content

/** A local value stays if what would be shared of it is exactly what arrived. */
function keepRows(incoming: KeyValueRow[], local: KeyValueRow[] = []): KeyValueRow[] {
  return incoming.map((row) => {
    const mine = local.find((other) => other.id === row.id && other.key === row.key)
    if (!mine) return row
    const value = hideRows([mine])[0]!.value === row.value ? mine.value : row.value
    return { ...row, value, ...(mine.file ? { file: mine.file } : {}) }
  })
}

function keepDefinition(incoming: RequestDefinition, local?: RequestDefinition): RequestDefinition {
  // Someone else's request never arrives with certificate checking off.
  if (!local) return { ...incoming, settings: { ...incoming.settings, verifyTls: true } }
  const keep = (mine: string, theirs: string) => (hide(mine) === theirs ? mine : theirs)
  return {
    ...incoming,
    url: hideUrl(local.url) === incoming.url ? local.url : incoming.url,
    params: keepRows(incoming.params, local.params),
    headers: keepRows(incoming.headers, local.headers),
    auth: {
      ...incoming.auth,
      token: keep(local.auth.token, incoming.auth.token),
      password: keep(local.auth.password, incoming.auth.password),
      keyValue: keep(local.auth.keyValue, incoming.auth.keyValue),
    },
    body: {
      ...incoming.body,
      fields: keepRows(incoming.body.fields, local.body.fields),
      parts: keepRows(incoming.body.parts, local.body.parts),
      ...(local.body.file ? { file: local.body.file } : {}),
    },
    settings: { ...incoming.settings, verifyTls: local.settings.verifyTls },
    ...(local.meta ? { meta: local.meta } : {}),
  }
}

function keepVariables(incoming: Variable[], local: Variable[] = []): Variable[] {
  return incoming.map((variable) => {
    const mine = local.find((other) => other.id === variable.id && other.key === variable.key)
    return mine && hideVariables([mine])[0]!.value === variable.value
      ? { ...variable, value: mine.value }
      : variable
  })
}

/** The local content after accepting a shared copy. */
export function mergeContent(kind: SyncKind, incoming: string, local?: Content): Content {
  const shared = JSON.parse(sharedContent(kind, JSON.parse(incoming) as Content)) as Content
  if (kind === 'request') {
    return {
      definition: keepDefinition(
        shared.definition as RequestDefinition,
        local?.definition as RequestDefinition | undefined,
      ),
    }
  }
  const { variables: _variables, description: _description, ...rest } = local ?? {}
  return {
    ...rest,
    ...shared,
    ...(shared.variables
      ? {
          variables: keepVariables(
            shared.variables as Variable[],
            local?.variables as Variable[] | undefined,
          ),
        }
      : {}),
  }
}

/** True when accepting `incoming` would bring in code this computer has not had before. */
export function addsScripts(incoming: Content, local?: Content): boolean {
  const scripts = (content?: Content) =>
    (content?.definition as RequestDefinition | undefined)?.scripts
  const next = scripts(incoming)
  if (!next || (!next.preRequest.trim() && !next.postResponse.trim())) return false
  return canonical(next) !== canonical(scripts(local))
}
