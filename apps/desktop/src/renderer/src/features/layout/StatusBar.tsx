import { Columns2, Keyboard, Rows2 } from 'lucide-react'
import { formatShortcut } from '@/features/commands/shortcuts'
import { useUiStore } from '@/store/ui'
import { useAppInfo } from './useAppInfo'

const BUTTON = 'flex items-center gap-1.5 rounded px-1.5 hover:bg-elevated hover:text-foreground'

export function StatusBar() {
  const appInfo = useAppInfo()
  const orientation = useUiStore((state) => state.orientation)
  const toggleOrientation = useUiStore((state) => state.toggleOrientation)
  const setPaletteOpen = useUiStore((state) => state.setPaletteOpen)
  const Icon = orientation === 'vertical' ? Rows2 : Columns2

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t bg-surface px-2 text-[11px] text-muted">
      {appInfo.status === 'loading' && <span role="status">Starting…</span>}
      {appInfo.status === 'error' && (
        <span role="alert" className="text-danger">
          {appInfo.message}
        </span>
      )}
      {appInfo.status === 'ready' && (
        <span aria-label="Application information">
          APIForge {appInfo.info.version}
          {appInfo.info.environment === 'development' && ' · development'}
        </span>
      )}
      <div className="flex gap-1">
        <button type="button" className={BUTTON} onClick={toggleOrientation}>
          <Icon className="size-3" />
          {orientation === 'vertical' ? 'Response below' : 'Response beside'}
        </button>
        <button type="button" className={BUTTON} onClick={() => setPaletteOpen(true)}>
          <Keyboard className="size-3" />
          {formatShortcut('mod+k')} Commands
        </button>
      </div>
    </footer>
  )
}
