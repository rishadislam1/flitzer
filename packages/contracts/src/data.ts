/** Shapes of everything saved locally, and the operations that read and write it. */
import { z } from 'zod'
import { fileRefSchema, HTTP_REQUEST_METHODS, MAX_REQUEST_BODY } from './http'
import type { DataOperation } from './channels'
import { PROTOCOL_KINDS, protocolConfigSchema } from './protocols'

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
  description: z.string().max(64_000).optional(),
})
const rows = z.array(keyValueRowSchema).max(1_000)

/** Details from an imported file that Flitzer does not edit, kept so export can restore them. */
const meta = z.record(z.string(), z.unknown())

/** A saved response, used by the documentation and served by the mock server. */
export const exampleSchema = z.strictObject({
  id: z.string().max(100),
  name: z.string().max(200),
  /** The request this is an answer to, when known. */
  requestQuery: z.string().max(16_000).optional(),
  requestBody: z.string().max(2_000_000).optional(),
  status: z.int().min(100).max(599),
  headers: rows,
  body: z.string().max(2_000_000),
  delayMs: z.int().min(0).max(30_000),
})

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
    type: z.enum(['none', 'json', 'xml', 'text', 'graphql', 'formdata', 'urlencoded', 'binary']),
    /** The body; for GraphQL, the query document. */
    text: z.string().max(MAX_REQUEST_BODY),
    /** GraphQL variables, as JSON text. */
    variables: z.string().max(1_000_000).optional(),
    operationName: z.string().max(1_000).optional(),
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
  description: z.string().max(100_000).optional(),
  examples: z.array(exampleSchema).max(100).optional(),
  meta: meta.optional(),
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

/** One past connection: what was typed to open it, and how it ended. Messages are not kept. */
export const connectionSummarySchema = z.strictObject({
  id,
  connectedAt: z.string(),
  protocol: z.enum(PROTOCOL_KINDS),
  url: z.string(),
  /** Null while open, or if the app closed first. */
  outcome: z.string().nullable(),
  durationMs: z.number().nullable(),
  sent: z.int(),
  received: z.int(),
})

const connectionContent = {
  definition: requestDefinitionSchema,
  protocol: protocolConfigSchema,
}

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

export const mockConfigSchema = z.strictObject({
  /** 0 picks a free port. The server only ever listens on this computer. */
  port: z.union([z.literal(0), z.int().min(1024).max(65_535)]),
  delayMs: z.int().min(0).max(30_000),
  /** Lets web pages on other origins read the answers. */
  cors: z.boolean(),
  /** When set, requests must send it in the x-mock-key header. */
  accessKey: z.string().max(200),
})

/** A collection with everything in it, as importers produce it and exporters read it. */
export interface CollectionTree {
  kind: NodeKind
  name: string
  description?: string
  variables?: Variable[]
  meta?: Record<string, unknown>
  definition?: RequestDefinition
  children?: CollectionTree[]
}

export const collectionTreeSchema: z.ZodType<CollectionTree> = z.lazy(() =>
  z.strictObject({
    kind: z.enum(NODE_KINDS),
    name,
    description: z.string().max(100_000).optional(),
    variables: variables.optional(),
    meta: meta.optional(),
    definition: requestDefinitionSchema.optional(),
    children: z.array(collectionTreeSchema).max(5_000).optional(),
  }),
)

export const EXPORT_FORMATS = ['flitzer', 'postman', 'openapi-json', 'openapi-yaml'] as const
export const IMPORT_FORMATS = ['flitzer', 'postman', 'openapi', 'swagger'] as const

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
    request: z.strictObject({ id, format: z.enum(EXPORT_FORMATS) }),
    response: z.strictObject({ removedSecrets: z.int(), warnings: z.array(z.string()) }).nullable(),
  },
  importCollection: {
    request: nothing,
    response: z
      .strictObject({
        nodes,
        id,
        format: z.enum(IMPORT_FORMATS),
        warnings: z.array(z.string()),
      })
      .nullable(),
  },

  /** A collection or folder with its contents, for the documentation and the mock server. */
  getDocs: {
    request: byId,
    response: z.strictObject({ tree: collectionTreeSchema, mock: mockConfigSchema.nullable() }),
  },
  saveDescription: {
    request: z.strictObject({ id, description: z.string().max(100_000) }),
    response: nothing,
  },
  saveMockConfig: {
    request: z.strictObject({ id, config: mockConfigSchema }),
    response: nothing,
  },

  // Scripts that arrived in an imported collection do not run until the user allows them.
  addConnection: {
    request: z.strictObject(connectionContent),
    response: z.strictObject({ id }),
  },
  finishConnection: {
    request: z.strictObject({
      id,
      outcome: z.string().max(500),
      durationMs: z.number().min(0),
      sent: z.int().min(0),
      received: z.int().min(0),
    }),
    response: nothing,
  },
  listConnections: {
    request: z.strictObject({ search: z.string().max(500) }),
    response: z.array(connectionSummarySchema),
  },
  getConnection: { request: byId, response: z.strictObject(connectionContent) },
  deleteConnection: { request: byId, response: nothing },

  isTrusted: { request: byId, response: z.boolean() },
  trustScripts: { request: byId, response: nothing },
} satisfies Record<DataOperation, { request: z.ZodType; response: z.ZodType }>

export type DataContract = typeof dataContract
export type DataRequest<K extends DataOperation> = z.infer<DataContract[K]['request']>
export type DataResponse<K extends DataOperation> = z.infer<DataContract[K]['response']>

export type Example = z.infer<typeof exampleSchema>
export type MockConfig = z.infer<typeof mockConfigSchema>
export type ExportFormat = (typeof EXPORT_FORMATS)[number]
export type ImportFormat = (typeof IMPORT_FORMATS)[number]
export type RequestDefinition = z.infer<typeof requestDefinitionSchema>
export type KeyValueRow = z.infer<typeof keyValueRowSchema>
export type Variable = z.infer<typeof variableSchema>
export type TreeNodeRecord = z.infer<typeof treeNodeSchema>
export type NodeKind = TreeNodeRecord['kind']
export type Environment = z.infer<typeof environmentSchema>
export type ConnectionSummary = z.infer<typeof connectionSummarySchema>
export type HistorySummary = z.infer<typeof historySummarySchema>
export type SettingKey = z.infer<typeof settingKey>
