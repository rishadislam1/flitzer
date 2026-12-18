import type { CloudResponse, IpcResult } from '@flitzer/contracts'
import {
  Activity,
  AlertTriangle,
  HeartPulse,
  LogOut,
  Plus,
  RefreshCw,
  Ticket,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { askName, notify } from '@/features/dialogs/prompts'
import { cn } from '@/lib/utils'
import { applyCloudState, cloud, DEFAULT_SERVER, useCloud } from '@/store/cloud'
import { GoogleButton } from './GoogleButton'
import { unwrap } from '@/store/library'
import { showActivity, showConflicts, showMembers, showMonitors } from './open'

/** Runs an action that answers with the new state, and reports why it failed. */
async function run(action: () => Promise<IpcResult<CloudResponse<'state'>>>): Promise<boolean> {
  try {
    applyCloudState(await unwrap(action()))
    return true
  } catch (error) {
    notify('That did not work', error instanceof Error ? error.message : String(error))
    return false
  }
}

function SignIn() {
  const message = useCloud((state) => state.message)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')

  return (
    <form
      aria-label="Account"
      className="space-y-2 p-3"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        await run(() =>
          creating
            ? cloud().register({ serverUrl, email, password, displayName })
            : cloud().signIn({ serverUrl, email, password }),
        )
        setBusy(false)
      }}
    >
      <p className="text-xs leading-5 text-muted">
        Optional. An account lets up to 5 people share collections and environments. Requests are
        always sent from your own computer. A sleeping server can take a minute to answer.
      </p>
      <Input
        required
        aria-label="Server address"
        value={serverUrl}
        onChange={(event) => setServerUrl(event.target.value)}
      />
      {creating && (
        <Input
          required
          aria-label="Your name"
          placeholder="Your name"
          maxLength={100}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
      )}
      <Input
        required
        type="email"
        aria-label="Email"
        placeholder="Email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <Input
        required
        type="password"
        aria-label="Password"
        placeholder={creating ? 'Password, 12 characters or more' : 'Password'}
        minLength={creating ? 12 : 1}
        maxLength={128}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <Button type="submit" variant="primary" className="w-full" disabled={busy}>
        {creating ? 'Create account' : 'Sign in'}
      </Button>
      <Button variant="ghost" className="w-full" onClick={() => setCreating(!creating)}>
        {creating ? 'I already have an account' : 'Create an account'}
      </Button>
      <GoogleButton serverUrl={serverUrl} />
      {message && <p className="text-xs text-danger">{message}</p>}
    </form>
  )
}

const STATUS = {
  signedOut: 'Signed out',
  idle: 'Up to date',
  syncing: 'Synchronizing…',
  offline: 'Offline. Changes are kept and sent later.',
  error: 'Synchronization problem',
} as const

export function TeamPanel() {
  const { account, status, message, lastSyncAt, live, workspaces, issues } = useCloud()
  if (!account) return <SignIn />

  return (
    <div className="space-y-2 p-2">
      <div className="px-1 text-xs">
        <p className="truncate font-semibold">{account.name}</p>
        <p className="truncate text-muted">{account.email}</p>
        <p
          role="status"
          className={cn('pt-1', status === 'error' ? 'text-danger' : 'text-muted')}
          title={lastSyncAt ? `Last synchronized ${new Date(lastSyncAt).toLocaleString()}` : ''}
        >
          <span
            aria-hidden
            className={cn(
              'mr-1.5 inline-block size-2 rounded-full',
              live ? 'bg-success' : 'bg-muted',
            )}
          />
          {STATUS[status]}
          {status === 'error' && `: ${message}`}
        </p>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button variant="ghost" onClick={() => void run(() => cloud().sync(undefined))}>
          <RefreshCw />
          Sync now
        </Button>
        <Button variant="ghost" onClick={() => void run(() => cloud().signOut(undefined))}>
          <LogOut />
          Sign out
        </Button>
      </div>
      {issues.length > 0 && (
        <Button className="w-full border-warning text-warning" onClick={showConflicts}>
          <AlertTriangle />
          Review {issues.length} {issues.length === 1 ? 'change' : 'changes'}
        </Button>
      )}
      <div className="flex flex-wrap gap-1 border-t pt-2">
        <Button
          variant="ghost"
          onClick={async () => {
            const name = await askName('New workspace', '', 'Create')
            if (name) await run(() => cloud().createWorkspace({ name }))
          }}
        >
          <Plus />
          New workspace
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            const token = await askName('Paste the invitation code', '', 'Join')
            if (token) await run(() => cloud().accept({ token }))
          }}
        >
          <Ticket />
          Join
        </Button>
      </div>
      <ul aria-label="Workspaces" className="space-y-1">
        {workspaces.map((workspace) => (
          <li key={workspace.id} className="flex items-center gap-1 rounded-md px-1 text-xs">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{workspace.name}</span>
              <span className="text-muted capitalize">
                {workspace.role} · {workspace.seatsUsed}/5
              </span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Members of ${workspace.name}`}
              onClick={() => showMembers(workspace)}
            >
              <Users />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Monitors of ${workspace.name}`}
              onClick={() => showMonitors(workspace)}
            >
              <HeartPulse />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Activity in ${workspace.name}`}
              onClick={() => showActivity(workspace)}
            >
              <Activity />
            </Button>
          </li>
        ))}
      </ul>
      {workspaces.length === 0 && (
        <p className="p-1 text-xs leading-5 text-muted">
          Create a workspace, then share a collection from its menu.
        </p>
      )}
    </div>
  )
}
