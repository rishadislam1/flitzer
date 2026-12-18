/** Everything the page can ask of the optional cloud account. Tokens never cross this line. */
import { z } from 'zod'
import { monitoringContract } from './monitoring'

const id = z.uuid()
const role = z.enum(['viewer', 'editor', 'owner'])
const nothing = z.undefined()
const email = z.string().trim().max(254)
const password = z.string().min(1).max(128)
const serverUrl = z.string().trim().max(500)
const inWorkspace = z.strictObject({ workspaceId: id })
const item = z.strictObject({ workspaceId: id, itemId: id })

const workspace = z.strictObject({
  id,
  name: z.string(),
  role,
  seatsUsed: z.int(),
  canEditCollections: z.boolean(),
  canEditEnvironments: z.boolean(),
  canManageMonitors: z.boolean(),
})

/** Something two people changed, or that the server would not take. */
const issue = z.strictObject({
  workspaceId: id,
  itemId: id,
  kind: z.string(),
  name: z.string(),
  /** `conflict` offers both versions; `refused` can only be discarded. */
  type: z.enum(['conflict', 'refused']),
  reason: z.string(),
  /** Readable copies, without secrets. Null when that side deleted it. */
  mine: z.string().nullable(),
  theirs: z.string().nullable(),
})

export const cloudStateSchema = z.strictObject({
  account: z
    .strictObject({ serverUrl: z.string(), email: z.string(), name: z.string() })
    .nullable(),
  status: z.enum(['signedOut', 'idle', 'syncing', 'offline', 'error']),
  message: z.string(),
  lastSyncAt: z.string().nullable(),
  /** Whether the server can push changes right now; without it the app still checks regularly. */
  live: z.boolean(),
  workspaces: z.array(workspace),
  /** Ids of shared collections and environments, and the workspace of each. */
  shared: z.record(z.string(), id),
  issues: z.array(issue),
  /** Goes up when synchronization changed local data, so the page reloads it. */
  revision: z.int(),
  /** Team notifications not yet read. */
  unread: z.int(),
})
const state = cloudStateSchema

const notification = z.object({
  id: z.string(),
  at: z.string(),
  text: z.string(),
  workspace: z.string(),
  read: z.boolean(),
})
const notificationSettings = { enabled: z.boolean(), desktop: z.boolean() }
const notifications = z.object({ ...notificationSettings, items: z.array(notification) })
export type TeamNotification = z.infer<typeof notification>
export type TeamNotifications = z.infer<typeof notifications>

const call = <Q extends z.ZodType, S extends z.ZodType>(request: Q, response: S) => ({
  request,
  response,
})

export const cloudContract = {
  ...monitoringContract,
  state: call(nothing, state),
  signIn: call(z.strictObject({ serverUrl, email, password }), state),
  register: call(
    z.strictObject({ serverUrl, email, password, displayName: z.string().trim().min(1).max(100) }),
    state,
  ),
  signOut: call(nothing, state),
  signInWithGoogle: call(z.strictObject({ serverUrl }), state),
  /** Lets the signed-in account also be opened with Google. */
  connectGoogle: call(nothing, state),
  notifications: call(nothing, notifications),
  saveNotificationSettings: call(z.strictObject(notificationSettings), notifications),
  readNotifications: call(nothing, state),
  sync: call(nothing, state),
  createWorkspace: call(z.strictObject({ name: z.string().trim().min(1).max(100) }), state),
  invite: call(
    z.strictObject({ workspaceId: id, email, role: z.enum(['viewer', 'editor']) }),
    z.strictObject({ token: z.string(), expiresAt: z.string(), emailSent: z.boolean() }),
  ),
  accept: call(z.strictObject({ token: z.string().trim().min(1).max(200) }), state),
  members: call(
    inWorkspace,
    z.strictObject({
      members: z.array(
        z.strictObject({
          userId: id,
          email: z.string(),
          name: z.string(),
          role,
          self: z.boolean(),
        }),
      ),
      invitations: z.array(z.strictObject({ id, email: z.string(), role })),
    }),
  ),
  changeRole: call(
    z.strictObject({ workspaceId: id, userId: id, role: z.enum(['viewer', 'editor']) }),
    nothing,
  ),
  removeMember: call(z.strictObject({ workspaceId: id, userId: id }), state),
  revokeInvitation: call(z.strictObject({ workspaceId: id, invitationId: id }), nothing),
  share: call(
    z.strictObject({ workspaceId: id, kind: z.enum(['collection', 'environment']), id }),
    state,
  ),
  resolve: call(
    z.strictObject({ workspaceId: id, itemId: id, choice: z.enum(['mine', 'theirs']) }),
    state,
  ),
  versions: call(
    item,
    z.array(
      z.strictObject({
        version: z.int(),
        name: z.string(),
        by: z.string(),
        at: z.string(),
        deleted: z.boolean(),
        content: z.string(),
      }),
    ),
  ),
  restore: call(z.strictObject({ workspaceId: id, itemId: id, version: z.int() }), state),
  activity: call(
    inWorkspace,
    z.array(
      z.strictObject({
        at: z.string(),
        action: z.string(),
        by: z.string(),
        item: z.string().nullable(),
      }),
    ),
  ),
} as const

export type CloudContract = typeof cloudContract
export type CloudOperation = keyof CloudContract
export type CloudRequest<K extends CloudOperation> = z.infer<CloudContract[K]['request']>
export type CloudResponse<K extends CloudOperation> = z.infer<CloudContract[K]['response']>
export type CloudState = z.infer<typeof cloudStateSchema>
export type CloudIssue = CloudState['issues'][number]
export type CloudWorkspace = CloudState['workspaces'][number]
