/** Saved data as the interface sees it: the collection tree, environments and variables. */
import type {
  DataResponse,
  Environment,
  IpcResult,
  TreeNodeRecord,
  Variable,
} from '@flitzer/contracts'
import { create } from 'zustand'

interface LibraryState {
  status: 'loading' | 'ready' | 'error'
  message: string
  nodes: TreeNodeRecord[]
  environments: Environment[]
  globals: Variable[]
  activeEnvironmentId: string | null
  /** Bumped when the history changes, so an open list refreshes. */
  historyVersion: number
}

export const useLibrary = create<LibraryState>()(() => ({
  status: 'loading',
  message: '',
  nodes: [],
  environments: [],
  globals: [],
  activeEnvironmentId: null,
  historyVersion: 0,
}))

/** The data of a reply, or an error carrying its message. */
export async function unwrap<T>(reply: Promise<IpcResult<T>>): Promise<T> {
  const result = await reply
  if (!result.ok) throw new Error(result.error.message)
  return result.data
}

export const data = () => window.flitzer.data

export async function loadLibrary(): Promise<void> {
  try {
    const loaded: DataResponse<'load'> = await unwrap(data().load(undefined))
    const active = await unwrap(data().getSetting({ key: 'activeEnvironment' }))
    useLibrary.setState({ ...loaded, activeEnvironmentId: active, status: 'ready', message: '' })
  } catch (error) {
    useLibrary.setState({
      status: 'error',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}

export function setActiveEnvironment(id: string | null): void {
  useLibrary.setState({ activeEnvironmentId: id })
  void data().setSetting({ key: 'activeEnvironment', value: id })
}

export const activeEnvironment = (state: LibraryState) =>
  state.environments.find((environment) => environment.id === state.activeEnvironmentId)

/** A node and the nodes above it, outermost first. */
export function pathTo(nodes: TreeNodeRecord[], id: string | undefined): TreeNodeRecord[] {
  const node = nodes.find((item) => item.id === id)
  if (!node) return []
  return [...pathTo(nodes, node.parentId ?? undefined), node]
}
