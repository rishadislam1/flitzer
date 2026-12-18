import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { KeyValueRow } from '@/store/workspace'
import { FilePicker } from './FilePicker'

export function KeyValueEditor({
  label,
  rows,
  onChange,
  files = false,
}: {
  /** Singular noun, such as "header". */
  label: string
  rows: KeyValueRow[]
  onChange: (rows: KeyValueRow[]) => void
  /** Lets each row carry a file instead of text. */
  files?: boolean
}) {
  const update = (id: string, patch: Partial<KeyValueRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  const add = () =>
    onChange([...rows, { id: crypto.randomUUID(), enabled: true, key: '', value: '' }])

  return (
    <div className="space-y-1.5 p-3">
      {rows.length === 0 && <p className="text-xs text-muted">No {label}s yet.</p>}
      {rows.map((row, index) => (
        <div key={row.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-3.5 accent-accent"
            aria-label={`Enable ${label} ${index + 1}`}
            checked={row.enabled}
            onChange={(event) => update(row.id, { enabled: event.target.checked })}
          />
          <Input
            aria-label={`${label} ${index + 1} name`}
            placeholder="Name"
            className="font-mono text-xs"
            value={row.key}
            onChange={(event) => update(row.id, { key: event.target.value })}
          />
          {files && (
            <select
              aria-label={`${label} ${index + 1} type`}
              className="h-8 rounded-md border bg-background px-1.5 text-xs"
              value={row.kind ?? 'text'}
              onChange={(event) => update(row.id, { kind: event.target.value as 'text' | 'file' })}
            >
              <option value="text">Text</option>
              <option value="file">File</option>
            </select>
          )}
          {files && row.kind === 'file' ? (
            <FilePicker
              label={`Choose file for ${label} ${index + 1}`}
              file={row.file}
              onPick={(file) => update(row.id, { file })}
            />
          ) : (
            <Input
              aria-label={`${label} ${index + 1} value`}
              placeholder="Value"
              className="font-mono text-xs"
              value={row.value}
              onChange={(event) => update(row.id, { value: event.target.value })}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${label} ${index + 1}`}
            onClick={() => onChange(rows.filter((other) => other.id !== row.id))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button variant="ghost" onClick={add}>
        <Plus />
        Add {label}
      </Button>
    </div>
  )
}
