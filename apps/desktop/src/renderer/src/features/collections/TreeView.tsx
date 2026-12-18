import { ChevronRight, Folder } from 'lucide-react'
import { useState } from 'react'
import { METHOD_COLOR } from '@/features/request/method'
import { cn } from '@/lib/utils'
import type { HttpMethod } from '@/store/workspace'

export type TreeNode =
  | { id: string; type: 'folder'; name: string; children: TreeNode[] }
  | { id: string; type: 'request'; name: string; method: HttpMethod }

const ROW =
  'flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs hover:bg-elevated'

export function TreeView({ label, nodes }: { label: string; nodes: TreeNode[] }) {
  return (
    <ul aria-label={label} className="p-1.5">
      {nodes.map((node) => (
        <TreeItem key={node.id} node={node} />
      ))}
    </ul>
  )
}

function TreeItem({ node }: { node: TreeNode }) {
  const [open, setOpen] = useState(false)

  if (node.type === 'request') {
    return (
      <li className={cn(ROW, 'pl-6')}>
        <span className={cn('font-mono text-[10px] font-bold', METHOD_COLOR[node.method])}>
          {node.method}
        </span>
        <span className="truncate">{node.name}</span>
      </li>
    )
  }

  return (
    <li>
      <button type="button" aria-expanded={open} className={ROW} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        <Folder className="size-3.5 text-muted" />
        <span className="truncate">{node.name}</span>
      </button>
      {open && (
        <ul className="ml-3 border-l pl-1">
          {node.children.map((child) => (
            <TreeItem key={child.id} node={child} />
          ))}
        </ul>
      )}
    </li>
  )
}
