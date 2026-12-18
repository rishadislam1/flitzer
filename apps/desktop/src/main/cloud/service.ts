/**
 * The optional cloud account as the app uses it. Synchronization runs on a timer, after local
 * changes and when the server says something changed; the notification is only a hint, so a
 * missed one costs nothing but time.
 */
import os from 'node:os'
import type {
  CloudOperation,
  CloudRequest,
  CloudResponse,
  CloudState,
  CloudWorkspace,
} from '@flitzer/contracts'
import type { Link, ServerCopy, SharedCopy, Storage } from '@flitzer/storage'
import { CloudClient, CloudError, type Session } from './api'
import { authorizeWithGoogle } from './google'
import { createNotifications, type Activity } from './notifications'
import { resolve, restore, share, syncWorkspace, type SyncApi } from './engine'
import { toShared } from './shared'

const INTERVAL = 20_000
const SOON = 1_500

export type CloudHandlers = {
  [K in CloudOperation]: (request: CloudRequest<K>) => Promise<CloudResponse<K>>
}

interface ServerWorkspace {
  id: string
  name: string
  role: CloudWorkspace['role']
  permissions: string[]
  seatsUsed: number
}

export function createCloudService(options: {
  storage: Storage
  publish: (state: CloudState) => void
  logError: (message: string, error: unknown) => void
  fetch?: typeof fetch
  proxyFor?: (url: URL) => Promise<string | null>
  /** Opens a page in the system browser. */
  openExternal?: (url: string) => Promise<void>
  notify?: (title: string, body: string) => void
}) {
  const { storage, publish, logError } = options
  const { sync, settings } = storage
  const client = new CloudClient(
    settings.get<Session>('cloudSession'),
    (session) => void settings.set('cloudSession', session),
    options.fetch,
    options.proxyFor,
  )
  const inbox = createNotifications({ storage, show: options.notify ?? (() => {}) })

  let status: CloudState['status'] = client.account ? 'idle' : 'signedOut'
  let message = ''
  let lastSyncAt: string | null = null
  let live = false
  let revision = 0
  let stopListening: (() => void) | undefined
  let interval: NodeJS.Timeout | undefined
  let soon: NodeJS.Timeout | undefined
  let queue: Promise<unknown> = Promise.resolve()

  /** One thing at a time: a sync never overlaps another or a change of account. */
  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work)
    queue = result.catch(() => {})
    return result
  }

  const api: SyncApi = {
    pull: (id, since) => client.request('GET', `/workspaces/${id}/sync?since=${since}`),
    push: (id, changes) => client.request('POST', `/workspaces/${id}/sync`, { changes }),
  }

  function readable(copy: SharedCopy | ServerCopy | null | undefined): string | null {
    if (!copy || ('deleted' in copy && copy.deleted)) return null
    let content: unknown = copy.content
    try {
      content = JSON.parse(copy.content)
    } catch {
      // Shown as it is.
    }
    return JSON.stringify({ name: copy.name, ...(content as object) }, null, 2)
  }

  function issues(links: Link[]): CloudState['issues'] {
    const disputed = new Set(links.filter((l) => l.conflict).map((l) => l.itemId))
    return links.flatMap((link) => {
      if (!link.conflict && !link.problem) return []
      // Inside a disputed folder, the folder stands for all of it.
      const parent = (link.base ?? link.conflict)?.parentId
      if (link.conflict && parent && disputed.has(parent)) return []
      const record = sync.get(link.itemId, link.kind)
      let mine: SharedCopy | null = null
      try {
        mine = record ? toShared(record) : null
      } catch {
        // Unreadable content is reported without a preview.
      }
      return [
        {
          workspaceId: link.workspaceId,
          itemId: link.itemId,
          kind: link.kind,
          name: record?.name ?? link.conflict?.name ?? link.base?.name ?? 'Unnamed',
          type: link.conflict ? ('conflict' as const) : ('refused' as const),
          reason: link.problem ?? '',
          mine: readable(mine),
          theirs: readable(link.conflict ?? link.base),
        },
      ]
    })
  }

  function state(): CloudState {
    const account = client.account
    const links = account ? sync.links() : []
    return {
      account: account && {
        serverUrl: account.serverUrl,
        email: account.email,
        name: account.name,
      },
      status: account ? status : 'signedOut',
      message,
      lastSyncAt,
      live,
      workspaces: account
        ? sync.workspaces().map(({ cursor: _cursor, ...workspace }) => ({
            ...workspace,
            canManageMonitors: workspace.canManageMonitors ?? false,
          }))
        : [],
      shared: Object.fromEntries(
        links
          .filter((l) => l.kind === 'collection' || l.kind === 'environment')
          .map((l) => [l.itemId, l.workspaceId]),
      ),
      issues: issues(links),
      revision,
      unread: account ? inbox.unread() : 0,
    }
  }

  const announce = () => publish(state())

  async function refreshWorkspaces(): Promise<void> {
    const list = await client.request<ServerWorkspace[]>('GET', '/workspaces')
    sync.saveWorkspaces(
      list.map((w) => ({
        id: w.id,
        name: w.name,
        role: w.role,
        seatsUsed: w.seatsUsed,
        canEditCollections: w.permissions.includes('manageCollections'),
        canEditEnvironments: w.permissions.includes('manageEnvironments'),
        canManageMonitors: w.permissions.includes('manageMonitors'),
      })),
    )
  }

  function fail(error: unknown) {
    if (error instanceof CloudError) {
      status = error.status === 0 ? 'offline' : 'error'
      message = error.message
      if (!client.account) disconnect()
    } else {
      status = 'error'
      message = 'Synchronization failed. Details are in the log.'
      logError('Synchronization failed', error)
    }
  }

  async function syncNow(): Promise<void> {
    if (!client.account) return
    status = 'syncing'
    announce()
    try {
      await refreshWorkspaces()
      let changed = false
      for (const workspace of sync.workspaces()) {
        changed = (await syncWorkspace(storage, api, workspace.id)) || changed
      }
      if (changed) revision++
      await checkActivity()
      status = 'idle'
      message = ''
      lastSyncAt = new Date().toISOString()
    } catch (error) {
      fail(error)
    }
    announce()
  }

  const request = () => void exclusive(syncNow)

  async function checkActivity(): Promise<void> {
    if (!inbox.enabled()) return
    for (const workspace of sync.workspaces()) {
      try {
        const activity = await client.request<Activity[]>(
          'GET',
          `/workspaces/${workspace.id}/activity`,
        )
        inbox.add(client.account!.userId, workspace, activity)
      } catch (error) {
        // Notifications are a convenience: the data itself has synchronized.
        logError('Could not read the activity', error)
      }
    }
  }

  function connect() {
    disconnect()
    if (!client.account) return
    interval = setInterval(request, INTERVAL)
    stopListening = client.listen(
      () => schedule(200),
      (connected) => {
        if (connected === live) return
        live = connected
        // Whatever happened while disconnected is fetched now.
        if (connected) schedule(0)
        announce()
      },
    )
  }

  function disconnect() {
    stopListening?.()
    stopListening = undefined
    clearInterval(interval)
    live = false
  }

  function schedule(delay = SOON) {
    if (!client.account) return
    clearTimeout(soon)
    soon = setTimeout(request, delay)
  }

  async function signIn(serverUrl: string, email: string, password: string) {
    const before = settings.get<string>('cloudOwner')
    await client.signIn(serverUrl, email, password, deviceName())
    return signedIn(before)
  }

  const deviceName = () => os.hostname().slice(0, 100)

  async function googleGrant(serverUrl: string) {
    const clientId = await client.googleClientId(serverUrl)
    const open = options.openExternal
    if (!open) throw new CloudError('Google sign-in is not available here.')
    return authorizeWithGoogle({ clientId, open })
  }

  async function signedIn(before: string | null) {
    const owner = `${client.account!.serverUrl} ${client.account!.userId}`
    // What one account shared says nothing about another's: keep the data, drop the links.
    if (before !== owner) {
      sync.clear()
      inbox.clear()
    }
    settings.set('cloudOwner', owner)
    connect()
    await syncNow()
    return state()
  }

  const workspacePath = (id: string) => `/workspaces/${id}`
  const monitorPath = (workspaceId: string, monitorId?: string) =>
    `${workspacePath(workspaceId)}/monitors${monitorId ? `/${monitorId}` : ''}`
  const synced = async () => {
    await syncNow()
    return state()
  }

  const handlers: CloudHandlers = {
    state: async () => state(),
    signIn: ({ serverUrl, email, password }) => exclusive(() => signIn(serverUrl, email, password)),
    register: ({ serverUrl, email, password, displayName }) =>
      exclusive(async () => {
        await client.register(serverUrl, { email, password, displayName })
        return signIn(serverUrl, email, password)
      }),
    signOut: () =>
      exclusive(async () => {
        disconnect()
        await client.signOut()
        message = ''
        lastSyncAt = null
        announce()
        return state()
      }),
    // Waiting for the person is kept outside the queue, so nothing else waits with it.
    signInWithGoogle: async ({ serverUrl }) => {
      const grant = await googleGrant(serverUrl)
      return exclusive(async () => {
        const before = settings.get<string>('cloudOwner')
        await client.signInWithGoogle(serverUrl, grant, deviceName())
        return signedIn(before)
      })
    },
    connectGoogle: async () => {
      if (!client.account) throw new CloudError('Sign in first.')
      const grant = await googleGrant(client.account.serverUrl)
      await client.request('POST', '/auth/google/link', grant)
      return state()
    },
    notifications: async () => inbox.view(),
    saveNotificationSettings: async (preferences) => {
      const view = inbox.configure(preferences)
      announce()
      return view
    },
    readNotifications: async () => {
      inbox.markRead()
      announce()
      return state()
    },
    sync: () => exclusive(synced),
    createWorkspace: ({ name }) =>
      exclusive(async () => {
        await client.request('POST', '/workspaces', { name })
        return synced()
      }),
    invite: async ({ workspaceId, email, role }) => {
      const made = await client.request<{
        token: string
        invitation: { expiresAt: string }
        // Servers before email invitations do not send it.
        emailSent?: boolean
      }>('POST', `${workspacePath(workspaceId)}/invitations`, { email, role })
      // The invitation took a seat.
      schedule(0)
      return {
        token: made.token,
        expiresAt: made.invitation.expiresAt,
        emailSent: made.emailSent ?? false,
      }
    },
    accept: ({ token }) =>
      exclusive(async () => {
        await client.request('POST', '/invitations/accept', { token })
        return synced()
      }),
    members: async ({ workspaceId }) => {
      const path = workspacePath(workspaceId)
      const members = await client.request<
        { userId: string; email: string; displayName: string; role: CloudWorkspace['role'] }[]
      >('GET', `${path}/members`)
      const owner = sync.workspaces().find((w) => w.id === workspaceId)?.role === 'owner'
      const invitations = owner
        ? await client.request<{ id: string; email: string; role: CloudWorkspace['role'] }[]>(
            'GET',
            `${path}/invitations`,
          )
        : []
      return {
        members: members.map((m) => ({
          userId: m.userId,
          email: m.email,
          name: m.displayName,
          role: m.role,
          self: m.userId === client.account?.userId,
        })),
        invitations: invitations.map(({ id, email, role }) => ({ id, email, role })),
      }
    },
    changeRole: async ({ workspaceId, userId, role }) => {
      await client.request('PUT', `${workspacePath(workspaceId)}/members/${userId}`, { role })
      return undefined
    },
    removeMember: ({ workspaceId, userId }) =>
      exclusive(async () => {
        await client.request('DELETE', `${workspacePath(workspaceId)}/members/${userId}`)
        return synced()
      }),
    revokeInvitation: async ({ workspaceId, invitationId }) => {
      await client.request('DELETE', `${workspacePath(workspaceId)}/invitations/${invitationId}`)
      schedule(0)
      return undefined
    },
    share: ({ workspaceId, kind, id }) =>
      exclusive(async () => {
        share(storage, workspaceId, kind, id)
        return synced()
      }),
    resolve: ({ workspaceId, itemId, choice }) =>
      exclusive(async () => {
        resolve(storage, workspaceId, itemId, choice)
        revision++
        return synced()
      }),
    monitorLimits: () => client.request('GET', '/monitoring/limits'),
    monitors: ({ workspaceId }) => client.request('GET', monitorPath(workspaceId)),
    saveMonitor: ({ workspaceId, monitorId, monitor }) =>
      monitorId
        ? client.request('PUT', monitorPath(workspaceId, monitorId), monitor)
        : client.request('POST', monitorPath(workspaceId), monitor),
    deleteMonitor: async ({ workspaceId, monitorId }) => {
      await client.request('DELETE', monitorPath(workspaceId, monitorId))
      return undefined
    },
    pauseMonitor: ({ workspaceId, monitorId, paused }) =>
      client.request(
        'POST',
        `${monitorPath(workspaceId, monitorId)}/${paused ? 'pause' : 'resume'}`,
        {},
      ),
    runMonitor: ({ workspaceId, monitorId }) =>
      client.request('POST', `${monitorPath(workspaceId, monitorId)}/runs`, {}),
    monitorRuns: ({ workspaceId, monitorId }) =>
      client.request('GET', `${monitorPath(workspaceId, monitorId)}/runs`),
    monitorRun: ({ workspaceId, monitorId, runId }) =>
      client.request('GET', `${monitorPath(workspaceId, monitorId)}/runs/${runId}`),
    monitorStats: ({ workspaceId, monitorId, days }) =>
      client.request('GET', `${monitorPath(workspaceId, monitorId)}/stats?days=${days}`),
    sharedItems: async ({ workspaceId }) =>
      sync.links().flatMap((link) => {
        if (link.workspaceId !== workspaceId) return []
        if (link.kind !== 'collection' && link.kind !== 'environment') return []
        const name = sync.get(link.itemId, link.kind)?.name
        return name ? [{ id: link.itemId, kind: link.kind, name }] : []
      }),
    versions: async ({ workspaceId, itemId }) => {
      const list = await client.request<
        {
          version: number
          name: string
          changedByName: string
          at: string
          deleted: boolean
          content: string
        }[]
      >('GET', `${workspacePath(workspaceId)}/items/${itemId}/versions`)
      return list.map(({ version, name, changedByName, at, deleted, content }) => ({
        version,
        name,
        by: changedByName,
        at,
        deleted,
        content,
      }))
    },
    restore: ({ workspaceId, itemId, version }) =>
      exclusive(async () => {
        const list = await client.request<{ version: number; name: string; content: string }[]>(
          'GET',
          `${workspacePath(workspaceId)}/items/${itemId}/versions`,
        )
        const found = list.find((v) => v.version === version)
        if (!found) throw new CloudError('That version is no longer kept.')
        restore(storage, workspaceId, itemId, found)
        revision++
        return synced()
      }),
    activity: async ({ workspaceId }) => {
      const list = await client.request<
        { at: string; action: string; userName: string; itemName: string | null }[]
      >('GET', `${workspacePath(workspaceId)}/activity`)
      return list.map(({ at, action, userName, itemName }) => ({
        at,
        action,
        by: userName,
        item: itemName,
      }))
    },
  }

  return {
    handlers,
    state,
    schedule,
    start() {
      connect()
      schedule(0)
    },
    dispose() {
      disconnect()
      clearTimeout(soon)
    },
  }
}

export type CloudService = ReturnType<typeof createCloudService>
