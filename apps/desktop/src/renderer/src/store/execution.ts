/** What each tab is doing with the engine: sending, or holding its last result. */
import type { ExecutionResult, Progress, ScriptLog, TestResult } from '@flitzer/contracts'
import { create } from 'zustand'
import { executeStep, type StepOutcome } from '@/features/testing/pipeline'
import { data, unwrap, useLibrary } from './library'
import { abort, loadSession, persistChanges, rootOf, scriptsAllowed, stepDeps } from './testing'
import { definitionOf, tabTitle, useWorkspaceStore, type RequestDraft } from './workspace'

/** What the request's scripts reported. */
export interface ScriptReport {
  tests: TestResult[]
  logs: ScriptLog[]
  error: string | null
}

export type Execution = (
  | { status: 'loading'; executionId: string; progress?: Progress }
  | { status: 'done'; executionId: string; result: ExecutionResult }
  /** Refused before anything was sent: an incomplete draft, or a rejected payload. */
  | { status: 'invalid'; executionId: string; message: string }
) & { scripts?: ScriptReport }

interface ExecutionState {
  byTab: Record<string, Execution>
  send: (draft: RequestDraft) => Promise<void>
  cancel: (tabId: string) => void
  progress: (progress: Progress) => void
}

/** The draft is recorded as typed, so variables stay variables. */
async function record(draft: RequestDraft, result: ExecutionResult) {
  const response = result.status === 'completed' ? result.response : undefined
  await unwrap(
    data().addHistory({
      nodeId: draft.savedId ?? null,
      definition: definitionOf(draft),
      status: response?.status ?? null,
      errorCode: result.status === 'failed' ? result.error.code : null,
      durationMs: response?.timings.totalMs ?? null,
      sizeBytes: response?.body.sizeBytes ?? null,
    }),
  )
  useLibrary.setState((state) => ({ historyVersion: state.historyVersion + 1 }))
}

function finished(executionId: string, outcome: StepOutcome): Execution {
  const { tests, logs, scriptError: error } = outcome
  const scripts = tests.length || logs.length || error ? { tests, logs, error } : undefined
  return outcome.result
    ? { status: 'done', executionId, result: outcome.result, scripts }
    : { status: 'invalid', executionId, message: outcome.invalid ?? 'Nothing was sent', scripts }
}

const isOpen = (tabId: string) => useWorkspaceStore.getState().tabs.some((tab) => tab.id === tabId)

export const useExecutionStore = create<ExecutionState>()((set, get) => {
  const put = (tabId: string, execution: Execution) => {
    // A closed tab has nothing to report to.
    if (isOpen(tabId)) set((state) => ({ byTab: { ...state.byTab, [tabId]: execution } }))
  }

  // Aborted sends, so the steps that follow are skipped.
  const cancelled = new Set<string>()

  return {
    byTab: {},
    send: async (draft) => {
      if (get().byTab[draft.id]?.status === 'loading') return
      const executionId = crypto.randomUUID()
      // Set at once, so a second press cannot send twice while variables load.
      put(draft.id, { status: 'loading', executionId })
      try {
        const collectionId = rootOf(draft.savedId ?? draft.sourceId)?.id
        const hasScripts = Object.values(draft.scripts).some((script) => script.trim())
        const session = await loadSession(collectionId)
        const outcome = await executeStep(stepDeps, {
          draft,
          executionId,
          session,
          info: { requestName: tabTitle(draft), iteration: 0, iterationCount: 1 },
          runScripts: hasScripts && (await scriptsAllowed(collectionId)),
          isCancelled: () => cancelled.has(executionId),
        })
        const warning = await persistChanges(outcome.changes, collectionId).catch(
          (error) => `Variables were not saved: ${String(error)}`,
        )
        if (warning) outcome.logs.push({ level: 'warn', message: warning })
        put(draft.id, finished(executionId, outcome))
        // A history that cannot be written must not hide the response.
        if (outcome.result) {
          await record(draft, outcome.result).catch((error) =>
            console.warn('History not saved', error),
          )
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        put(draft.id, { status: 'invalid', executionId, message })
      } finally {
        cancelled.delete(executionId)
      }
    },
    cancel: (tabId) => {
      const current = get().byTab[tabId]
      if (current?.status !== 'loading') return
      cancelled.add(current.executionId)
      abort(current.executionId)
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
