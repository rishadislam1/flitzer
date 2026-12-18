import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A native modal dialog: it traps focus and needs no injected styles. */
export function Modal({
  title,
  onClose,
  className,
  children,
}: {
  title: string
  /** Escape or a click outside. */
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current!
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    return () => element.close?.()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      className={cn(
        'mx-auto mt-[12vh] max-h-[76vh] w-[30rem] max-w-[92vw] overflow-auto rounded-xl border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/50',
        className,
      )}
    >
      <div className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
