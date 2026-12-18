import { Textarea } from '@/components/ui/input'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'

const FIELDS = [
  ['preRequest', 'Pre-request script'],
  ['postResponse', 'Post-response script'],
] as const

export function ScriptsPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <p className="text-xs text-muted">Scripts are not run yet.</p>
      {FIELDS.map(([field, label]) => (
        <label key={field} className="flex min-h-24 flex-1 flex-col gap-1 text-xs text-muted">
          {label}
          <Textarea
            className="flex-1 text-foreground"
            value={draft.scripts[field]}
            onChange={(event) =>
              updateTab(draft.id, { scripts: { ...draft.scripts, [field]: event.target.value } })
            }
          />
        </label>
      ))}
    </div>
  )
}
