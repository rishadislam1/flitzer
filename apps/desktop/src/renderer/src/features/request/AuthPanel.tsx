import { Input } from '@/components/ui/input'
import { AUTH_TYPES, useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { Choice } from './Choice'

type Field = Exclude<keyof RequestDraft['auth'], 'type' | 'keyIn'>

const FIELDS: Record<RequestDraft['auth']['type'], [Field, string, boolean][]> = {
  none: [],
  bearer: [['token', 'Token', true]],
  basic: [
    ['username', 'Username', false],
    ['password', 'Password', true],
  ],
  apikey: [
    ['keyName', 'Key name', false],
    ['keyValue', 'Key value', true],
  ],
}

export function AuthPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const set = (patch: Partial<RequestDraft['auth']>) =>
    updateTab(draft.id, { auth: { ...draft.auth, ...patch } })

  return (
    <div className="max-w-lg space-y-3 p-3">
      <Choice
        name={`auth-${draft.id}`}
        label="Authorization type"
        options={AUTH_TYPES}
        value={draft.auth.type}
        onChange={(type) => set({ type })}
      />
      {FIELDS[draft.auth.type].map(([field, label, secret]) => (
        <label key={field} className="block space-y-1 text-xs text-muted">
          {label}
          <Input
            type={secret ? 'password' : 'text'}
            autoComplete="off"
            className="font-mono text-foreground"
            value={draft.auth[field]}
            onChange={(event) => set({ [field]: event.target.value })}
          />
        </label>
      ))}
      {draft.auth.type === 'apikey' && (
        <Choice
          name={`key-in-${draft.id}`}
          label="Send the key in"
          options={{ header: 'Header', query: 'Query parameter' }}
          value={draft.auth.keyIn}
          onChange={(keyIn) => set({ keyIn })}
        />
      )}
      {draft.auth.type === 'none' && (
        <p className="text-xs text-muted">This request is sent without authorization.</p>
      )}
    </div>
  )
}
