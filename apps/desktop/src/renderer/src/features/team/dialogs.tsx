/** The dialogs of team work: members, activity, sharing, history and disagreements. */
import type { CloudIssue, CloudResponse, CloudWorkspace } from '@flitzer/contracts'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { confirm, notify } from '@/features/dialogs/prompts'
import { applyCloudState, cloud, useCloud } from '@/store/cloud'
import { unwrap } from '@/store/library'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const when = (at: string) => new Date(at).toLocaleString()
const select = 'h-7 rounded-md border bg-surface px-1.5 text-xs'

/** Loads once, and again whenever `reload` is called. */
function useLoaded<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>()
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let current = true
    load().then(
      (loaded) => current && setValue(loaded),
      (failed) => current && setError(message(failed)),
    )
    return () => {
      current = false
    }
    // `load` is made anew on every render; `turn` says when to run it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn])
  return { value, error, reload: () => setTurn((n) => n + 1) }
}

const Note = ({ children }: { children: string }) => (
  <p className="text-xs leading-5 text-muted">{children}</p>
)

export function Members({ workspace, close }: { workspace: CloudWorkspace; close: () => void }) {
  const workspaceId = workspace.id
  const { value, error, reload } = useLoaded(() => unwrap(cloud().members({ workspaceId })))
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'editor' | 'viewer'>('editor')
  const [token, setToken] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [failed, setFailed] = useState('')
  const owner = workspace.role === 'owner'

  const run = async (action: () => Promise<void>) => {
    setFailed('')
    try {
      await action()
      reload()
    } catch (problem) {
      setFailed(message(problem))
    }
  }

  return (
    <Modal title={`Members of ${workspace.name}`} onClose={close}>
      <Note>At most 5 members, the owner included. A pending invitation holds a place.</Note>
      <ul aria-label="Members" className="space-y-1 text-xs">
        {value?.members.map((member) => (
          <li key={member.userId} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {member.name} <span className="text-muted">{member.email}</span>
            </span>
            {owner && member.role !== 'owner' ? (
              <>
                <select
                  aria-label={`Role of ${member.name}`}
                  className={select}
                  value={member.role}
                  onChange={(event) =>
                    void run(async () => {
                      await unwrap(
                        cloud().changeRole({
                          workspaceId,
                          userId: member.userId,
                          role: event.target.value as 'editor' | 'viewer',
                        }),
                      )
                    })
                  }
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
              </>
            ) : (
              <span className="text-muted capitalize">{member.role}</span>
            )}
            {member.role !== 'owner' && (owner || member.self) && (
              <Button
                variant="ghost"
                onClick={async () => {
                  const yes = await confirm({
                    title: member.self ? 'Leave the workspace?' : `Remove ${member.name}?`,
                    message:
                      'Synchronization stops. Copies already on their computer stay there as ordinary local data.',
                    confirmLabel: member.self ? 'Leave' : 'Remove',
                  })
                  if (!yes) return
                  await run(async () => {
                    applyCloudState(
                      await unwrap(cloud().removeMember({ workspaceId, userId: member.userId })),
                    )
                    if (member.self) close()
                  })
                }}
              >
                {member.self ? 'Leave' : 'Remove'}
              </Button>
            )}
          </li>
        ))}
        {value?.invitations.map((invitation) => (
          <li key={invitation.id} className="flex items-center gap-2 text-muted">
            <span className="min-w-0 flex-1 truncate">{invitation.email} (invited)</span>
            <Button
              variant="ghost"
              onClick={() =>
                void run(async () => {
                  await unwrap(
                    cloud().revokeInvitation({ workspaceId, invitationId: invitation.id }),
                  )
                })
              }
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
      {owner && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              const made = await unwrap(cloud().invite({ workspaceId, email, role }))
              setToken(made.token)
              setSentTo(made.emailSent ? email : '')
              setEmail('')
            })
          }}
        >
          <Input
            type="email"
            required
            aria-label="Email to invite"
            placeholder="teammate@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <select
            aria-label="Role"
            className={select}
            value={role}
            onChange={(event) => setRole(event.target.value as 'editor' | 'viewer')}
          >
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
          <Button type="submit" variant="primary">
            Invite
          </Button>
        </form>
      )}
      {token && (
        <div className="space-y-1 rounded-md border p-2">
          <Note>
            {`${
              sentTo
                ? `The code was emailed to ${sentTo}. Ask them to check spam too. A copy is below.`
                : 'No email was sent. Give this code to the person yourself.'
            } It is shown only now, and works only for an account with the invited address.`}
          </Note>
          <Input readOnly aria-label="Invitation code" value={token} />
        </div>
      )}
      {(error || failed) && <p className="text-xs text-danger">{error || failed}</p>}
    </Modal>
  )
}

