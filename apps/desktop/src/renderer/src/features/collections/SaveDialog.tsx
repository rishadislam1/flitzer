import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useLibrary } from '@/store/library'
import { folderOptions } from './tree'

export function SaveDialog({
  suggestion,
  onSave,
  onClose,
}: {
  suggestion: string
  onSave: (name: string, destination: { id: string | null; newCollection: string }) => void
  onClose: () => void
}) {
  const nodes = useLibrary((state) => state.nodes)
  const options = folderOptions(nodes)
  const [name, setName] = useState(suggestion.slice(0, 200))
  const [parentId, setParentId] = useState(options[0]?.id ?? '')
  const [newCollection, setNewCollection] = useState('My collection')
  const ready = name.trim() && (parentId || newCollection.trim())

  return (
    <Modal title="Save request" onClose={onClose}>
      <form
        className="space-y-3 text-xs"
        onSubmit={(event) => {
          event.preventDefault()
          if (ready) {
            onSave(name.trim(), { id: parentId || null, newCollection: newCollection.trim() })
          }
        }}
      >
        <label className="block space-y-1 text-muted">
          Request name
          <Input
            autoFocus
            className="text-foreground"
            value={name}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="block space-y-1 text-muted">
          Save in
          <select
            className="h-8 w-full rounded-md border bg-background px-2 text-foreground"
            value={parentId}
            onChange={(event) => setParentId(event.target.value)}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
            <option value="">A new collection…</option>
          </select>
        </label>
        {!parentId && (
          <label className="block space-y-1 text-muted">
            Collection name
            <Input
              className="text-foreground"
              value={newCollection}
              onChange={(event) => setNewCollection(event.target.value)}
            />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}
