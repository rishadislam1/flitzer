/** Invite a teammate, see what the team did, and open the settings. */
import type { TeamNotification } from '@flitzer/contracts'
import { Bell, Settings, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { notify } from '@/features/dialogs/prompts'
import { showSettings } from '@/features/settings/open'
import { showMembers } from '@/features/team/open'
import { applyCloudState, cloud, useCloud } from '@/store/cloud'
import { unwrap } from '@/store/library'
import { useUiStore } from '@/store/ui'

function openTeamView() {
  const { sidebarView, sidebarOpen, showSidebar } = useUiStore.getState()
  if (sidebarView !== 'team' || !sidebarOpen) showSidebar('team')
}

function Invite() {
  const account = useCloud((state) => state.account)
  const workspaces = useCloud((state) => state.workspaces)
  // Only an owner can invite.
  const owned = workspaces.filter((workspace) => workspace.role === 'owner')
  const button = (onClick?: () => void) => (
    <Button onClick={onClick} aria-label="Invite to team">
      <UserPlus />
      Invite
    </Button>
  )

  if (owned.length > 1) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{button()}</DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {owned.map((workspace) => (
            <DropdownMenuItem key={workspace.id} onSelect={() => showMembers(workspace)}>
              {workspace.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return button(() => {
    if (owned[0]) return showMembers(owned[0])
    openTeamView()
    notify(
      account ? 'Create a workspace first' : 'Sign in first',
      account
        ? 'Invitations are to a workspace you own. Create one in the Team view.'
        : 'Invitations need an account. Sign in or create one in the Team view.',
    )
  })
}

function Notifications() {
  const unread = useCloud((state) => state.unread)
  const [items, setItems] = useState<TeamNotification[]>([])

  return (
    <DropdownMenu
      onOpenChange={async (open) => {
        if (!open) return
        setItems((await unwrap(cloud().notifications(undefined))).items)
        applyCloudState(await unwrap(cloud().readNotifications(undefined)))
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-accent px-1 text-[10px] leading-4 text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-80 overflow-auto">
        {items.length === 0 && (
          <p className="p-2 text-xs text-muted">Nothing from your team yet.</p>
        )}
        {items.map((item) => (
          <DropdownMenuItem key={item.id} onSelect={openTeamView}>
            <span className="block text-xs">
              <span className={item.read ? '' : 'font-semibold'}>{item.text}</span>
              <span className="block text-muted">
                {item.workspace} · {new Date(item.at).toLocaleString()}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => showSettings('notifications')}>
          Notification settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function HeaderActions() {
  return (
    <>
      <Invite />
      <Notifications />
      <Button variant="ghost" size="icon" aria-label="Settings" onClick={() => showSettings()}>
        <Settings />
      </Button>
    </>
  )
}
