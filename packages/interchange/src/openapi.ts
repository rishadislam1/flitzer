/** OpenAPI 3.x and Swagger 2.0 import, and OpenAPI 3 export. */
import type { CollectionTree, Example, RequestDefinition } from '@flitzer/contracts'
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
  splitUrl,
  string,
  title,
  variable,
  warningList,
  type Imported,
  type Warnings,
} from './common'

type Json = Record<string, unknown>

const MAX_OPERATIONS = 2_000
const METHOD_KEYS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']

/** Follows local references. References to other files or addresses are never fetched. */
function resolver(document: Json, warnings: Warnings) {
  return function resolve(value: unknown): Json {
    let current = object(value)
    const seen = new Set<string>()
    while (typeof current.$ref === 'string') {
      const ref = current.$ref
      if (!ref.startsWith('#/')) {
        warnings.add(`External reference not followed: ${cut(ref, 200)}`)
        return {}
      }
      if (seen.has(ref)) return {}
      seen.add(ref)
      let target: unknown = document
      for (const part of ref.slice(2).split('/')) {
        const key = part.replace(/~1/g, '/').replace(/~0/g, '~')
        target = isObject(target) && Object.hasOwn(target, key) ? target[key] : undefined
      }
      if (!isObject(target)) {
        warnings.add(`Broken reference: ${cut(ref, 200)}`)
        return {}
      }
      current = target
    }
    return current
  }
}

type Resolve = ReturnType<typeof resolver>

/** A plausible value for a schema, preferring whatever the file gives as an example. */
function sample(schema: unknown, resolve: Resolve, depth = 0, budget = { left: 2_000 }): unknown {
  const node = resolve(schema)
  if (node.example !== undefined) return node.example
  if (Array.isArray(node.examples) && node.examples.length) return node.examples[0]
  if (node.default !== undefined) return node.default
  if (Array.isArray(node.enum)) return node.enum[0]
  if (depth > 6 || budget.left-- <= 0) return null
  if (Array.isArray(node.allOf)) {
    const parts = node.allOf.map((part) => sample(part, resolve, depth + 1, budget))
    return Object.assign({}, ...parts.filter(isObject))
  }
  const choice = array(node.oneOf)[0] ?? array(node.anyOf)[0]
  if (choice) return sample(choice, resolve, depth + 1, budget)
  const type = Array.isArray(node.type) ? node.type.find((t) => t !== 'null') : node.type
  if (type === 'object' || node.properties) {
    return Object.fromEntries(
      Object.entries(object(node.properties)).map(([key, value]) => [
        key,
        sample(value, resolve, depth + 1, budget),
      ]),
    )
  }
  if (type === 'array') return [sample(node.items, resolve, depth + 1, budget)]
  if (type === 'integer' || type === 'number') return 0
  if (type === 'boolean') return true
  if (type === 'string') {
    if (node.format === 'date-time') return '2026-01-01T00:00:00Z'
    if (node.format === 'date') return '2026-01-01'
    if (node.format === 'uuid') return '00000000-0000-0000-0000-000000000000'
    return 'string'
  }
  return null
}

const asText = (value: unknown) =>
  typeof value === 'string' ? value : JSON.stringify(value, null, 2)

/** The named or single examples of a media type object. */
function mediaExamples(media: Json, resolve: Resolve): [string, unknown][] {
  const named = Object.entries(object(media.examples)).flatMap(([name, value]) => {
    const found = resolve(value)
    return found.value === undefined ? [] : [[name, found.value] as [string, unknown]]
  })
  if (named.length) return named
  if (media.example !== undefined) return [['Example', media.example]]
  return media.schema ? [['Example', sample(media.schema, resolve)]] : []
}

function pickMedia(content: Json) {
  const types = Object.keys(content)
  const type =
    types.find((t) => t.includes('json')) ??
    types.find((t) => t === 'multipart/form-data' || t === 'application/x-www-form-urlencoded') ??
    types[0]
  return type ? { type, media: object(content[type]) } : null
}

