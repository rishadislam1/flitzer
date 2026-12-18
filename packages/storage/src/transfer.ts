/**
 * Collection import and export. An export is an ordinary file that gets shared and committed,
 * so credentials are removed from it; `{{variable}}` references are kept.
 */
import {
  requestDefinitionSchema,
  variableSchema,
  type RequestDefinition,
  type TreeNodeRecord,
  type Variable,
} from '@flitzer/contracts'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { transaction } from './database'
import { StorageError } from './errors'
import type { Nodes } from './nodes'

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024
const MAX_DEPTH = 32

interface Exported {
  kind: TreeNodeRecord['kind']
  name: string
  variables?: Variable[]
  definition?: RequestDefinition
  children?: Exported[]
}

const exported: z.ZodType<Exported> = z.lazy(() =>
  z.strictObject({
    kind: z.enum(['collection', 'folder', 'request']),
    name: z.string().trim().min(1).max(200),
    variables: z.array(variableSchema).optional(),
    definition: requestDefinitionSchema.optional(),
    children: z.array(exported).optional(),
  }),
)
const fileSchema = z.strictObject({
  format: z.literal('flitzer.collection'),
  version: z.literal(1),
  collection: exported,
})

const SENSITIVE =
  /authorization|cookie|token|secret|passw|passwd|pwd|api[-_]?key|^key$|^sig|signature|credential|session/i
const isReference = (value: string) =>
  /^(\s*(Bearer|Basic|Token)?\s*\{\{[^{}]+\}\})+\s*$/i.test(value)

/** Returns a copy without credentials, and how many values were removed. */
export function withoutSecrets(definition: RequestDefinition) {
  let removed = 0
  const hide = (value: string) => {
    if (!value || isReference(value)) return value
    removed++
    return ''
  }
  const rows = (list: RequestDefinition['headers']) =>
    list.map((original) => {
      // A file reference points at this computer and means nothing elsewhere.
      const row = { ...original }
      delete row.file
      return SENSITIVE.test(row.key) ? { ...row, value: hide(row.value) } : row
    })
  const url = definition.url
    // user:password@ in the address
    .replace(/^([a-z]+:\/\/)?([^/?#@]+@)/i, (_match, scheme: string = '', user: string) => {
      if (user.includes('{{')) return scheme + user
      removed++
      return scheme
    })
    .replace(/([?&])([^=&#]+)=([^&#]*)/g, (match, mark: string, key: string, value: string) =>
      SENSITIVE.test(key) ? `${mark}${key}=${hide(value)}` : match,
    )
  const { auth, body } = definition
  const clean: RequestDefinition = {
    ...definition,
    url,
    params: rows(definition.params),
    headers: rows(definition.headers),
    auth: {
      ...auth,
      token: hide(auth.token),
      password: hide(auth.password),
      keyValue: hide(auth.keyValue),
    },
    // Chosen files live on this computer only.
    body: {
      type: body.type,
      text: body.text,
      fields: rows(body.fields),
      parts: rows(body.parts),
    },
  }
  return { definition: clean, removed }
}

export function exportCollection(nodes: Nodes, id: string) {
  const all = nodes.list()
  const root = all.find((node) => node.id === id && node.kind === 'collection')
  if (!root) throw new StorageError('That collection no longer exists.')
  let removedSecrets = 0

  const build = (node: TreeNodeRecord): Exported => {
    if (node.kind === 'request') {
      const clean = withoutSecrets(nodes.definition(node.id))
      removedSecrets += clean.removed
      return { kind: node.kind, name: node.name, definition: clean.definition }
    }
    const children = all.filter((child) => child.parentId === node.id).map(build)
    if (node.kind === 'folder') return { kind: node.kind, name: node.name, children }
    const variables = (nodes.content(node.id).variables ?? []).map((variable) => {
      if (!variable.secret && !SENSITIVE.test(variable.key)) return variable
      if (variable.value) removedSecrets++
      return { ...variable, value: '' }
    })
    return { kind: node.kind, name: node.name, variables, children }
  }

  const file = { format: 'flitzer.collection', version: 1, collection: build(root) }
  return { text: `${JSON.stringify(file, null, 2)}\n`, name: root.name, removedSecrets }
}

/** Always adds a new collection: nothing existing is overwritten. */
export function importCollection(db: DatabaseSync, nodes: Nodes, text: string): string {
  let parsed
  try {
    parsed = fileSchema.parse(JSON.parse(text))
  } catch {
    throw new StorageError('This is not a Flitzer collection file.')
  }
  const { collection } = parsed
  if (collection.kind !== 'collection') throw new StorageError('The file has no collection.')

  const hasScripts = (item: Exported): boolean =>
    Boolean(
      item.definition?.scripts.preRequest.trim() || item.definition?.scripts.postResponse.trim(),
    ) || (item.children ?? []).some(hasScripts)

  const add = (item: Exported, parentId: string | null, depth: number): string => {
    if (depth > MAX_DEPTH) throw new StorageError('The folders are nested too deeply.')
    const { kind, name, variables, definition, children = [] } = item
    // Someone else's scripts could send your variables elsewhere: ask before running them.
    const untrusted = depth === 0 && hasScripts(item)
    const id = nodes.insert({ parentId, kind, name, variables, definition, untrusted })
    for (const child of children) add(child, id, depth + 1)
    return id
  }
  return transaction(db, () => add(collection, null, 0))
}
