/** The collection runner: what is open, what is running and what came out. */
import { create } from 'zustand'
import type { DataRow } from '@/features/testing/dataFile'
import { runCollection, type RunControl, type RunItem } from '@/features/testing/runner'
import type { RunReport } from '@/features/testing/report'
import { data, pathTo, unwrap, useLibrary } from './library'
import { abort, loadSession, persistChanges, rootOf, scriptsAllowed, stepDeps } from './testing'
import { createDraft, useWorkspaceStore } from './workspace'

export interface RunSettings {
  iterations: number
  delayMs: number
  stopOnFailure: boolean
  keepVariables: boolean
  data: DataRow[]
}

interface RunnerState {
  /** The collection or folder being run; null when the runner is closed. */
  targetId: string | null
  running: boolean
  stopping: boolean
  error: string | null
  report: RunReport | null
  /** How many requests the current run will send if nothing stops it. */
  total: number
  open: (nodeId: string) => void
  close: () => void
  start: (nodeIds: string[], settings: RunSettings) => Promise<void>
  stop: () => void
  cancel: () => void
}

let control: RunControl = { stop: false, cancelled: false, executionId: null }
let wake: (() => void) | undefined

/** A delay that stopping or cancelling cuts short. */
const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    wake = () => {
      clearTimeout(timer)
      resolve()
    }
  })

export const useRunner = create<RunnerState>()((set, get) => ({
  targetId: null,
  running: false,
  stopping: false,
  error: null,
  report: null,
  total: 0,
  open: (targetId) => {
    if (get().running || get().targetId === targetId) return
    set({ targetId, report: null, error: null, total: 0 })
  },
  close: () => {
    get().cancel()
    set({ targetId: null })
  },
  start: async (nodeIds, settings) => {
    const { targetId, running } = get()
    if (running || !targetId) return
    control = { stop: false, cancelled: false, executionId: null }
    const run = control
    set({ running: true, stopping: false, error: null, report: null })
    const startedAt = new Date()
    const nodes = useLibrary.getState().nodes
    const results: RunReport['results'] = []
    const report = (end: RunReport['end']): RunReport => ({
      name: pathTo(nodes, targetId)
        .map((node) => node.name)
        .join(' / '),
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      end,
      results: [...results],
    })
    try {
      const collectionId = rootOf(targetId)?.id
      const items: RunItem[] = []
      for (const id of nodeIds) {
        const definition = await unwrap(data().getRequest({ id }))
        const names = pathTo(nodes, id)
          .slice(1)
          .map((node) => node.name)
        items.push({ draft: { ...createDraft(definition), savedId: id }, name: names.join(' / ') })
      }
      const session = await loadSession(collectionId)
      const hasScripts = items.some((item) =>
        Object.values(item.draft.scripts).some((script) => script.trim()),
      )
      const runScripts = hasScripts && (await scriptsAllowed(collectionId))
      set({ total: items.length * settings.iterations })

      const end = await runCollection(
        {
          ...stepDeps,
          sleep,
          onResult: (result) => {
            results.push(result)
            // A newer run or a closed runner must not be overwritten.
            if (control === run) set({ report: report('finished') })
          },
          persist: settings.keepVariables
            ? async (changes) => {
                const warning = await persistChanges(changes, collectionId)
                if (warning) set({ error: warning })
              }
            : undefined,
        },
        { ...settings, items, runScripts },
        session,
        run,
      )
      set({ report: report(end) })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      set({ running: false, stopping: false })
    }
  },
  stop: () => {
    control.stop = true
    set({ stopping: true })
    wake?.()
  },
  cancel: () => {
    control.cancelled = true
    if (control.executionId) abort(control.executionId)
    wake?.()
  },
}))

// Choosing or opening a tab brings the request view back. A run in progress keeps going
// only while it is visible, so it stays put.
useWorkspaceStore.subscribe((state, before) => {
  const { running, targetId } = useRunner.getState()
  if (!running && targetId && state.activeTabId !== before.activeTabId) {
    useRunner.setState({ targetId: null })
  }
})
