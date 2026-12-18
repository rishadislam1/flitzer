/**
 * What teammates did, taken from each workspace's activity. The first look at a workspace only
 * marks the place, so joining one does not announce its whole past.
 */
import type { TeamNotification, TeamNotifications } from '@flitzer/contracts'
import type { Storage } from '@flitzer/storage'

export interface Activity {
  at: string
  action: string
  userId: string | null
  userName: string
  itemName: string | null
}

interface Stored {
  enabled: boolean
  desktop: boolean
  /** The newest activity already looked at, per account and workspace. */
  seen: Record<string, string>
  items: TeamNotification[]
}

const KEEP = 50

const PHRASES: Record<string, string> = {
  'invitation.accepted': 'joined',
  'member.left': 'left',
  'member.removed': 'removed a member',
  'member.role_changed': 'changed a member’s role',
  'workspace.ownership_transferred': 'transferred ownership',
}

function sentence({ action, userName, itemName }: Activity): string {
  const [kind = '', verb = ''] = action.split('.')
  const what =
    PHRASES[action] ??
    (itemName ? `${verb} the ${kind} “${itemName}”` : `${verb.replaceAll('_', ' ')} a ${kind}`)
  return `${userName} ${what}`
}

export function createNotifications(options: {
  storage: Storage
  show: (title: string, body: string) => void
}) {
  const { settings } = options.storage
  const stored = (): Stored =>
    settings.get<Stored>('notifications') ?? { enabled: true, desktop: true, seen: {}, items: [] }
  const save = (value: Stored) => settings.set('notifications', value)

  const view = (): TeamNotifications => {
    const { enabled, desktop, items } = stored()
    return { enabled, desktop, items }
  }

  return {
    view,
    enabled: () => stored().enabled,
    unread: () => stored().items.filter((item) => !item.read).length,
    configure({ enabled, desktop }: { enabled: boolean; desktop: boolean }): TeamNotifications {
      // Turned off and on again, it starts from now rather than reporting the gap.
      const value = stored()
      save({ ...value, enabled, desktop, seen: enabled ? value.seen : {} })
      return view()
    },
    markRead(): void {
      const value = stored()
      save({ ...value, items: value.items.map((item) => ({ ...item, read: true })) })
    },
    clear(): void {
      save({ ...stored(), seen: {}, items: [] })
    },
    /** `activity` is newest first. Returns how many are new. */
    add(account: string, workspace: { id: string; name: string }, activity: Activity[]): number {
      const value = stored()
      if (!value.enabled) return 0
      const key = `${account} ${workspace.id}`
      const since = value.seen[key]
      const newest = activity[0]?.at ?? new Date(0).toISOString()
      const fresh =
        since === undefined
          ? []
          : activity.filter(
              (entry) => Date.parse(entry.at) > Date.parse(since) && entry.userId !== account,
            )
      if (newest === since) return 0
      const items = fresh.map((entry) => ({
        id: `${workspace.id} ${entry.at} ${entry.action} ${entry.itemName ?? ''}`,
        at: entry.at,
        text: sentence(entry),
        workspace: workspace.name,
        read: false,
      }))
      save({
        ...value,
        seen: { ...value.seen, [key]: newest },
        items: [...items, ...value.items].slice(0, KEEP),
      })
      if (value.desktop && items.length) {
        options.show(
          workspace.name,
          items.length > 3 ? `${items.length} new changes` : items.map((i) => i.text).join('\n'),
        )
      }
      return items.length
    },
  }
}
