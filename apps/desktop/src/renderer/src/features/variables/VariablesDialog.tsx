import type { Variable } from '@flitzer/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { confirm } from '@/features/dialogs/prompts'

const empty = (): Variable => ({
  id: crypto.randomUUID(),
  enabled: true,
  key: '',
  value: '',
  secret: false,
})

export function VariablesDialog({
  title,
  name,
  variables,
  onSave,
  onDelete,
  onClose,
}: {
  title: string
  /** Given for things that can be renamed, such as an environment. */
  name?: string
  variables: Variable[]
  onSave: (variables: Variable[], name: string) => Promise<void>
  onDelete?: () => Promise<void>
  onClose: () => void
}) {
  const [rows, setRows] = useState(variables)
  const [label, setLabel] = useState(name ?? '')
  const changed = JSON.stringify(rows) !== JSON.stringify(variables) || label !== (name ?? '')

  const update = (id: string, patch: Partial<Variable>) =>
    setRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))

  const close = async () => {
    const discard =
      !changed ||
      (await confirm({
        title: 'Discard changes?',
        message: 'The changes to these variables are not saved.',
        confirmLabel: 'Discard',
      }))
    if (discard) onClose()
  }

  const names = rows.filter((row) => row.enabled && row.key.trim()).map((row) => row.key.trim())
  const duplicate = names.find((key, index) => names.indexOf(key) !== index)
  const invalid = names.find((key) => /[{}]/.test(key))

  return (
    <Modal title={title} onClose={() => void close()} className="w-[44rem]">
      <form
        className="space-y-3 text-xs"
        onSubmit={(event) => {
          event.preventDefault()
          void onSave(rows, label.trim())
        }}
      >
        {name !== undefined && (
          <Input
            aria-label="Name"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        )}
        <p className="text-muted">
          Use a variable as <code>{'{{name}}'}</code> in the URL, parameters, headers, authorization
          or body. Values are stored encrypted; secret ones are also hidden and left out of exports.
        </p>
        <div className="space-y-1.5">
          {rows.map((row, index) => (
            <div key={row.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-3.5 accent-accent"
                aria-label={`Enable variable ${index + 1}`}
                checked={row.enabled}
                onChange={(event) => update(row.id, { enabled: event.target.checked })}
              />
              <Input
                aria-label={`variable ${index + 1} name`}
                placeholder="Name"
                className="font-mono"
                value={row.key}
                onChange={(event) => update(row.id, { key: event.target.value })}
              />
              <Input
                aria-label={`variable ${index + 1} value`}
                placeholder="Value"
                type={row.secret ? 'password' : 'text'}
                autoComplete="off"
                className="font-mono"
                value={row.value}
                onChange={(event) => update(row.id, { value: event.target.value })}
              />
              <label className="flex items-center gap-1 text-muted">
                <input
                  type="checkbox"
                  className="size-3.5 accent-accent"
                  aria-label={`variable ${index + 1} is secret`}
                  checked={row.secret}
                  onChange={(event) => update(row.id, { secret: event.target.checked })}
                />
                Secret
              </label>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove variable ${index + 1}`}
                onClick={() => setRows(rows.filter((other) => other.id !== row.id))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button variant="ghost" onClick={() => setRows([...rows, empty()])}>
            <Plus />
            Add variable
          </Button>
        </div>
        {duplicate && (
          <p className="text-method-post">“{duplicate}” is defined twice; the last one wins.</p>
        )}
        {invalid && <p className="text-danger">A name cannot contain braces.</p>}
        <div className="flex items-center justify-between gap-2">
          <div>
            {onDelete && (
              <Button className="text-danger" onClick={() => void onDelete()}>
                Delete
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button onClick={() => void close()}>Cancel</Button>
            <Button
              type="submit"
              variant="primary"
              disabled={Boolean(invalid) || (name !== undefined && !label.trim())}
            >
              Save
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
