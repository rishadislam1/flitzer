import { LoaderCircle, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './button'

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <span className="rounded-xl border bg-elevated p-3 text-accent">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-64 text-xs leading-5 text-muted">{description}</p>}
      {children}
    </div>
  )
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div role="status" className="flex h-full items-center justify-center gap-2 p-6 text-muted">
      <LoaderCircle className="size-4 animate-spin text-accent" aria-hidden />
      {label}
    </div>
  )
}

export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string
  message: string
  onRetry?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <TriangleAlert className="size-5 text-danger" aria-hidden />
      <p className="font-medium">{title}</p>
      <p className="max-w-80 text-xs leading-5 text-muted">{message}</p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  )
}