function fillBody(
  definition: RequestDefinition,
  content: Json,
  resolve: Resolve,
  warnings: Warnings,
) {
  const picked = pickMedia(content)
  if (!picked) return
  const { type, media } = picked
  const value = mediaExamples(media, resolve)[0]?.[1]
  if (type === 'multipart/form-data' || type === 'application/x-www-form-urlencoded') {
    const schema = resolve(media.schema)
    const fields = Object.entries(object(schema.properties)).map(([key, property]) => {
      const field = resolve(property)
      const file = field.format === 'binary' || field.format === 'base64'
      const provided = object(value)[key] ?? sample(field, resolve)
      return row(key, file ? '' : asText(provided ?? ''), {
        kind: file ? 'file' : 'text',
        description: string(field.description) || undefined,
      })
    })
    if (type === 'multipart/form-data') {
      definition.body = { ...definition.body, type: 'formdata', parts: fields }
    } else definition.body = { ...definition.body, type: 'urlencoded', fields }
    return
  }
  const kind = type.includes('json') ? 'json' : type.includes('xml') ? 'xml' : 'text'
  if (kind === 'text' && !type.startsWith('text/')) {
    warnings.add(`Request body type ${type} was imported as plain text`)
  }
  definition.body = {
    ...definition.body,
    type: kind,
    text: value === undefined ? '' : asText(value),
  }
}

function responseExamples(responses: Json, resolve: Resolve, warnings: Warnings): Example[] {
  const found: Example[] = []
  for (const [code, value] of Object.entries(responses)) {
    const response = resolve(value)
    const status = code === 'default' ? 200 : Number(code.replace(/XX$/i, '00'))
    if (!Number.isInteger(status) || status < 100 || status > 599) {
      warnings.add(`Response code "${cut(code, 40)}" is not supported`)
      continue
    }
    if (code === 'default' && Object.keys(responses).length > 1) continue
    const headers = Object.entries(object(response.headers)).map(([name, header]) => {
      const node = resolve(header)
      return row(name, asText(node.example ?? sample(node.schema, resolve) ?? ''))
    })
    const picked = pickMedia(object(response.content))
    if (picked) headers.unshift(row('Content-Type', picked.type))
    const bodies = picked ? mediaExamples(picked.media, resolve) : []
    const description = string(response.description)
    for (const [name, body] of bodies.length ? bodies : [['', undefined] as const]) {
      found.push(
        example({
          name: cut(`${code} ${name && name !== 'Example' ? name : description}`.trim(), 200),
          status,
          headers,
          body: body === undefined ? '' : asText(body),
        }),
      )
    }
  }
  return found.slice(0, 100)
}

