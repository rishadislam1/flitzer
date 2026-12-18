import { Separator } from 'react-resizable-panels'
import { cn } from '@/lib/utils'
import type { Orientation } from '@/store/ui'

/** `orientation` is that of the panel group: a vertical group has a horizontal handle. */
export function ResizeHandle({ orientation, label }: { orientation: Orientation; label: string }) {
  return (
    <Separator
      aria-label={label}
      className={cn(
        'bg-border transition-colors outline-none hover:bg-accent focus-visible:bg-accent',
        orientation === 'vertical' ? 'h-px' : 'w-px',
      )}
    />
  )
}
