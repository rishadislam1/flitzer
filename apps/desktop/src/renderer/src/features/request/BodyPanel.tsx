import { LazyCodeEditor } from '@/components/editor/LazyCodeEditor'
import { Button } from '@/components/ui/button'
import { formatJson } from '@/features/response/json'
import { BODY_TYPES, useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { Choice } from './Choice'
import { FilePicker } from './FilePicker'
import { KeyValueEditor } from './KeyValueEditor'

const LANGUAGES = { json: 'json', xml: 'xml', text: 'plaintext' } as const

export function BodyPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  // Read the latest body: a file dialog can resolve after other edits.
  const set = (patch: Partial<RequestDraft['body']>) => {
    const latest = useWorkspaceStore.getState().tabs.find((tab) => tab.id === draft.id)
    if (latest) updateTab(draft.id, { body: { ...latest.body, ...patch } })
  }
  const { type, text } = draft.body
  const formatted = type === 'json' ? formatJson(text) : undefined

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
        <Choice
          name={`body-${draft.id}`}
          label="Body type"
          options={BODY_TYPES}
          value={type}
          onChange={(next) => set({ type: next })}
        />
        {type === 'json' && text.trim() !== '' && (
          <div className="flex items-center gap-2 text-xs">
            {formatted === undefined && <span className="text-danger">Invalid JSON</span>}
            <Button disabled={formatted === undefined} onClick={() => set({ text: formatted! })}>
              Format
            </Button>
          </div>
        )}
      </div>
      {type === 'none' && <p className="p-3 text-xs text-muted">This request has no body.</p>}
      {type === 'urlencoded' && (
        <KeyValueEditor
          label="field"
          rows={draft.body.fields}
          onChange={(fields) => set({ fields })}
        />
      )}
      {type === 'formdata' && (
        <KeyValueEditor
          label="field"
          rows={draft.body.parts}
          onChange={(parts) => set({ parts })}
          files
        />
      )}
      {type === 'binary' && (
        <div className="space-y-2 p-3">
          <FilePicker
            label="Choose body file"
            file={draft.body.file}
            onPick={(file) => set({ file })}
          />
          <p className="text-xs text-muted">The file is sent as the whole request body.</p>
        </div>
      )}
      {(type === 'json' || type === 'xml' || type === 'text') && (
        <div className="min-h-24 flex-1 pt-3">
          <LazyCodeEditor
            label="Request body"
            language={LANGUAGES[type]}
            value={text}
            onChange={(next) => set({ text: next })}
          />
        </div>
      )}
    </div>
  )
}
