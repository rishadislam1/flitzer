/** What the user can do with saved items. Failures are shown, never swallowed. */
import type { NodeKind, TreeNodeRecord } from '@flitzer/contracts'
import { confirm, notify, askName } from '@/features/dialogs/prompts'
import { useCloud } from '@/store/cloud'
import { openDialog } from '@/store/dialogs'
import { data, pathTo, unwrap, useLibrary } from '@/store/library'
import {
  createDraft,
  definitionOf,
  isDirty,
  snapshot,
  tabTitle,
  useWorkspaceStore,
  type RequestDraft,
} from '@/store/workspace'
import { SaveDialog } from './SaveDialog'
import { ExportDialog, ImportReport } from './TransferDialogs'

/** Runs a storage action and reports why it failed. */
export async function attempt(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    notify('That did not work', error instanceof Error ? error.message : String(error))
  }
}

/** Deleting something shared deletes it for everyone who shares it. */
function teamWarning(node: TreeNodeRecord): string {
  const top = pathTo(useLibrary.getState().nodes, node.id)[0]?.id ?? ''
  return useCloud.getState().shared[top]
    ? ' It is shared: it will be deleted for the whole team too.'
    : ''
}

const setNodes = (nodes: TreeNodeRecord[]) => useLibrary.setState({ nodes })

export function openRequest(id: string) {
  return attempt(async () => {
    const { tabs, selectTab, openDraft } = useWorkspaceStore.getState()
    const open = tabs.find((tab) => tab.savedId === id)
    if (open) return selectTab(open.id)
    const draft = createDraft(await unwrap(data().getRequest({ id })))
    openDraft({ ...draft, savedId: id, saved: snapshot(definitionOf(draft)) })
  })
}

export function createNode(kind: Exclude<NodeKind, 'request'>, parentId: string | null) {
  return attempt(async () => {
    const name = await askName(`New ${kind}`, '', 'Create')
    if (!name) return
    setNodes((await unwrap(data().createNode({ kind, parentId, name }))).nodes)
  })
}

/** Adds an empty request to a collection or folder and opens it. */
export function createRequest(parentId: string) {
  return attempt(async () => {
    const name = await askName('New request', 'New request', 'Create')
    if (!name) return
    const definition = definitionOf(createDraft())
    const made = await unwrap(data().createNode({ kind: 'request', parentId, name, definition }))
    setNodes(made.nodes)
    await openRequest(made.id)
  })
}

export function renameNode(node: TreeNodeRecord) {
  return attempt(async () => {
    const name = await askName(`Rename ${node.kind}`, node.name, 'Rename')
    if (name) setNodes((await unwrap(data().renameNode({ id: node.id, name }))).nodes)
  })
}

export function duplicateNode(id: string) {
  return attempt(async () => setNodes((await unwrap(data().duplicateNode({ id }))).nodes))
}

export function moveNode(id: string, parentId: string | null, index: number) {
  return attempt(async () =>
    setNodes((await unwrap(data().moveNode({ id, parentId, index }))).nodes),
  )
}

export function deleteNode(node: TreeNodeRecord) {
  return attempt(async () => {
    const inside = node.kind === 'request' ? '' : ' and everything inside it'
    const yes = await confirm({
      title: `Delete ${node.kind}?`,
      message: `“${node.name}”${inside} will be deleted.` + teamWarning(node),
      confirmLabel: 'Delete',
    })
    if (!yes) return
    const { nodes } = await unwrap(data().deleteNode({ id: node.id }))
    setNodes(nodes)
    // Open tabs keep their content, now as unsaved work.
    const kept = new Set(nodes.map((item) => item.id))
    useWorkspaceStore.setState(({ tabs }) => ({
      tabs: tabs.map((tab) =>
        tab.savedId && !kept.has(tab.savedId)
          ? { ...tab, savedId: undefined, saved: undefined }
          : tab,
      ),
    }))
  })
}

export function importCollection() {
  return attempt(async () => {
    const imported = await unwrap(data().importCollection(undefined))
    if (!imported) return
    setNodes(imported.nodes)
    const { format, warnings } = imported
    if (format !== 'flitzer' || warnings.length) {
      openDialog((close) => <ImportReport format={format} warnings={warnings} onClose={close} />)
    }
  })
}

export function exportCollection(node: TreeNodeRecord) {
  openDialog((close) => (
    <ExportDialog
      name={node.name}
      onClose={close}
      onExport={(format) => {
        close()
        void attempt(async () => {
          const result = await unwrap(data().exportCollection({ id: node.id, format }))
          if (!result) return
          const { removedSecrets, warnings } = result
          const notes = [...warnings]
          if (removedSecrets) {
            notes.unshift(
              `${removedSecrets} secret value(s) were left out of the file. Fill them in again after importing.`,
            )
          }
          if (notes.length) notify('Exported', notes.join(' '))
        })
      }}
    />
  ))
}

/** Marks a tab as matching what is stored. */
function markSaved(tabId: string, savedId: string, saved: string) {
  useWorkspaceStore.getState().updateTab(tabId, { savedId, saved })
}

/** Updates the saved request, or asks where to put a new one. */
export function saveRequest(draft: RequestDraft) {
  return attempt(async () => {
    const definition = definitionOf(draft)
    const existing = pathTo(useLibrary.getState().nodes, draft.savedId).at(-1)
    if (existing) {
      setNodes((await unwrap(data().saveRequest({ id: existing.id, definition }))).nodes)
      markSaved(draft.id, existing.id, snapshot(definition))
      return
    }
    openDialog((close) => (
      <SaveDialog
        suggestion={tabTitle(draft)}
        onClose={close}
        onSave={(name, destination) =>
          void attempt(async () => {
            let parentId = destination.id
            if (!parentId) {
              const collection = await unwrap(
                data().createNode({
                  kind: 'collection',
                  parentId: null,
                  name: destination.newCollection,
                }),
              )
              parentId = collection.id
              setNodes(collection.nodes)
            }
            const made = await unwrap(
              data().createNode({ kind: 'request', parentId, name, definition }),
            )
            setNodes(made.nodes)
            markSaved(draft.id, made.id, snapshot(definition))
            close()
          })
        }
      />
    ))
  })
}

/** Closing a tab asks first when it would lose something. */
export async function requestCloseTab(tabId: string): Promise<void> {
  const draft = useWorkspaceStore.getState().tabs.find((tab) => tab.id === tabId)
  if (!draft) return
  if (isDirty(draft)) {
    const yes = await confirm({
      title: 'Discard unsaved changes?',
      message: `“${tabTitle(draft)}” has changes that are not saved.`,
      confirmLabel: 'Discard',
    })
    if (!yes) return
  }
  useWorkspaceStore.getState().closeTab(tabId)
}
