import type { TreeNodeRecord } from '@flitzer/contracts'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Braces,
  Copy,
  Download,
  Ellipsis,
  FilePlus,
  FolderInput,
  FolderPlus,
  Pencil,
  Play,
  Server,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { editCollectionVariables } from '@/features/variables/editors'
import { openDialog } from '@/store/dialogs'
import { useLibrary } from '@/store/library'
import { useRunner } from '@/store/runner'
import { useViews } from '@/store/views'
import {
  createNode,
  createRequest,
  deleteNode,
  duplicateNode,
  exportCollection,
  moveNode,
  renameNode,
} from './actions'
import { MoveDialog } from './MoveDialog'
import { childrenOf } from './tree'

export function NodeMenu({ node }: { node: TreeNodeRecord }) {
  const nodes = useLibrary((state) => state.nodes)
  const siblings = childrenOf(nodes, node.parentId)
  const index = siblings.findIndex((item) => item.id === node.id)
  const container = node.kind !== 'request'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for ${node.name}`}
          className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      {/* The chosen action opens a dialog, which must keep the focus. */}
      <DropdownMenuContent onCloseAutoFocus={(event) => event.preventDefault()}>
        {container && (
          <>
            <DropdownMenuItem onSelect={() => useRunner.getState().open(node.id)}>
              <Play />
              Run
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => useViews.getState().open('docs', node.id)}>
              <BookOpen />
              Documentation
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void createRequest(node.id)}>
              <FilePlus />
              New request
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void createNode('folder', node.id)}>
              <FolderPlus />
              New folder
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onSelect={() => void renameNode(node)}>
          <Pencil />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void duplicateNode(node.id)}>
          <Copy />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={index <= 0}
          onSelect={() => void moveNode(node.id, node.parentId, index - 1)}
        >
          <ArrowUp />
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={index >= siblings.length - 1}
          onSelect={() => void moveNode(node.id, node.parentId, index + 1)}
        >
          <ArrowDown />
          Move down
        </DropdownMenuItem>
        {node.kind !== 'collection' && (
          <DropdownMenuItem
            onSelect={() => openDialog((close) => <MoveDialog node={node} onClose={close} />)}
          >
            <FolderInput />
            Move to…
          </DropdownMenuItem>
        )}
        {node.kind === 'collection' && (
          <>
            <DropdownMenuItem onSelect={() => void editCollectionVariables(node)}>
              <Braces />
              Variables
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => useViews.getState().open('mock', node.id)}>
              <Server />
              Mock server
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => exportCollection(node)}>
              <Download />
              Export
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem className="text-danger" onSelect={() => void deleteNode(node)}>
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
