import { useState } from 'react'
import { LazyCodeEditor } from '@/components/editor/LazyCodeEditor'
import { Button } from '@/components/ui/button'
import { writeTestsWithAi } from '@/features/developer/ai'
import { SNIPPETS } from '@/features/testing/snippets'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { Choice } from './Choice'

const FIELDS = { preRequest: 'Pre-request', postResponse: 'Post-response' }

type Field = keyof typeof FIELDS

export function ScriptsPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const [field, setField] = useState<Field>(
    draft.scripts.preRequest && !draft.scripts.postResponse ? 'preRequest' : 'postResponse',
  )
  const write = (script: string) =>
    updateTab(draft.id, { scripts: { ...draft.scripts, [field]: script } })
  const insert = (snippet: string) => {
    const current = draft.scripts[field].trimEnd()
    write(current ? `${current}\n\n${snippet}\n` : `${snippet}\n`)
  }

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <Choice name="script" label="Script" options={FIELDS} value={field} onChange={setField} />
      <div className="flex min-h-0 flex-1 gap-2">
        <div className="min-w-0 flex-1 overflow-hidden rounded-md border">
          <LazyCodeEditor
            key={field}
            language="javascript"
            label={field === 'preRequest' ? 'Pre-request script' : 'Post-response script'}
            value={draft.scripts[field]}
            onChange={write}
          />
        </div>
        <aside aria-label="Snippets" className="w-40 shrink-0 overflow-auto">
          <p className="px-2 pb-1 text-[11px] text-muted">Snippets</p>
          {field === 'postResponse' && (
            <Button
              variant="ghost"
              className="w-full justify-start"
              onClick={() => writeTestsWithAi(draft.id)}
            >
              Write tests with AI
            </Button>
          )}
          {SNIPPETS[field].map(([label, code]) => (
            <Button
              key={label}
              variant="ghost"
              className="w-full justify-start text-left whitespace-normal"
              onClick={() => insert(code)}
            >
              {label}
            </Button>
          ))}
        </aside>
      </div>
    </div>
  )
}
