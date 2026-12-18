import type { TreeNodeRecord } from '@flitzer/contracts'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { pathTo, useLibrary } from '@/store/library'
import { moveNode } from './actions'
import { childrenOf, folderOptions } from './tree'

export function MoveDialog({ node, onClose }: { node: TreeNodeRecord; onClose: () => void }) {
  const nodes = useLibrary((state) => state.nodes)
  // Not into itself or anything inside it.
  const options = folderOptions(nodes).filter(
    (option) => !pathTo(nodes, option.id).some((item) => item.id === node.id),
  )
  const [parentId, setParentId] = useState(node.parentId ?? '')

  return (
    <Modal title={`Move “${node.name}”`} onClose={onClose}>
      <select
        aria-label="Destination"
        className="h-8 w-full rounded-md border bg-background px-2 text-xs"
        value={parentId}
        onChange={(event) => setParentId(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          onClick={() => {
            if (parentId !== node.parentId) {
              void moveNode(node.id, parentId, childrenOf(nodes, parentId).length)
            }
            onClose()
          }}
        >
          Move
        </Button>
      </div>
    </Modal>
  )
}
