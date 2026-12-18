/** Opens the dialogs of team work. */
import type { CloudWorkspace } from '@flitzer/contracts'
import { notify } from '@/features/dialogs/prompts'
import { useCloud } from '@/store/cloud'
import { openDialog } from '@/store/dialogs'
import { Activity, Conflicts, History, Members, ShareDialog } from './dialogs'
import { Monitors } from './monitors'

export const showMembers = (workspace: CloudWorkspace) =>
  openDialog((close) => <Members workspace={workspace} close={close} />)

export const showMonitors = (workspace: CloudWorkspace) =>
  openDialog((close) => <Monitors workspace={workspace} close={close} />)

export const showActivity = (workspace: CloudWorkspace) =>
  openDialog((close) => <Activity workspace={workspace} close={close} />)

export const showConflicts = () => openDialog((close) => <Conflicts close={close} />)

export const showHistory = (workspaceId: string, itemId: string, name: string) =>
  openDialog((close) => (
    <History workspaceId={workspaceId} itemId={itemId} name={name} close={close} />
  ))

export function shareWithTeam(kind: 'collection' | 'environment', id: string, name: string) {
  const usable = useCloud
    .getState()
    .workspaces.filter((w) =>
      kind === 'environment' ? w.canEditEnvironments : w.canEditCollections,
    )
  if (usable.length === 0) {
    notify('No workspace to share with', 'Create a workspace in the Team view, or ask to edit one.')
    return
  }
  openDialog((close) => (
    <ShareDialog kind={kind} id={id} name={name} workspaces={usable} close={close} />
  ))
}
