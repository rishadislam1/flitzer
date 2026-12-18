/** Postman Collection v2.0 and v2.1 import, and v2.1 export. */
import type { CollectionTree, Example, KeyValueRow, RequestDefinition } from '@flitzer/contracts'
import {
  array,
  compact,
  cut,
  emptyDefinition,
  example,
  ImportError,
  isMethod,
  isObject,
  object,
  row,
  string,
  title,
  variable,
  warningList,
  type Imported,
  type Warnings,
} from './common'

type Json = Record<string, unknown>

const SCHEMA_URL = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
const MAX_DEPTH = 30
const UNSUPPORTED_API =
  /\b(pm\.sendRequest|pm\.cookies|pm\.vault|pm\.visualizer|pm\.execution|require\s*\(|setTimeout|setNextRequest|postman\.|tv4\b|CryptoJS|tests\[|responseBody|responseCode)/g

const describe = (value: unknown): string | undefined =>
  cut(isObject(value) ? string(value.content) : string(value), 100_000) || undefined

const toRows = (list: unknown): KeyValueRow[] =>
  array(list)
    .map(object)
    .filter((item) => string(item.key))
    .map((item) =>
      row(string(item.key), string(item.value), {
        enabled: item.disabled !== true,
        description: describe(item.description),
      }),
    )

/** Postman writes `:id` for a path segment; Flitzer writes `{{id}}`. */
const pathVariables = (url: string) => url.replace(/(?<=[^/:]\/):([A-Za-z_][\w-]*)/g, '{{$1}}')

function readUrl(value: unknown): { url: string; params: KeyValueRow[] } {
  if (typeof value === 'string') return { url: cut(pathVariables(value), 16_000), params: [] }
  const url = object(value)
  let raw = string(url.raw)
  if (!raw) {
    const host = array(url.host)
      .map((part) => string(part))
      .join('.')
    const path = array(url.path)
      .map((part) => string(part))
      .join('/')
    const protocol = url.protocol ? `${string(url.protocol)}://` : ''
    const port = url.port ? `:${string(url.port)}` : ''
    raw = `${protocol}${host}${port}${path ? `/${path}` : ''}`
  }
  // With a query list, the parameters live there and not in the address.
  const params = toRows(url.query)
  if (params.length) raw = raw.split('?')[0]!
  return { url: cut(pathVariables(raw), 16_000), params }
}

/** Postman 2.1 lists auth settings; 2.0 used a plain object. */
function authValues(auth: Json, type: string): Record<string, string> {
  const settings = auth[type]
  const entries: [string, unknown][] = isObject(settings)
    ? Object.entries(settings)
    : array(settings).map((item) => [string(object(item).key), object(item).value])
  return Object.fromEntries(entries.map(([key, value]) => [key, string(value)]))
}

function readAuth(
  value: unknown,
  definition: RequestDefinition,
  where: string,
  warnings: Warnings,
): void {
  const auth = object(value)
  const type = string(auth.type)
  if (!type || type === 'noauth') return
  const values = authValues(auth, type)
  const target = definition.auth
  if (type === 'bearer') definition.auth = { ...target, type: 'bearer', token: values.token ?? '' }
  else if (type === 'basic') {
    definition.auth = {
      ...target,
      type: 'basic',
      username: values.username ?? '',
      password: values.password ?? '',
    }
  } else if (type === 'apikey') {
    definition.auth = {
      ...target,
      type: 'apikey',
      keyName: values.key ?? '',
      keyValue: values.value ?? '',
      keyIn: values.in === 'query' ? 'query' : 'header',
    }
  } else {
    warnings.add(`${where}: ${type} authorization is not supported yet (kept for export)`)
    definition.meta = { ...definition.meta, postmanAuth: auth }
  }
}

function readBody(
  value: unknown,
  definition: RequestDefinition,
  where: string,
  warnings: Warnings,
): void {
  const body = object(value)
  const mode = string(body.mode)
  if (!mode || body.disabled === true) return
  const target = definition.body
  if (mode === 'raw') {
    const language = string(object(object(body.options).raw).language)
    const text = string(body.raw)
    const type =
      language === 'json' || (!language && /^\s*[[{]/.test(text))
        ? 'json'
        : language === 'xml' || (!language && /^\s*</.test(text))
          ? 'xml'
          : 'text'
    definition.body = { ...target, type, text }
  } else if (mode === 'urlencoded') {
    definition.body = { ...target, type: 'urlencoded', fields: toRows(body.urlencoded) }
  } else if (mode === 'formdata') {
    const parts = array(body.formdata)
      .map(object)
      .filter((item) => string(item.key))
      .map((item) => {
        const file = item.type === 'file'
        const key = string(item.key)
        if (file) warnings.add(`${where}: choose the file for the form field "${key}" again`)
        return row(key, file ? '' : string(item.value), {
          kind: file ? 'file' : 'text',
          enabled: item.disabled !== true,
          description: describe(item.description),
        })
      })
    definition.body = { ...target, type: 'formdata', parts }
  } else if (mode === 'file') {
    definition.body = { ...target, type: 'binary' }
    warnings.add(`${where}: choose the body file again`)
  } else if (mode === 'graphql') {
    const graphql = object(body.graphql)
    const variables = string(graphql.variables)
    definition.body = {
      ...target,
      type: 'graphql',
      text: string(graphql.query),
      ...(variables ? { variables } : {}),
      ...(graphql.operationName ? { operationName: string(graphql.operationName) } : {}),
    }
  } else warnings.add(`${where}: ${mode} bodies are not supported`)
}

function readScripts(events: unknown, where: string, warnings: Warnings) {
  const scripts = { preRequest: '', postResponse: '' }
  for (const event of array(events).map(object)) {
    const exec = object(event.script).exec
    const code = Array.isArray(exec) ? exec.map((line) => string(line)).join('\n') : string(exec)
    if (!code.trim()) continue
    if (event.listen === 'prerequest') scripts.preRequest = cut(code, 1_000_000)
    else if (event.listen === 'test') scripts.postResponse = cut(code, 1_000_000)
    else continue
    // Named per item, so nothing fails silently later.
    const unsupported = [...new Set(code.match(UNSUPPORTED_API))]
    if (unsupported.length) {
      warnings.add(`${where}: the script uses ${unsupported.join(', ')}, which is not supported`)
    }
  }
  return scripts
}

function readExample(value: unknown, index: number): Example {
  const response = object(value)
  const original = object(response.originalRequest)
  const code = Number(response.code)
  const query = toRows(object(original.url).query)
    .filter((item) => item.enabled)
    .map((item) => `${item.key}=${item.value}`)
    .join('&')
  return example({
    name: title(response.name, `Example ${index + 1}`),
    status: Number.isInteger(code) && code >= 100 && code <= 599 ? code : 200,
    headers: toRows(response.header),
    body: cut(string(response.body), 2_000_000),
    requestQuery: cut(query, 16_000) || undefined,
    requestBody: string(object(original.body).raw) || undefined,
  })
}

export function importPostman(document: Json): Imported {
  const warnings = warningList()
  const info = object(document.info)
  if (!/collection\/v2\.[01]/.test(string(info.schema))) {
    throw new ImportError('Only Postman Collection v2.0 and v2.1 files are supported.')
  }
  if (!Array.isArray(document.item)) {
    throw new ImportError('The Postman collection has no item list.')
  }

  const convert = (item: Json, inherited: unknown, depth: number): CollectionTree[] => {
    const name = title(item.name, 'Untitled')
    if (Array.isArray(item.item)) {
      if (depth > MAX_DEPTH) throw new ImportError('The folders are nested too deeply.')
      if (array(item.event).length) {
        warnings.add(`Folder "${name}": folder scripts are not run (kept for export)`)
      }
      const kept = compact({ auth: item.auth, event: item.event })
      return [
        {
          kind: 'folder',
          name,
          description: describe(item.description),
          meta: Object.keys(kept).length ? { postman: kept } : undefined,
          children: item.item.flatMap((child) =>
            convert(object(child), item.auth ?? inherited, depth + 1),
          ),
        },
      ]
    }
    const request = typeof item.request === 'string' ? { url: item.request } : object(item.request)
    const method = string(request.method, 'GET').toUpperCase()
    if (!isMethod(method)) {
      warnings.add(`"${name}": the ${method} method is not supported, so it was skipped`)
      return []
    }
    const definition = emptyDefinition(method)
    const { url, params } = readUrl(request.url)
    definition.url = url
    definition.params = params
    definition.headers = toRows(request.header)
    definition.description = describe(request.description ?? item.description)
    readAuth(request.auth ?? inherited, definition, name, warnings)
    readBody(request.body, definition, name, warnings)
    definition.scripts = readScripts(item.event, name, warnings)
    const examples = array(item.response).slice(0, 100).map(readExample)
    if (examples.length) definition.examples = examples
    for (const field of ['certificate', 'proxy'] as const) {
      if (request[field]) warnings.add(`"${name}": the ${field} setting is not supported`)
    }
    // Settings Flitzer has no screen for, kept for export.
    const extra = compact({
      protocolProfileBehavior: item.protocolProfileBehavior,
      pathVariables: object(request.url).variable,
    })
    if (Object.keys(extra).length) definition.meta = { ...definition.meta, postman: extra }
    return [{ kind: 'request', name, definition }]
  }

  if (array(document.event).length) warnings.add('Collection scripts are not run (kept for export)')
  const children = document.item.flatMap((child) => convert(object(child), document.auth, 0))

  const variables = array(document.variable)
    .map(object)
    .filter((item) => string(item.key ?? item.id))
    .map((item) =>
      variable(string(item.key ?? item.id), string(item.value), item.type === 'secret'),
    )
  // Path variables written as :id need a value to start from.
  const known = new Set(variables.map((item) => item.key))
  const addPathVariables = (node: CollectionTree) => {
    const extra = object(object(node.definition?.meta).postman)
    for (const item of array(extra.pathVariables).map(object)) {
      const key = string(item.key)
      if (key && !known.has(key)) {
        known.add(key)
        variables.push(variable(key, string(item.value)))
      }
    }
    node.children?.forEach(addPathVariables)
  }
  children.forEach(addPathVariables)

  const kept = compact({ auth: document.auth, event: document.event })
  return {
    warnings: warnings.list(),
    tree: {
      kind: 'collection',
      name: title(info.name, 'Imported collection'),
      description: describe(info.description),
      variables,
      meta: Object.keys(kept).length ? { postman: kept } : undefined,
      children,
    },
  }
}

// Export

const writeRows = (list: KeyValueRow[]) =>
  list
    .filter((item) => item.key)
    .map((item) => ({
      key: item.key,
      value: item.value,
      ...compact({ description: item.description, disabled: item.enabled ? undefined : true }),
    }))

const pairs = (values: Record<string, string>) =>
  Object.entries(values).map(([key, value]) => ({ key, value, type: 'string' }))

function writeAuth(definition: RequestDefinition): unknown {
  const { auth, meta } = definition
  if (auth.type === 'bearer') return { type: 'bearer', bearer: pairs({ token: auth.token }) }
  if (auth.type === 'basic') {
    return { type: 'basic', basic: pairs({ username: auth.username, password: auth.password }) }
  }
  if (auth.type === 'apikey') {
    return {
      type: 'apikey',
      apikey: pairs({ key: auth.keyName, value: auth.keyValue, in: auth.keyIn }),
    }
  }
  return meta?.postmanAuth
}

function writeBody(definition: RequestDefinition): unknown {
  const { body } = definition
  switch (body.type) {
    case 'none':
      return undefined
    case 'json':
    case 'xml':
    case 'text':
      return { mode: 'raw', raw: body.text, options: { raw: { language: body.type } } }
    case 'graphql':
      return {
        mode: 'graphql',
        graphql: {
          query: body.text,
          ...compact({ variables: body.variables, operationName: body.operationName }),
        },
      }
    case 'urlencoded':
      return { mode: 'urlencoded', urlencoded: writeRows(body.fields) }
    case 'formdata':
      return {
        mode: 'formdata',
        formdata: body.parts
          .filter((item) => item.key)
          .map((item) => ({
            key: item.key,
            type: item.kind === 'file' ? 'file' : 'text',
            ...compact({
              value: item.kind === 'file' ? undefined : item.value,
              description: item.description,
              disabled: item.enabled ? undefined : true,
            }),
          })),
      }
    case 'binary':
      return { mode: 'file', file: {} }
  }
}

function writeUrl(definition: RequestDefinition) {
  const [address = '', typed = ''] = definition.url.split(/\?(.*)/s)
  const enabled = definition.params
    .filter((item) => item.enabled && item.key)
    .map((item) => `${item.key}=${item.value}`)
  const query = [typed, ...enabled].filter(Boolean).join('&')
  const match = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/]*)(.*)$/i.exec(address)!
  return compact({
    raw: query ? `${address}?${query}` : address,
    protocol: match[1],
    host: match[2] ? match[2].split('.') : undefined,
    path: match[3] ? match[3].slice(1).split('/') : undefined,
    query: [
      ...typed
        .split('&')
        .filter(Boolean)
        .map((part) => {
          const [key = '', value = ''] = part.split(/=(.*)/s)
          return { key, value }
        }),
      ...writeRows(definition.params),
    ],
    variable: object(object(definition.meta).postman).pathVariables,
  })
}

function writeItem(node: CollectionTree): Json {
  const kept = object(object(node.meta).postman)
  if (node.kind !== 'request') {
    return {
      name: node.name,
      ...compact({ description: node.description, auth: kept.auth, event: kept.event }),
      item: (node.children ?? []).map(writeItem),
    }
  }
  const definition = node.definition!
  const url = writeUrl(definition)
  const event = (
    [
      ['prerequest', definition.scripts.preRequest],
      ['test', definition.scripts.postResponse],
    ] as const
  )
    .filter(([, code]) => code.trim())
    .map(([listen, code]) => ({
      listen,
      script: { type: 'text/javascript', exec: code.split('\n') },
    }))
  const response = (definition.examples ?? []).map((item) => ({
    name: item.name,
    originalRequest: {
      method: definition.method,
      header: [],
      url: item.requestQuery
        ? {
            raw: `${String(url.raw ?? '').split('?')[0]}?${item.requestQuery}`,
            query: [...new URLSearchParams(item.requestQuery)].map(([key, value]) => ({
              key,
              value,
            })),
          }
        : url,
      ...compact({
        body: item.requestBody ? { mode: 'raw', raw: item.requestBody } : undefined,
      }),
    },
    code: item.status,
    header: writeRows(item.headers),
    body: item.body,
  }))
  const extra = object(object(definition.meta).postman)
  return {
    name: node.name,
    ...compact({ event, protocolProfileBehavior: extra.protocolProfileBehavior }),
    request: {
      method: definition.method,
      header: writeRows(definition.headers),
      url,
      ...compact({
        auth: writeAuth(definition),
        body: writeBody(definition),
        description: definition.description,
      }),
    },
    response,
  }
}

export function exportPostman(tree: CollectionTree): { document: Json; warnings: string[] } {
  const kept = object(object(tree.meta).postman)
  const variables = (tree.variables ?? []).map((item) => ({
    key: item.key,
    value: item.value,
    ...compact({
      type: item.secret ? 'secret' : undefined,
      disabled: item.enabled ? undefined : true,
    }),
  }))
  return {
    warnings: [],
    document: {
      info: {
        name: tree.name,
        schema: SCHEMA_URL,
        ...compact({ description: tree.description }),
      },
      item: (tree.children ?? []).map(writeItem),
      ...compact({ auth: kept.auth, event: kept.event, variable: variables }),
    },
  }
}
