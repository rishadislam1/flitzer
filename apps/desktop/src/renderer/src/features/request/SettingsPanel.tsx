import { Input } from '@/components/ui/input'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'

const TOGGLES = [
  ['followRedirects', 'Follow redirects'],
  ['verifyTls', 'Verify TLS certificates'],
] as const

export function SettingsPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const set = (patch: Partial<RequestDraft['settings']>) =>
    updateTab(draft.id, { settings: { ...draft.settings, ...patch } })

  return (
    <div className="max-w-sm space-y-3 p-3 text-xs">
      <label className="block space-y-1 text-muted">
        Timeout (milliseconds)
        <Input
          type="number"
          min={0}
          step={1000}
          className="text-foreground"
          value={draft.settings.timeoutMs}
          onChange={(event) => set({ timeoutMs: Math.max(0, Number(event.target.value) || 0) })}
        />
      </label>
      {TOGGLES.map(([field, label]) => (
        <label key={field} className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-3.5 accent-accent"
            checked={draft.settings[field]}
            onChange={(event) => set({ [field]: event.target.checked })}
          />
          {label}
        </label>
      ))}
    </div>
  )
}
