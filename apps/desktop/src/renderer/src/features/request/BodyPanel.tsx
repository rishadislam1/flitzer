import { Textarea } from '@/components/ui/input'
import { BODY_TYPES, useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { Choice } from './Choice'
import { KeyValueEditor } from './KeyValueEditor'

export function BodyPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const set = (patch: Partial<RequestDraft['body']>) =>
    updateTab(draft.id, { body: { ...draft.body, ...patch } })
  const { type } = draft.body

  return (
    <div className="flex h-full flex-col">
      <div className="px-3 pt-3">
        <Choice
          name={`body-${draft.id}`}
          label="Body type"
          options={BODY_TYPES}
          value={type}
          onChange={(next) => set({ type: next })}
        />
      </div>
      {type === 'none' && <p className="p-3 text-xs text-muted">This request has no body.</p>}
      {type === 'urlencoded' && (
        <KeyValueEditor
          label="field"
          rows={draft.body.fields}
          onChange={(fields) => set({ fields })}
        />
      )}
      {type !== 'none' && type !== 'urlencoded' && (
        <div className="min-h-24 flex-1 p-3">
          <Textarea
            aria-label="Request body"
            className="h-full"
            value={draft.body.text}
            onChange={(event) => set({ text: event.target.value })}
          />
        </div>
      )}
    </div>
  )
}
