/** Which page about a collection is shown in place of the request tabs. */
import { create } from 'zustand'
import { useRunner } from './runner'
import { useWorkspaceStore } from './workspace'

export interface View {
  kind: 'docs' | 'mock'
  id: string
}

export const useViews = create<{
  view: View | null
  open: (kind: View['kind'], id: string) => void
  close: () => void
}>()((set) => ({
  view: null,
  open: (kind, id) => {
    // A run in progress stays on screen.
    if (useRunner.getState().running) return
    useRunner.setState({ targetId: null })
    set({ view: { kind, id } })
  },
  close: () => set({ view: null }),
}))

useRunner.subscribe((state, before) => {
  if (state.targetId && state.targetId !== before.targetId) useViews.getState().close()
})

useWorkspaceStore.subscribe((state, before) => {
  if (state.activeTabId !== before.activeTabId) useViews.getState().close()
})
