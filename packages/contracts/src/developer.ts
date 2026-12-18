/**
 * Versions, Git and AI as the page sees them. Folders, files and the API key stay in the
 * main process: the page names a collection, never a path, and never reads a key back.
 */
import { z } from 'zod'

const id = z.uuid()
const nothing = z.undefined()
const inCollection = z.strictObject({ collectionId: id })

const change = z.object({
  type: z.enum(['added', 'removed', 'changed', 'renamed']),
  path: z.string(),
  from: z.string().nullable(),
  breaking: z.boolean(),
  details: z.array(z.string()),
})

const comparison = z.object({ changes: z.array(change), changelog: z.string() })

const version = z.object({
  id,
  label: z.string(),
  notes: z.string(),
  createdAt: z.string(),
})

const gitStatus = z.object({
  folder: z.string(),
  file: z.string(),
  /** False until the folder has been made a repository. */
  repository: z.boolean(),
  branch: z.string().nullable(),
  hasRemote: z.boolean(),
  /** Whether the collection differs from the last commit. */
  changed: z.boolean(),
  /** The file in the repository holds something this collection has not seen. */
  incoming: z.boolean(),
  changes: z.array(change),
  diff: z.array(z.object({ kind: z.enum(['same', 'added', 'removed']), text: z.string() })),
  commits: z.array(
    z.object({ hash: z.string(), author: z.string(), date: z.string(), subject: z.string() }),
  ),
})

/** A state of a collection: as it is now, a kept version, or a commit. */
const point = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('current') }),
  z.strictObject({ type: z.literal('version'), id }),
  z.strictObject({ type: z.literal('commit'), hash: z.string().regex(/^[0-9a-f]{7,64}$/) }),
])

const model = z.enum(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'])
const networkMode = z.enum(['system', 'manual', 'off'])
const proxyFields = {
  mode: networkMode,
  url: z.string().trim().max(500),
  bypass: z.string().trim().max(2_000),
  username: z.string().max(200),
}
const networkSettings = z.object({ ...proxyFields, hasPassword: z.boolean() })
/** A password of null removes it; leaving it out keeps it. */
const networkInput = z.strictObject({
  ...proxyFields,
  password: z.string().max(500).nullable().optional(),
})
export type NetworkSettings = z.infer<typeof networkSettings>
export type NetworkSettingsInput = z.infer<typeof networkInput>

const aiSettings = z.object({ enabled: z.boolean(), hasKey: z.boolean(), model })

const prepare = z.discriminatedUnion('task', [
  z.strictObject({ task: z.literal('request'), instruction: z.string().min(1).max(4_000) }),
  z.strictObject({
    task: z.literal('tests'),
    instruction: z.string().max(4_000),
    request: z.string().max(100_000),
    response: z.string().max(200_000),
  }),
  z.strictObject({
    task: z.literal('docs'),
    instruction: z.string().max(4_000),
    collectionId: id,
  }),
])

const answer = z.union([
  z.object({
    task: z.literal('request'),
    name: z.string(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
    url: z.string(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })),
    body: z.string(),
    notes: z.string(),
  }),
  z.object({ task: z.literal('tests'), script: z.string(), notes: z.string() }),
  z.object({ task: z.literal('docs'), markdown: z.string() }),
])

const call = <Q extends z.ZodType, S extends z.ZodType>(request: Q, response: S) => ({
  request,
  response,
})

export const developerContract = {
  listVersions: call(
    inCollection,
    z.object({ versions: z.array(version), suggested: z.string(), changes: z.array(change) }),
  ),
  createVersion: call(
    z.strictObject({
      collectionId: id,
      label: z.string().trim().min(1).max(50),
      notes: z.string().max(2_000),
    }),
    nothing,
  ),
  deleteVersion: call(z.strictObject({ versionId: id }), nothing),
  /** Adds the kept state as a new collection; the current one is left as it is. */
  restoreVersion: call(z.strictObject({ versionId: id }), z.object({ collectionId: id })),
  compareStates: call(z.strictObject({ collectionId: id, from: point, to: point }), comparison),

  gitStatus: call(inCollection, gitStatus.nullable()),
  /** Asks for a folder. False when the user cancels. */
  gitLink: call(inCollection, z.boolean()),
  gitUnlink: call(inCollection, nothing),
  gitInit: call(inCollection, nothing),
  gitCommit: call(
    z.strictObject({
      collectionId: id,
      message: z.string().trim().min(1).max(2_000),
      overwrite: z.boolean(),
    }),
    nothing,
  ),
  gitPull: call(inCollection, nothing),
  gitPush: call(inCollection, nothing),
  /** Adds the repository's copy as a new collection, which takes over the link. */
  gitLoad: call(inCollection, z.object({ collectionId: id })),

  networkSettings: call(nothing, networkSettings),
  saveNetworkSettings: call(networkInput, networkSettings),
  testProxy: call(z.strictObject({ url: z.string().trim().min(1).max(2_000) }), z.string()),
  aiSettings: call(nothing, aiSettings),
  /** A key of null removes it; leaving it out keeps it. */
  aiConfigure: call(
    z.strictObject({
      enabled: z.boolean(),
      model,
      apiKey: z.string().trim().min(10).max(500).nullable().optional(),
    }),
    aiSettings,
  ),
  /** Builds what would be sent. Nothing leaves the computer. */
  aiPrepare: call(
    prepare,
    z.object({ previewId: id, text: z.string(), model, destination: z.string() }),
  ),
  /** Sends exactly what that preview showed. This is the consent. */
  aiSend: call(z.strictObject({ previewId: id }), answer),

  saveText: call(
    z.strictObject({
      name: z.string().max(200),
      extension: z.enum(['har', 'md', 'sh', 'json']),
      content: z.string().max(20_000_000),
    }),
    z.boolean(),
  ),
} as const

export type DeveloperContract = typeof developerContract
export type DeveloperOperation = keyof DeveloperContract
export type DeveloperRequest<K extends DeveloperOperation> = z.infer<
  DeveloperContract[K]['request']
>
export type DeveloperResponse<K extends DeveloperOperation> = z.infer<
  DeveloperContract[K]['response']
>
export type CollectionPoint = z.infer<typeof point>