/** Rewrites a Swagger 2.0 document into the 3.0 shape, so there is one importer. */
function fromSwagger(source: Json, warnings: Warnings): Json {
  const root = resolver(source, warnings)
  const consumesDefault = array(source.consumes).map((type) => string(type))
  const producesDefault = array(source.produces).map((type) => string(type))
  const asSchema = (parameter: Json) =>
    compact({
      type: parameter.type,
      format: parameter.type === 'file' ? 'binary' : parameter.format,
      items: parameter.items,
      default: parameter.default,
      enum: parameter.enum,
    })
  const paths = Object.fromEntries(
    Object.entries(object(source.paths)).map(([path, item]) => {
      const pathItem = root(item)
      const converted: Json = {}
      for (const [method, raw] of Object.entries(pathItem)) {
        if (!METHOD_KEYS.includes(method)) continue
        const operation = object(raw)
        const parameters = [...array(pathItem.parameters), ...array(operation.parameters)].map(root)
        const consumes = array(operation.consumes).map((type) => string(type))
        const produces = array(operation.produces).map((type) => string(type))
        const requestType = consumes[0] ?? consumesDefault[0] ?? 'application/json'
        const responseType = produces[0] ?? producesDefault[0] ?? 'application/json'
        const body = parameters.find((parameter) => parameter.in === 'body')
        const form = parameters.filter((parameter) => parameter.in === 'formData')
        const next: Json = {
          ...operation,
          parameters: parameters
            .filter((p) => p.in !== 'body' && p.in !== 'formData')
            .map((p) => ({ ...p, schema: asSchema(p) })),
          responses: Object.fromEntries(
            Object.entries(object(operation.responses)).map(([code, value]) => {
              const response = root(value)
              const examples = object(response.examples)
              const media = compact({
                schema: response.schema,
                example: examples[responseType] ?? Object.values(examples)[0],
              })
              const headers = Object.fromEntries(
                Object.entries(object(response.headers)).map(([name, header]) => [
                  name,
                  { schema: asSchema(object(header)) },
                ]),
              )
              return [
                code,
                compact({
                  description: response.description,
                  headers,
                  content: Object.keys(media).length ? { [responseType]: media } : undefined,
                }),
              ]
            }),
          ),
        }
        if (body) {
          next.requestBody = { content: { [requestType]: { schema: body.schema } } }
        } else if (form.length) {
          const type = form.some((p) => p.type === 'file')
            ? 'multipart/form-data'
            : 'application/x-www-form-urlencoded'
          const properties = Object.fromEntries(
            form.map((p) => [string(p.name), { ...asSchema(p), description: p.description }]),
          )
          next.requestBody = { content: { [type]: { schema: { type: 'object', properties } } } }
        }
        converted[method] = next
      }
      return [path, converted]
    }),
  )
  const schemes = array(source.schemes).map((scheme) => string(scheme))
  const scheme = schemes.includes('https') ? 'https' : (schemes[0] ?? 'https')
  const host = string(source.host)
  const basePath = string(source.basePath).replace(/\/$/, '')
  const securitySchemes = Object.fromEntries(
    Object.entries(object(source.securityDefinitions)).map(([name, value]) => {
      const definition = object(value)
      if (definition.type === 'basic') return [name, { type: 'http', scheme: 'basic' }]
      return [name, definition]
    }),
  )
  return {
    openapi: '3.0.3',
    info: source.info,
    servers: [{ url: host ? `${scheme}://${host}${basePath}` : basePath }],
    tags: source.tags,
    security: source.security,
    paths,
    // Kept so that references into them still resolve.
    definitions: source.definitions,
    parameters: source.parameters,
    responses: source.responses,
    components: { securitySchemes },
  }
}

