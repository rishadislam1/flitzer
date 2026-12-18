import { LazyCodeEditor } from '@/components/editor/LazyCodeEditor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
          onChange={(next) => {
            set({ type: next })
            // GraphQL is sent with POST unless GET is chosen afterwards.
            if (next === 'graphql' && draft.method === 'GET')
              updateTab(draft.id, { method: 'POST' })
          }}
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
      {type === 'graphql' && <GraphqlEditor draft={draft} set={set} />}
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

function GraphqlEditor({
  draft,
  set,
}: {
  draft: RequestDraft
  set: (patch: Partial<RequestDraft['body']>) => void
}) {
  const { text, variables = '', operationName = '' } = draft.body
  const invalid =
    variables.trim() !== '' && !variables.includes('{{') && formatJson(variables) === undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 pt-2">
      <label className="flex items-center gap-2 px-3 text-xs">
        <span className="shrink-0 text-muted">Operation name (optional)</span>
        <Input
          className="h-7 max-w-60 font-mono text-xs"
          value={operationName}
          onChange={(event) => set({ operationName: event.target.value || undefined })}
        />
      </label>
      <p className="px-3 text-xs text-muted">Query or mutation</p>
      <div className="min-h-12 flex-[2]">
        <LazyCodeEditor
          label="GraphQL query"
          language="graphql"
          value={text}
          onChange={(next) => set({ text: next })}
        />
      </div>
      <p className="px-3 text-xs text-muted">
        Variables (JSON){invalid && <span className="text-danger"> · Invalid JSON</span>}
      </p>
      <div className="min-h-10 flex-1">
        <LazyCodeEditor
          label="GraphQL variables"
          language="json"
          value={variables}
          onChange={(next) => set({ variables: next || undefined })}
        />
      </div>
    </div>
  )
}
