/** What each tab is doing with the engine: sending, or holding its last result. */
import type { ExecutionResult, Progress } from '@flitzer/contracts'
import { create } from 'zustand'
import { buildRequest } from '@/features/request/buildRequest'
import { useWorkspaceStore, type RequestDraft } from './workspace'

export type Execution =
  | { status: 'loading'; executionId: string; progress?: Progress }
  | { status: 'done'; executionId: string; result: ExecutionResult }
  /** Refused before anything was sent: an incomplete draft, or a rejected payload. */
  | { status: 'invalid'; executionId: string; message: string }

interface ExecutionState {
  byTab: Record<string, Execution>
  send: (draft: RequestDraft) => Promise<void>
  cancel: (tabId: string) => void
  progress: (progress: Progress) => void
}

const isOpen = (tabId: string) => useWorkspaceStore.getState().tabs.some((tab) => tab.id === tabId)

export const useExecutionStore = create<ExecutionState>()((set, get) => {
  const put = (tabId: string, execution: Execution) => {
    // A closed tab has nothing to report to.
    if (isOpen(tabId)) set((state) => ({ byTab: { ...state.byTab, [tabId]: execution } }))
  }

  return {
    byTab: {},
    send: async (draft) => {
      if (get().byTab[draft.id]?.status === 'loading') return
      const executionId = crypto.randomUUID()
      try {
        const request = buildRequest(draft, executionId)
        put(draft.id, { status: 'loading', executionId })
        const reply = await window.flitzer.http.execute(request)
        if (!reply.ok) throw new Error(reply.error.message)
        put(draft.id, { status: 'done', executionId, result: reply.data })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        put(draft.id, { status: 'invalid', executionId, message })
      }
    },
    cancel: (tabId) => {
      const current = get().byTab[tabId]
      if (current?.status === 'loading') void window.flitzer.http.cancel(current.executionId)
    },
    progress: (progress) =>
      set((state) => {
        const entry = Object.entries(state.byTab).find(
          ([, item]) => item.status === 'loading' && item.executionId === progress.executionId,
        )
        if (!entry) return state
        const [tabId, item] = entry
        return { byTab: { ...state.byTab, [tabId]: { ...item, progress } as Execution } }
      }),
  }
})

// Closing a tab abandons its request and drops its response.
useWorkspaceStore.subscribe(() => {
  const { byTab, cancel } = useExecutionStore.getState()
  const closed = Object.keys(byTab).filter((id) => !isOpen(id))
  if (closed.length === 0) return
  closed.forEach(cancel)
  useExecutionStore.setState({
    byTab: Object.fromEntries(Object.entries(byTab).filter(([id]) => isOpen(id))),
  })
})
