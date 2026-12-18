/**
 * Collection import and export. An export is an ordinary file that gets shared and committed,
 * so credentials are removed from it; `{{variable}}` references are kept.
 */
import {
  collectionTreeSchema,
  type CollectionTree,
  type Example,
  type RequestDefinition,
  type TreeNodeRecord,
} from '@flitzer/contracts'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { transaction } from './database'
import { StorageError } from './errors'
import type { Nodes } from './nodes'

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024
const MAX_DEPTH = 32

const fileSchema = z.strictObject({
  format: z.literal('flitzer.collection'),
  version: z.literal(1),
  collection: collectionTreeSchema,
})

const SENSITIVE =
  /authorization|cookie|token|secret|passw|passwd|pwd|api[-_]?key|^key$|^sig|signature|credential|session/i
const isReference = (value: string) =>
  /^(\s*(Bearer|Basic|Token)?\s*\{\{[^{}]+\}\})+\s*$/i.test(value)

type Rows = RequestDefinition['headers']
type Counter = { removed: number }

function hide(value: string, counter: Counter): string {
  if (!value || isReference(value)) return value
  counter.removed++
  return ''
}

const cleanRows = (list: Rows, counter: Counter): Rows =>
  list.map((original) => {
    // A file reference points at this computer and means nothing elsewhere.
    const row = { ...original }
    delete row.file
    return SENSITIVE.test(row.key) ? { ...row, value: hide(row.value, counter) } : row
  })

const cleanQuery = (text: string, counter: Counter) =>
  text.replace(/(^|[?&])([^=&#?]+)=([^&#]*)/g, (match, mark: string, key: string, value: string) =>
    SENSITIVE.test(key) ? `${mark}${key}=${hide(value, counter)}` : match,
  )

/** Blanks sensitive values inside a JSON text. Other text is returned as it is. */
function cleanJson(text: string, counter: Counter): string {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return text
  }
  const before = counter.removed
  const walk = (item: unknown, depth: number): unknown => {
    if (depth > 64 || item === null || typeof item !== 'object') return item
    if (Array.isArray(item)) return item.map((entry) => walk(entry, depth + 1))
    return Object.fromEntries(
      Object.entries(item).map(([key, entry]) => [
        key,
        SENSITIVE.test(key) && typeof entry === 'string'
          ? hide(entry, counter)
          : walk(entry, depth + 1),
      ]),
    )
  }
  const clean = walk(value, 0)
  return counter.removed === before ? text : JSON.stringify(clean, null, 2)
}

/** Settings of an imported authorization that name things but are not credentials. */
const HARMLESS_AUTH =
  /^(type|in|key|addTokenTo|grant_type|tokenName|algorithm|headerPrefix|region|service|username)$/

/** Imported authorization settings: every value goes unless its name is known to be harmless. */
function cleanAuth(value: unknown, counter: Counter): unknown {
  if (Array.isArray(value)) return value.map((item) => cleanAuth(item, counter))
  if (value === null || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  // A { key, value } pair is judged by its key.
  if (typeof record.key === 'string' && typeof record.value === 'string') {
    return HARMLESS_AUTH.test(record.key)
      ? record
      : { ...record, value: hide(record.value, counter) }
  }
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key,
      typeof item === 'string' && !HARMLESS_AUTH.test(key)
        ? hide(item, counter)
        : cleanAuth(item, counter),
    ]),
  )
}

function cleanMeta(
  meta: Record<string, unknown> | undefined,
  counter: Counter,
): Record<string, unknown> | undefined {
  if (!meta) return meta
  const clean = { ...meta }
  if (clean.postmanAuth) clean.postmanAuth = cleanAuth(clean.postmanAuth, counter)
  if (clean.postman) {
    const postman = { ...(clean.postman as Record<string, unknown>) }
    if (postman.auth) postman.auth = cleanAuth(postman.auth, counter)
    if (Array.isArray(postman.pathVariables)) {
      postman.pathVariables = postman.pathVariables.map((item: Record<string, unknown>) =>
        SENSITIVE.test(String(item.key)) && typeof item.value === 'string'
          ? { ...item, value: hide(item.value, counter) }
          : item,
      )
    }
    clean.postman = postman
  }
  return clean
}

const cleanExample = (example: Example, counter: Counter): Example => ({
  ...example,
  headers: cleanRows(example.headers, counter),
  body: cleanJson(example.body, counter),
  ...(example.requestBody === undefined
    ? {}
    : { requestBody: cleanJson(example.requestBody, counter) }),
  ...(example.requestQuery === undefined
    ? {}
    : { requestQuery: cleanQuery(example.requestQuery, counter) }),
})

