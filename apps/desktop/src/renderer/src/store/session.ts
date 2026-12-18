/** Keeps the open tabs across restarts, so unsaved work is not lost by closing the app. */
import { protocolConfigSchema, requestDefinitionSchema } from '@flitzer/contracts'
import { definitionOf, useWorkspaceStore, type RequestDraft } from './workspace'

const DELAY_MS = 250

export async function restoreSession(): Promise<void> {
  const reply = await window.flitzer.data.getSetting({ key: 'session' })
  if (!reply.ok) throw new Error(reply.error.message)
  if (!reply.data) return
  const { tabs, activeTabId } = JSON.parse(reply.data) as {
    tabs: RequestDraft[]
    activeTabId?: string
  }
  // A tab written by a different version is dropped rather than breaking the app.
  const valid = tabs.filter(
    (tab) =>
      requestDefinitionSchema.safeParse(definitionOf(tab)).success &&
      protocolConfigSchema.optional().safeParse(tab.protocol).success,
  )
  useWorkspaceStore.setState({ tabs: valid, activeTabId })
}

/** Call only after a successful restore, so a failed one cannot overwrite what is stored. */
export function keepSession(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const save = () => {
    clearTimeout(timer)
    timer = undefined
    const { tabs, activeTabId } = useWorkspaceStore.getState()
    void window.flitzer.data.setSetting({
      key: 'session',
      value: JSON.stringify({ tabs, activeTabId }),
    })
  }
  const flush = () => timer !== undefined && save()
  const unsubscribe = useWorkspaceStore.subscribe(() => {
    clearTimeout(timer)
    timer = setTimeout(save, DELAY_MS)
  })
  window.addEventListener('beforeunload', flush)
  return () => {
    unsubscribe()
    window.removeEventListener('beforeunload', flush)
    flush()
  }
}