export function Activity({ workspace, close }: { workspace: CloudWorkspace; close: () => void }) {
  const { value, error } = useLoaded(() => unwrap(cloud().activity({ workspaceId: workspace.id })))
  return (
    <Modal title={`Activity in ${workspace.name}`} onClose={close}>
      <ul aria-label="Activity" className="max-h-80 space-y-1 overflow-auto text-xs">
        {value?.map((entry, index) => (
          <li key={index} className="flex gap-2">
            <span className="min-w-0 flex-1 truncate">
              <b>{entry.by}</b> {entry.action.replace('.', ' ').replaceAll('_', ' ')}
              {entry.item && ` “${entry.item}”`}
            </span>
            <span className="shrink-0 text-muted">{when(entry.at)}</span>
          </li>
        ))}
      </ul>
      {value?.length === 0 && <Note>Nothing has happened yet.</Note>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </Modal>
  )
}

export function History(props: {
  workspaceId: string
  itemId: string
  name: string
  close: () => void
}) {
  const { workspaceId, itemId, close } = props
  const { value, error } = useLoaded(() => unwrap(cloud().versions({ workspaceId, itemId })))
  const [shown, setShown] = useState<CloudResponse<'versions'>[number]>()
  return (
    <Modal title={`Versions of ${props.name}`} onClose={close} className="w-[40rem]">
      <ul aria-label="Versions" className="max-h-52 space-y-1 overflow-auto text-xs">
        {value?.map((version, index) => (
          <li key={version.version} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              Version {version.version} by {version.by}
              {version.deleted && ' (deleted)'}
              <span className="text-muted"> · {when(version.at)}</span>
            </span>
            <Button variant="ghost" onClick={() => setShown(version)}>
              View
            </Button>
            {index > 0 && !version.deleted && (
              <Button
                onClick={async () => {
                  try {
                    applyCloudState(
                      await unwrap(
                        cloud().restore({ workspaceId, itemId, version: version.version }),
                      ),
                    )
                    close()
                  } catch (problem) {
                    notify('That did not work', message(problem))
                  }
                }}
              >
                Restore
              </Button>
            )}
          </li>
        ))}
      </ul>
      {shown && (
        <pre className="max-h-56 overflow-auto rounded-md border p-2 text-[11px]">
          {JSON.stringify({ name: shown.name, ...JSON.parse(shown.content) }, null, 2)}
        </pre>
      )}
      {value?.length === 0 && <Note>This has not been uploaded yet.</Note>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </Modal>
  )
}

const REFUSALS: Record<string, string> = {
  not_permitted: 'Your role does not allow changing this.',
  parent_missing: 'The folder it was in no longer exists.',
  too_many: 'The workspace is full.',
}

/** The fields of a copy as "path: value" lines. */
function fields(text: string): Map<string, string> {
  const found = new Map<string, string>()
  const walk = (value: unknown, path: string) => {
    if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        walk(inner, path ? `${path}.${key}` : key)
      }
    } else found.set(path, String(value))
  }
  walk(JSON.parse(text), '')
  return found
}

/** Only what differs, unless one side deleted the whole item. */
function differences(mine: string | null, theirs: string | null) {
  if (mine === null || theirs === null) return [mine, theirs]
  const [a, b] = [fields(mine), fields(theirs)]
  const changed = [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k))
  return [a, b].map((side) =>
    changed.length
      ? changed.map((path) => `${path}: ${side.get(path) ?? '(absent)'}`).join('\n')
      : 'The same content, in a different place.',
  )
}

export function Conflicts({ close }: { close: () => void }) {
  const issues = useCloud((state) => state.issues)
  const [failed, setFailed] = useState('')
  const settle = async (issue: CloudIssue, choice: 'mine' | 'theirs') => {
    setFailed('')
    try {
      applyCloudState(
        await unwrap(
          cloud().resolve({ workspaceId: issue.workspaceId, itemId: issue.itemId, choice }),
        ),
      )
    } catch (problem) {
      setFailed(message(problem))
    }
  }
  return (
    <Modal title="Changes to review" onClose={close} className="w-[48rem]">
      {issues.length === 0 && <Note>Nothing left to review.</Note>}
      {issues.map((issue) => (
        <section
          key={issue.itemId}
          aria-label={issue.name}
          className="space-y-2 rounded-md border p-2"
        >
          <h3 className="text-xs font-semibold">
            {issue.name} <span className="font-normal text-muted">({issue.kind})</span>
          </h3>
          <Note>
            {issue.type === 'conflict'
              ? 'You and a teammate both changed this. Choose which version to keep.'
              : (REFUSALS[issue.reason] ?? `The server did not accept it (${issue.reason}).`)}
          </Note>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['Yours', differences(issue.mine, issue.theirs)[0]],
                ['Theirs', differences(issue.mine, issue.theirs)[1]],
              ] as const
            ).map(([label, text]) => (
              <div key={label} className="min-w-0">
                <p className="text-[11px] font-semibold">{label}</p>
                <pre className="max-h-40 overflow-auto rounded-md border p-1.5 text-[11px] break-all whitespace-pre-wrap">
                  {text ?? 'Deleted'}
                </pre>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            {issue.type === 'conflict' && (
              <Button onClick={() => void settle(issue, 'mine')}>Keep mine</Button>
            )}
            <Button variant="primary" onClick={() => void settle(issue, 'theirs')}>
              {issue.type === 'conflict' ? 'Use theirs' : 'Discard my change'}
            </Button>
          </div>
        </section>
      ))}
      {failed && <p className="text-xs text-danger">{failed}</p>}
    </Modal>
  )
}

export function ShareDialog(props: {
  kind: 'collection' | 'environment'
  id: string
  name: string
  workspaces: CloudWorkspace[]
  close: () => void
}) {
  const { kind, id, name, workspaces: usable, close } = props
  return (
    <Modal title={`Share “${name}”`} onClose={close}>
      <Note>
        Members see it and, if their role allows, change it. Passwords, tokens and secret variable
        values are not uploaded. Anything typed into a body, script or description is.
      </Note>
      <div className="flex flex-col gap-1">
        {usable.map((workspace) => (
          <Button
            key={workspace.id}
            onClick={async () => {
              close()
              try {
                applyCloudState(
                  await unwrap(cloud().share({ workspaceId: workspace.id, kind, id })),
                )
              } catch (problem) {
                notify('That did not work', message(problem))
              }
            }}
          >
            {workspace.name}
          </Button>
        ))}
      </div>
    </Modal>
  )
}
