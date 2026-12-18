/** Shapes of everything saved locally, and the operations that read and write it. */
import { z } from 'zod'
import { fileRefSchema, HTTP_REQUEST_METHODS, MAX_REQUEST_BODY } from './http'
import type { DataOperation } from './channels'

const id = z.uuid()
const name = z.string().trim().min(1).max(200)
const text = z.string().max(64_000)

export const keyValueRowSchema = z.strictObject({
  id: z.string().max(100),
  enabled: z.boolean(),
  key: z.string().max(1_000),
  value: text,
  kind: z.enum(['text', 'file']).optional(),
  file: fileRefSchema.optional(),
})
const rows = z.array(keyValueRowSchema).max(1_000)

/** Everything that makes up a request, exactly as typed: variables are not yet resolved. */
export const requestDefinitionSchema = z.strictObject({
  method: z.enum(HTTP_REQUEST_METHODS),
  url: z.string().max(16_000),
  params: rows,
  headers: rows,
  auth: z.strictObject({
    type: z.enum(['none', 'bearer', 'basic', 'apikey']),
    token: text,
    username: text,
    password: text,
    keyName: z.string().max(1_000),
    keyValue: text,
    keyIn: z.enum(['header', 'query']),
  }),
  body: z.strictObject({
    type: z.enum(['none', 'json', 'xml', 'text', 'formdata', 'urlencoded', 'binary']),
    text: z.string().max(MAX_REQUEST_BODY),
    fields: rows,
    parts: rows,
    file: fileRefSchema.optional(),
  }),
  scripts: z.strictObject({
    preRequest: z.string().max(1_000_000),
    postResponse: z.string().max(1_000_000),
  }),
  settings: z.strictObject({
    timeoutMs: z.int().min(0).max(600_000),
    followRedirects: z.boolean(),
    verifyTls: z.boolean(),
  }),
})

export const variableSchema = z.strictObject({
  id: z.string().max(100),
  enabled: z.boolean(),
  key: z.string().max(200),
  value: text,
  /** Masked in the interface and left out of exports. Every value is encrypted on disk. */
  secret: z.boolean(),
})
const variables = z.array(variableSchema).max(1_000)

export const NODE_KINDS = ['collection', 'folder', 'request'] as const

/** One entry of the collection tree. Siblings are ordered by `position`. */
export const treeNodeSchema = z.strictObject({
  id,
  parentId: id.nullable(),
  kind: z.enum(NODE_KINDS),
  name: z.string(),
  method: z.enum(HTTP_REQUEST_METHODS).nullable(),
  position: z.int(),
})
const nodes = z.array(treeNodeSchema)

export const environmentSchema = z.strictObject({ id, name: z.string(), variables })
const environments = z.array(environmentSchema)

export const historySummarySchema = z.strictObject({
  id,
  at: z.string(),
  method: z.enum(HTTP_REQUEST_METHODS),
  url: z.string(),
  status: z.int().nullable(),
  errorCode: z.string().nullable(),
  durationMs: z.number().nullable(),
  sizeBytes: z.int().nullable(),
  nodeId: id.nullable(),
})

export const SETTING_KEYS = ['ui', 'session', 'activeEnvironment'] as const
const settingKey = z.enum(SETTING_KEYS)

const nothing = z.undefined()
const byId = z.strictObject({ id })
const tree = z.strictObject({ nodes })
const treeWithId = z.strictObject({ nodes, id })

export const dataContract = {
  load: { request: nothing, response: z.strictObject({ nodes, environments, globals: variables }) },
  getSetting: {
    request: z.strictObject({ key: settingKey }),
    response: z.string().nullable(),
  },
  setSetting: {
    request: z.strictObject({
      key: settingKey,
      value: z
        .string()
        .max(3 * MAX_REQUEST_BODY)
        .nullable(),
    }),
    response: nothing,
  },

  createNode: {
    request: z.strictObject({
      parentId: id.nullable(),
      kind: z.enum(NODE_KINDS),
      name,
      definition: requestDefinitionSchema.optional(),
    }),
    response: treeWithId,
  },
  renameNode: { request: z.strictObject({ id, name }), response: tree },
  deleteNode: { request: byId, response: tree },
  duplicateNode: { request: byId, response: treeWithId },
  moveNode: {
    request: z.strictObject({ id, parentId: id.nullable(), index: z.int().min(0) }),
    response: tree,
  },
  getRequest: { request: byId, response: requestDefinitionSchema },
  saveRequest: {
    request: z.strictObject({ id, definition: requestDefinitionSchema }),
    response: tree,
  },
  getVariables: { request: byId, response: variables },
  saveVariables: { request: z.strictObject({ id, variables }), response: nothing },

  saveGlobals: { request: z.strictObject({ variables }), response: nothing },
  saveEnvironment: {
    request: z.strictObject({ id: id.nullable(), name, variables }),
    response: z.strictObject({ environments, id }),
  },
  deleteEnvironment: { request: byId, response: z.strictObject({ environments }) },

  addHistory: {
    request: historySummarySchema
      .omit({ id: true, at: true, method: true, url: true })
      .extend({ definition: requestDefinitionSchema }),
    response: nothing,
  },
  listHistory: {
    request: z.strictObject({
      search: z.string().max(500),
      method: z.enum(HTTP_REQUEST_METHODS).nullable(),
      outcome: z.enum(['all', 'success', 'failure']),
    }),
    response: z.array(historySummarySchema),
  },
  getHistory: {
    request: byId,
    response: z.strictObject({ definition: requestDefinitionSchema, nodeId: id.nullable() }),
  },
  /** A null id clears the whole history. */
  deleteHistory: { request: z.strictObject({ id: id.nullable() }), response: nothing },

  // Both show a system file dialog; null means it was dismissed.
  exportCollection: {
    request: byId,
    response: z.strictObject({ removedSecrets: z.int() }).nullable(),
  },
  importCollection: { request: nothing, response: treeWithId.nullable() },

  // Scripts that arrived in an imported collection do not run until the user allows them.
  isTrusted: { request: byId, response: z.boolean() },
  trustScripts: { request: byId, response: nothing },
} satisfies Record<DataOperation, { request: z.ZodType; response: z.ZodType }>

export type DataContract = typeof dataContract
export type DataRequest<K extends DataOperation> = z.infer<DataContract[K]['request']>
export type DataResponse<K extends DataOperation> = z.infer<DataContract[K]['response']>

export type RequestDefinition = z.infer<typeof requestDefinitionSchema>
export type KeyValueRow = z.infer<typeof keyValueRowSchema>
export type Variable = z.infer<typeof variableSchema>
export type TreeNodeRecord = z.infer<typeof treeNodeSchema>
export type NodeKind = TreeNodeRecord['kind']
export type Environment = z.infer<typeof environmentSchema>
export type HistorySummary = z.infer<typeof historySummarySchema>
export type SettingKey = z.infer<typeof settingKey>