export function importOpenApi(source: Json): Imported & { format: 'openapi' | 'swagger' } {
  const warnings = warningList()
  let document = source
  let format: 'openapi' | 'swagger' = 'openapi'
  if (source.swagger !== undefined) {
    if (source.swagger !== 2 && string(source.swagger) !== '2.0') {
      throw new ImportError(`Swagger ${string(source.swagger)} is not supported. Use 2.0.`)
    }
    format = 'swagger'
    document = fromSwagger(source, warnings)
  } else if (!/^3\.\d+/.test(string(source.openapi))) {
    throw new ImportError(`OpenAPI ${string(source.openapi)} is not supported. Use 3.x.`)
  }

  const info = object(document.info)
  if (!string(info.title).trim()) throw new ImportError('The specification has no info.title.')
  if (!isObject(document.paths) && !document.webhooks) {
    throw new ImportError('The specification has no paths.')
  }
  if (!string(info.version)) warnings.add('The specification has no info.version')
  if (document.webhooks) warnings.add('Webhooks are not imported (they are kept for export)')

  const resolve = resolver(document, warnings)
  const securitySchemes = object(object(document.components).securitySchemes)

  const servers = array(document.servers).map(object)
  let baseUrl = string(servers[0]?.url)
  for (const [name, value] of Object.entries(object(servers[0]?.variables))) {
    baseUrl = baseUrl.replaceAll(`{${name}}`, string(object(value).default))
  }
  if (servers.length > 1) {
    warnings.add('Only the first server became the baseUrl variable (all are kept for export)')
  }
  const variables = [variable('baseUrl', baseUrl.replace(/\/$/, ''))]
  const known = new Set(['baseUrl'])
  const declare = (name: string, value: string, secret = false) => {
    if (known.has(name)) return
    known.add(name)
    variables.push(variable(name, value, secret))
  }

  const folders = new Map<string, CollectionTree>()
  const loose: CollectionTree[] = []
  let count = 0

  for (const [path, rawItem] of Object.entries(object(document.paths))) {
    if (path.startsWith('x-')) continue
    if (!path.startsWith('/')) {
      warnings.add(`Path "${cut(path, 100)}" does not start with / and was skipped`)
      continue
    }
    const item = resolve(rawItem)
    for (const [key, raw] of Object.entries(item)) {
      if (!METHOD_KEYS.includes(key)) continue
      const method = key.toUpperCase()
      if (!isMethod(method)) {
        warnings.add(`${method} ${path}: the method is not supported`)
        continue
      }
      if (++count > MAX_OPERATIONS) {
        throw new ImportError(`The specification has more than ${MAX_OPERATIONS} operations.`)
      }
      const operation = object(raw)
      const definition = emptyDefinition(method)
      definition.url = `{{baseUrl}}${path.replace(/\{([^{}]+)\}/g, '{{$1}}')}`
      definition.description = cut(string(operation.description), 100_000) || undefined

      // Operation parameters override path ones with the same name and place.
      const parameters = new Map<string, Json>()
      for (const value of [...array(item.parameters), ...array(operation.parameters)]) {
        const parameter = resolve(value)
        parameters.set(`${string(parameter.in)}:${string(parameter.name)}`, parameter)
      }
      for (const parameter of parameters.values()) {
        const name = string(parameter.name)
        if (!name) continue
        const given = parameter.example ?? sample(parameter.schema, resolve)
        const value = given === null || given === 'string' ? '' : asText(given)
        const patch = {
          enabled: parameter.required === true,
          description: string(parameter.description) || undefined,
        }
        if (parameter.in === 'query') definition.params.push(row(name, value, patch))
        else if (parameter.in === 'header') definition.headers.push(row(name, value, patch))
        else if (parameter.in === 'path') declare(name, value)
        else warnings.add(`Cookie parameters are not supported (${method} ${path}: ${name})`)
      }

      const requestBody = resolve(operation.requestBody)
      fillBody(definition, object(requestBody.content), resolve, warnings)
      definition.examples = responseExamples(object(operation.responses), resolve, warnings)

      const security = array(operation.security ?? document.security)
      const schemeName = Object.keys(object(security[0]))[0]
      if (schemeName) {
        const scheme = resolve(securitySchemes[schemeName])
        const { auth } = definition
        const http = scheme.type === 'http' ? string(scheme.scheme).toLowerCase() : ''
        if (http === 'bearer') {
          definition.auth = { ...auth, type: 'bearer', token: '{{token}}' }
          declare('token', '', true)
        } else if (http === 'basic') {
          definition.auth = {
            ...auth,
            type: 'basic',
            username: '{{username}}',
            password: '{{password}}',
          }
          declare('username', '')
          declare('password', '', true)
        } else if (scheme.type === 'apiKey' && scheme.in !== 'cookie') {
          definition.auth = {
            ...auth,
            type: 'apikey',
            keyName: string(scheme.name),
            keyValue: '{{apiKey}}',
            keyIn: scheme.in === 'query' ? 'query' : 'header',
          }
          declare('apiKey', '', true)
        } else {
          warnings.add(
            `Authorization "${schemeName}" (${string(scheme.type)}) is not supported yet`,
          )
        }
      }
      if (operation.callbacks) warnings.add('Callbacks are kept for export but not used')
      if (operation.servers) warnings.add('Per-operation servers are kept for export but not used')

      // A Swagger operation is 2.0 inside: only what is valid in 3.0 is kept for export.
      definition.meta = {
        openapi: {
          path,
          operation:
            format === 'openapi'
              ? operation
              : compact({
                  tags: operation.tags,
                  operationId: operation.operationId,
                  deprecated: operation.deprecated,
                }),
        },
      }

      const name = title(operation.summary ?? operation.operationId, `${method} ${path}`)
      const node: CollectionTree = { kind: 'request', name, definition }
      const tag = string(array(operation.tags)[0]).trim()
      if (!tag) {
        loose.push(node)
        continue
      }
      let folder = folders.get(tag)
      if (!folder) {
        const declared = array(document.tags)
          .map(object)
          .find((t) => t.name === tag)
        folder = {
          kind: 'folder',
          name: title(tag, 'Folder'),
          description: string(declared?.description) || undefined,
          children: [],
        }
        folders.set(tag, folder)
      }
      folder.children!.push(node)
    }
  }

  // Everything but the paths, so that components, servers and tags survive a round trip.
  const rest = { ...document }
  delete rest.paths
  return {
    format,
    warnings: warnings.list(),
    tree: {
      kind: 'collection',
      name: title(info.title, 'Imported API'),
      description: cut(string(info.description), 100_000) || undefined,
      variables,
      meta: { openapi: format === 'openapi' ? rest : compact({ info, tags: document.tags }) },
      children: [...folders.values(), ...loose],
    },
  }
}

