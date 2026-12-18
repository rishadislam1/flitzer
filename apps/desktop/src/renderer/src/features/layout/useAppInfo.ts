import { useEffect, useState } from 'react'
import type { AppInfo } from '@flitzer/contracts'

export type AppInfoState =
  { status: 'loading' } | { status: 'ready'; info: AppInfo } | { status: 'error'; message: string }

export function useAppInfo(): AppInfoState {
  const [state, setState] = useState<AppInfoState>({ status: 'loading' })

  useEffect(() => {
    let active = true
    window.flitzer.app
      .getInfo()
      .then((result) => {
        if (!active) return
        setState(
          result.ok
            ? { status: 'ready', info: result.data }
            : { status: 'error', message: result.error.message },
        )
      })
      .catch(() => {
        if (active) setState({ status: 'error', message: 'The desktop process did not respond' })
      })
    return () => {
      active = false
    }
  }, [])

  return state
}
