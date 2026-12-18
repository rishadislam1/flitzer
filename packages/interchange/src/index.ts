/** Reads and writes other tools' formats. Turns text into a collection tree and back. */
import {
  collectionTreeSchema,
  type CollectionTree,
  type ExportFormat,
  type ImportFormat,
} from '@flitzer/contracts'
import { parseAllDocuments, stringify } from 'yaml'
import { ImportError, isObject, type Imported } from './common'
import { exportOpenApi, importOpenApi } from './openapi'
import { exportPostman, importPostman } from './postman'

export { ImportError, splitUrl, type Imported } from './common'
export { documentation, toHtml, toMarkdown, type DocNode } from './docs'
export { exportOpenApi, importOpenApi } from './openapi'
export { exportPostman, importPostman } from './postman'

/** JSON or YAML. YAML is read without custom tags, and aliases are bounded. */
export function parseText(text: string): Record<string, unknown> {
  const clean = text.replace(/^\uFEFF/, '')
  let value: unknown
  try {
    value = JSON.parse(clean)
  } catch {
    const documents = parseAllDocuments(clean, { customTags: [], prettyErrors: true })
    if (!Array.isArray(documents) || documents.length !== 1) {
      throw new ImportError('The file must hold exactly one JSON or YAML document.')
    }
    const document = documents[0]!
    const [error] = document.errors
    if (error) {
      throw new ImportError(`The file is not valid JSON or YAML: ${error.message.split('\n')[0]}`)
    }
    try {
      value = document.toJS({ maxAliasCount: 100 })
    } catch {
      throw new ImportError('The YAML file repeats references too many times.')
    }
  }
  if (!isObject(value)) throw new ImportError('The file does not describe an API collection.')
  return value
}

/** Recognises the format by its own marker. Flitzer's format is left to storage. */
export function detect(document: Record<string, unknown>): ImportFormat | null {
  if (document.format === 'flitzer.collection') return 'flitzer'
  if (document.openapi !== undefined) return 'openapi'
  if (document.swagger !== undefined) return 'swagger'
  const info = document.info
  if (isObject(info) && String(info.schema).includes('getpostman.com')) return 'postman'
  return null
}

export function importText(text: string): Imported & { format: ImportFormat } {
  const document = parseText(text)
  const format = detect(document)
  if (!format || format === 'flitzer') {
    throw new ImportError('This is not a Flitzer, Postman, OpenAPI 3 or Swagger 2.0 file.')
  }
  const imported =
    format === 'postman' ? { ...importPostman(document), format } : importOpenApi(document)
  // Optional fields left `undefined` are dropped, as they are when the tree is stored.
  const tree = JSON.parse(JSON.stringify(imported.tree)) as CollectionTree
  const checked = collectionTreeSchema.safeParse(tree)
  if (!checked.success) {
    const issue = checked.error.issues[0]!
    throw new ImportError(
      `The file has a value Flitzer cannot hold: ${issue.path.join('.')}: ${issue.message}`,
    )
  }
  return { ...imported, tree }
}

export function exportTree(
  tree: CollectionTree,
  format: Exclude<ExportFormat, 'flitzer'>,
): { text: string; extension: 'json' | 'yaml'; warnings: string[] } {
  const { document, warnings } = format === 'postman' ? exportPostman(tree) : exportOpenApi(tree)
  // Imported values may include `undefined`; JSON is the common ground of both outputs.
  const plain = JSON.parse(JSON.stringify(document)) as unknown
  return format === 'openapi-yaml'
    ? { text: stringify(plain, { aliasDuplicateObjects: false }), extension: 'yaml', warnings }
    : { text: `${JSON.stringify(plain, null, 2)}\n`, extension: 'json', warnings }
}