// Export

const CONTENT_TYPES = { json: 'application/json', xml: 'application/xml', text: 'text/plain' }

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function schemaOf(value: unknown, depth = 0): Json {
  const deeper = (item: unknown) => (depth < 6 ? schemaOf(item, depth + 1) : {})
  if (Array.isArray(value)) return { type: 'array', items: deeper(value[0]) }
  if (isObject(value)) {
    const properties = Object.entries(value).map(([key, item]) => [key, deeper(item)])
    return { type: 'object', properties: Object.fromEntries(properties) }
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' }
  if (typeof value === 'boolean') return { type: 'boolean' }
  return { type: 'string' }
}

/** Keeps the schema that was imported and only brings its example up to date. */
function media(original: unknown, value: unknown): Json {
  const kept = { ...object(original) }
  if (value === undefined) return kept
  delete kept.examples
  return { ...kept, schema: kept.schema ?? schemaOf(value), example: value }
}

function exportRequestBody(definition: RequestDefinition, original: unknown): unknown {
  const { body } = definition
  const content = object(object(original).content)
  const wrap = (type: string, value: Json) => ({
    ...object(original),
    content: { ...content, [type]: value },
  })
  if (body.type === 'none') return original
  if (body.type === 'graphql') {
    const variables = body.variables ? parseJson(body.variables) : undefined
    const value = compact({ query: body.text, variables, operationName: body.operationName })
    return wrap(CONTENT_TYPES.json, media(content[CONTENT_TYPES.json], value))
  }
  if (body.type === 'json' || body.type === 'xml' || body.type === 'text') {
    const type = CONTENT_TYPES[body.type]
    const value = body.text ? (body.type === 'json' ? parseJson(body.text) : body.text) : undefined
    return wrap(type, media(content[type], value))
  }
  if (body.type === 'binary') {
    return wrap('application/octet-stream', { schema: { type: 'string', format: 'binary' } })
  }
  const formdata = body.type === 'formdata'
  const list = formdata ? body.parts : body.fields
  const type = formdata ? 'multipart/form-data' : 'application/x-www-form-urlencoded'
  const properties = Object.fromEntries(
    list
      .filter((item) => item.key)
      .map((item) => [
        item.key,
        compact({
          type: 'string',
          format: item.kind === 'file' ? 'binary' : undefined,
          example: item.value,
          description: item.description,
        }),
      ]),
  )
  const existing = object(content[type])
  return wrap(type, existing.schema ? existing : { schema: { type: 'object', properties } })
}

function exportResponses(examples: Example[], original: unknown): Json {
  const responses: Json = { ...object(original) }
  const byStatus = new Map<number, Example[]>()
  for (const item of examples) {
    byStatus.set(item.status, [...(byStatus.get(item.status) ?? []), item])
  }
  for (const [status, list] of byStatus) {
    const before = object(responses[status])
    // A referenced response is left as it was.
    if (before.$ref) continue
    const headers = list[0]!.headers.filter((item) => item.enabled && item.key)
    const type =
      headers.find((item) => item.key.toLowerCase() === 'content-type')?.value.split(';')[0] ??
      (list[0]!.body ? 'application/json' : '')
    const content: Json = { ...object(before.content) }
    if (type) {
      const bodies = list.filter((item) => item.body)
      const value = (item: Example) => (type.includes('json') ? parseJson(item.body) : item.body)
      if (bodies.length === 1) content[type] = media(content[type], value(bodies[0]!))
      else if (bodies.length > 1) {
        const kept = { ...object(content[type]) }
        delete kept.example
        content[type] = {
          ...kept,
          schema: kept.schema ?? schemaOf(value(bodies[0]!)),
          examples: Object.fromEntries(
            bodies.map((item, i) => [item.name || `example${i + 1}`, { value: value(item) }]),
          ),
        }
      }
    }
    const exportedHeaders = Object.fromEntries(
      headers
        .filter((item) => item.key.toLowerCase() !== 'content-type')
        .map((item) => [
          item.key,
          object(before.headers)[item.key] ?? { schema: { type: 'string' }, example: item.value },
        ]),
    )
    responses[status] = {
      ...compact({ headers: exportedHeaders, content }),
      description: string(before.description) || list[0]!.name || 'Response',
    }
  }
  if (Object.keys(responses).length === 0) responses['200'] = { description: 'Response' }
  return responses
}

export function exportOpenApi(tree: CollectionTree): { document: Json; warnings: string[] } {
  const warnings = warningList()
  const kept = object(object(tree.meta).openapi)
  const values = new Map((tree.variables ?? []).map((v) => [v.key, v.secret ? '' : v.value]))
  const paths: Record<string, Json> = {}
  const securitySchemes: Json = { ...object(object(kept.components).securitySchemes) }
  const servers = new Set<string>()
  const tags = new Map<string, string | undefined>()

  const addSecurity = (definition: RequestDefinition) => {
    const { auth } = definition
    if (auth.type === 'none') return undefined
    const scheme: Json =
      auth.type === 'apikey'
        ? { type: 'apiKey', in: auth.keyIn, name: auth.keyName }
        : { type: 'http', scheme: auth.type }
    let name = Object.entries(securitySchemes).find(([, value]) => {
      const other = object(value)
      if (other.type !== scheme.type) return false
      return auth.type === 'apikey'
        ? other.name === auth.keyName && other.in === auth.keyIn
        : string(other.scheme).toLowerCase() === auth.type
    })?.[0]
    if (!name) {
      const stem = `${auth.type}Auth`
      name = stem
      for (let i = 2; securitySchemes[name]; i++) name = `${stem}${i}`
      securitySchemes[name] = scheme
    }
    return [{ [name]: [] }]
  }

  const exportRequest = (node: CollectionTree, folder: string | undefined) => {
    const definition = node.definition!
    const original = object(object(object(definition.meta).openapi).operation)
    const { base, path, query } = splitUrl(definition.url)
    const variableName = /^\{\{\s*([^{}]+?)\s*\}\}$/.exec(base)?.[1]
    const server = variableName ? values.get(variableName) : base
    if (server) servers.add(server)
    const template = path.replace(
      /\{\{\s*([^{}]+?)\s*\}\}|(?<=\/):([A-Za-z_]\w*)/g,
      (_match, braced: string, colon: string) => `{${braced ?? colon}}`,
    )
    const key = definition.method.toLowerCase()
    if (paths[template]?.[key]) {
      warnings.add(`${definition.method} ${template} appears twice; only the first was exported`)
      return
    }

    const before = array(original.parameters).map(object)
    const parameter = (place: string, name: string, extra: Json): Json => {
      const found = before.find((p) => p.in === place && p.name === name)
      return {
        ...found,
        name,
        in: place,
        ...compact(extra),
        schema: found?.schema ?? { type: 'string' },
      }
    }
    const parameters: Json[] = [...template.matchAll(/\{([^{}]+)\}/g)].map((match) =>
      parameter('path', match[1]!, { required: true, example: values.get(match[1]!) }),
    )
    for (const item of definition.params.filter((p) => p.key)) {
      parameters.push(
        parameter('query', item.key, {
          required: item.enabled || undefined,
          example: item.value,
          description: item.description,
        }),
      )
    }
    for (const [name, value] of new URLSearchParams(query)) {
      if (!parameters.some((p) => p.in === 'query' && p.name === name)) {
        parameters.push(parameter('query', name, { example: value }))
      }
    }
    for (const item of definition.headers.filter((h) => h.key)) {
      // These are described by the body and security, not as parameters.
      if (/^(content-type|accept|authorization)$/i.test(item.key)) continue
      parameters.push(
        parameter('header', item.key, {
          required: item.enabled || undefined,
          example: item.value,
          description: item.description,
        }),
      )
    }
    // Parameters given by reference are kept as they were, unless written out above.
    const resolve = resolver({ ...kept }, warnings)
    for (const reference of before.filter((p) => typeof p.$ref === 'string')) {
      const target = resolve(reference)
      const at = parameters.findIndex((p) => p.in === target.in && p.name === target.name)
      if (at >= 0) parameters[at] = reference
      else parameters.push(reference)
    }
    if (definition.scripts.preRequest || definition.scripts.postResponse) {
      warnings.add('Scripts cannot be written to OpenAPI and were left out')
    }

    ;(paths[template] ??= {})[key] = {
      ...original,
      ...compact({
        tags: folder ? [folder] : original.tags,
        summary: node.name,
        description: definition.description,
        parameters,
        requestBody: object(original.requestBody).$ref
          ? original.requestBody
          : exportRequestBody(definition, original.requestBody),
        security: original.security ?? addSecurity(definition),
      }),
      responses: exportResponses(definition.examples ?? [], original.responses),
    }
  }

  const visit = (node: CollectionTree, folder: string | undefined) => {
    for (const child of node.children ?? []) {
      if (child.kind === 'request') exportRequest(child, folder)
      else {
        // Nested folders become one tag each, named after the innermost.
        tags.set(child.name, child.description)
        visit(child, child.name)
      }
    }
  }
  visit(tree, undefined)

  const info = object(kept.info)
  const declared = array(kept.tags).map(object)
  const allTags = [...tags].map(([name, description]) => ({
    ...declared.find((t) => t.name === name),
    ...compact({ name, description }),
  }))
  const document: Json = {
    ...kept,
    openapi: /^3\./.test(string(kept.openapi)) ? kept.openapi : '3.0.3',
    info: {
      ...info,
      title: tree.name,
      version: string(info.version) || '1.0.0',
      ...compact({ description: tree.description }),
    },
    ...compact({
      servers: array(kept.servers).length ? kept.servers : [...servers].map((url) => ({ url })),
      tags: allTags,
    }),
    paths,
  }
  if (Object.keys(securitySchemes).length) {
    document.components = { ...object(kept.components), securitySchemes }
  }
  return { document, warnings: warnings.list() }
}
