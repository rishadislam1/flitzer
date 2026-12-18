import { useEffect } from 'react'
import { useUiStore, type ThemePreference } from '@/store/ui'

const darkQuery = () => window.matchMedia?.('(prefers-color-scheme: dark)')

export function applyTheme(preference: ThemePreference): void {
  const dark = preference === 'dark' || (preference === 'system' && !!darkQuery()?.matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** Keeps the document in step with the preference and, for "system", with the OS. */
export function useTheme(): void {
  const theme = useUiStore((state) => state.theme)
  useEffect(() => {
    applyTheme(theme)
    const query = darkQuery()
    const update = () => applyTheme(theme)
    query?.addEventListener('change', update)
    return () => query?.removeEventListener('change', update)
  }, [theme])
}