/** Returns a copy without credentials, and how many values were removed. */
export function withoutSecrets(definition: RequestDefinition) {
  const counter = { removed: 0 }
  // user:password@ in the address
  const address = definition.url.replace(
    /^([a-z]+:\/\/)?([^/?#@]+@)/i,
    (_match, scheme: string = '', user: string) => {
      if (user.includes('{{')) return scheme + user
      counter.removed++
      return scheme
    },
  )
  const url = cleanQuery(address, counter)
  const { auth, body } = definition
  const clean: RequestDefinition = {
    ...definition,
    url,
    params: cleanRows(definition.params, counter),
    headers: cleanRows(definition.headers, counter),
    auth: {
      ...auth,
      token: hide(auth.token, counter),
      password: hide(auth.password, counter),
      keyValue: hide(auth.keyValue, counter),
    },
    // Chosen files live on this computer only.
    body: {
      type: body.type,
      text: body.text,
      fields: cleanRows(body.fields, counter),
      parts: cleanRows(body.parts, counter),
      ...(body.variables === undefined ? {} : { variables: cleanJson(body.variables, counter) }),
      ...(body.operationName === undefined ? {} : { operationName: body.operationName }),
    },
    ...(definition.examples
      ? { examples: definition.examples.map((item) => cleanExample(item, counter)) }
      : {}),
    ...(definition.meta ? { meta: cleanMeta(definition.meta, counter) } : {}),
  }
  return { definition: clean, removed: counter.removed }
}

/** A collection or folder with everything in it, as it is stored. */
export function readTree(nodes: Nodes, id: string): CollectionTree {
  const all = nodes.list()
  const root = all.find((node) => node.id === id)
  if (!root) throw new StorageError('That item no longer exists.')

  const build = (node: TreeNodeRecord): CollectionTree => {
    const { definition, variables, description, meta } = nodes.content(node.id)
    const { kind, name } = node
    if (kind === 'request') return { kind, name, definition }
    const children = all.filter((child) => child.parentId === node.id).map(build)
    return {
      kind,
      name,
      ...(description ? { description } : {}),
      ...(meta ? { meta } : {}),
      ...(kind === 'collection' ? { variables: variables ?? [] } : {}),
      children,
    }
  }
  return build(root)
}

/** A copy without credentials, and how many values were removed. */
export function cleanTree(tree: CollectionTree) {
  const counter = { removed: 0 }

  const clean = (node: CollectionTree): CollectionTree => {
    if (node.definition) {
      const result = withoutSecrets(node.definition)
      counter.removed += result.removed
      return { ...node, definition: result.definition }
    }
    return {
      ...node,
      ...(node.meta ? { meta: cleanMeta(node.meta, counter) } : {}),
      ...(node.variables
        ? {
            variables: node.variables.map((variable) => {
              if (!variable.secret && !SENSITIVE.test(variable.key)) return variable
              if (variable.value) counter.removed++
              return { ...variable, value: '' }
            }),
          }
        : {}),
      ...(node.children ? { children: node.children.map(clean) } : {}),
    }
  }
  return { tree: clean(tree), removedSecrets: counter.removed }
}

/** A collection ready to be written to a file: credentials removed. */
export function exportTree(nodes: Nodes, id: string) {
  const tree = readTree(nodes, id)
  if (tree.kind !== 'collection') throw new StorageError('That collection no longer exists.')
  return cleanTree(tree)
}

export function exportCollection(nodes: Nodes, id: string) {
  const { tree, removedSecrets } = exportTree(nodes, id)
  const file = { format: 'flitzer.collection', version: 1, collection: tree }
  return { text: `${JSON.stringify(file, null, 2)}\n`, name: tree.name, removedSecrets }
}

/** Always adds a new collection: nothing existing is overwritten. */
export function importTree(db: DatabaseSync, nodes: Nodes, collection: CollectionTree): string {
  if (collection.kind !== 'collection') throw new StorageError('The file has no collection.')

  const hasScripts = (item: CollectionTree): boolean =>
    Boolean(
      item.definition?.scripts.preRequest.trim() || item.definition?.scripts.postResponse.trim(),
    ) || (item.children ?? []).some(hasScripts)

  const add = (item: CollectionTree, parentId: string | null, depth: number): string => {
    if (depth > MAX_DEPTH) throw new StorageError('The folders are nested too deeply.')
    const { kind, name, variables, definition, description, meta, children = [] } = item
    // Someone else's scripts could send your variables elsewhere: ask before running them.
    const untrusted = depth === 0 && hasScripts(item)
    const id = nodes.insert({
      parentId,
      kind,
      name,
      definition,
      variables,
      ...(kind === 'request' ? {} : { description, meta }),
      untrusted,
    })
    for (const child of children) add(child, id, depth + 1)
    return id
  }
  return transaction(db, () => add(collection, null, 0))
}

export function importCollection(db: DatabaseSync, nodes: Nodes, text: string): string {
  let parsed
  try {
    parsed = fileSchema.parse(JSON.parse(text))
  } catch {
    throw new StorageError('This is not a Flitzer collection file.')
  }
  return importTree(db, nodes, parsed.collection)
}
