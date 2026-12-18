/** Loads saved data before the first paint: no flash of the wrong theme or of an empty app. */
import { notify } from './features/dialogs/prompts'
import { connectCloud } from './store/cloud'
import { applyTheme } from './features/theme/useTheme'
import { loadLibrary } from './store/library'
import { keepSession, restoreSession } from './store/session'
import { useUiStore } from './store/ui'

export async function bootstrap(): Promise<void> {
  try {
    await useUiStore.persist.rehydrate()
    applyTheme(useUiStore.getState().theme)
    await loadLibrary()
    await restoreSession()
    keepSession()
    // The account is optional: the app starts the same without it.
    void connectCloud().catch(() => {})
  } catch (error) {
    // Tabs are not saved in this state, so what is stored stays as it is.
    notify(
      'Your open tabs could not be restored',
      `${error instanceof Error ? error.message : String(error)} Tabs opened now will not be kept.`,
    )
  }
}
