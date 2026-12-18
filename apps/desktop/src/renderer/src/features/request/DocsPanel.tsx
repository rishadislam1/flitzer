/** The request's description and saved example responses. */
import type { Example } from '@flitzer/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { KeyValueEditor } from './KeyValueEditor'

const newExample = (number: number): Example => ({
  id: crypto.randomUUID(),
  name: `Example ${number}`,
  status: 200,
  headers: [
    { id: crypto.randomUUID(), enabled: true, key: 'Content-Type', value: 'application/json' },
  ],
  body: '{}',
  delayMs: 0,
})

export function DocsPanel({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const examples = draft.examples ?? []
  const change = (next: Example[]) => updateTab(draft.id, { examples: next })

  return (
    <div className="space-y-3 p-3 text-xs">
      <label className="block space-y-1">
        <span className="text-muted">Description</span>
        <Textarea
          aria-label="Request description"
          rows={4}
          value={draft.description ?? ''}
          onChange={(event) => updateTab(draft.id, { description: event.target.value })}
        />
      </label>
      <div className="flex items-center justify-between">
        <h3 className="font-medium">Examples</h3>
        <Button
          variant="ghost"
          onClick={() => change([...examples, newExample(examples.length + 1)])}
        >
          <Plus />
          Add example
        </Button>
      </div>
      {examples.length === 0 && (
        <p className="leading-5 text-muted">
          No examples yet. Add one, or use “Save as example” on a response. The documentation shows
          them and the mock server answers with them.
        </p>
      )}
      {examples.map((example, index) => (
        <ExampleEditor
          key={example.id}
          index={index + 1}
          example={example}
          onChange={(next) => change(examples.map((item) => (item === example ? next : item)))}
          onRemove={() => change(examples.filter((item) => item !== example))}
        />
      ))}
    </div>
  )
}

const clamp = (text: string, high: number) => Math.min(high, Math.max(0, Number(text) || 0))

function ExampleEditor({
  index,
  example,
  onChange,
  onRemove,
}: {
  index: number
  example: Example
  onChange: (example: Example) => void
  onRemove: () => void
}) {
  const patch = (values: Partial<Example>) => onChange({ ...example, ...values })
  return (
    <details className="rounded-md border">
      <summary className="cursor-pointer px-2 py-1.5">
        <span className="font-mono">{example.status}</span> {example.name}
      </summary>
      <div className="space-y-2 border-t p-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-40 flex-1 space-y-1">
            <span className="text-muted">Name</span>
            <Input
              aria-label={`Example ${index} name`}
              value={example.name}
              onChange={(event) => patch({ name: event.target.value })}
            />
          </label>
          <label className="w-20 space-y-1">
            <span className="text-muted">Status</span>
            <Input
              aria-label={`Example ${index} status`}
              inputMode="numeric"
              defaultValue={example.status}
              // Half-typed numbers stay in the box; only a real status code is kept.
              onChange={(event) => {
                const status = Number(event.target.value)
                if (Number.isInteger(status) && status >= 100 && status <= 599) patch({ status })
              }}
              onBlur={(event) => (event.target.value = String(example.status))}
            />
          </label>
          <label className="w-24 space-y-1">
            <span className="text-muted">Delay (ms)</span>
            <Input
              aria-label={`Example ${index} delay`}
              inputMode="numeric"
              value={example.delayMs}
              onChange={(event) =>
                patch({ delayMs: Math.trunc(clamp(event.target.value, 30_000)) })
              }
            />
          </label>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove example ${index}`}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        </div>
        <label className="block space-y-1">
          <span className="text-muted">Matches query (optional, such as page=2)</span>
          <Input
            aria-label={`Example ${index} query`}
            className="font-mono text-xs"
            value={example.requestQuery ?? ''}
            onChange={(event) => patch({ requestQuery: event.target.value || undefined })}
          />
        </label>
        <KeyValueEditor
          label="response header"
          rows={example.headers}
          onChange={(headers) => patch({ headers })}
        />
        <label className="block space-y-1">
          <span className="text-muted">Response body</span>
          <Textarea
            aria-label={`Example ${index} body`}
            rows={6}
            value={example.body}
            onChange={(event) => patch({ body: event.target.value })}
          />
        </label>
      </div>
    </details>
  )
}
