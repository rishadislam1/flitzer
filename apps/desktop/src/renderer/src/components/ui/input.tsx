import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const field =
  'w-full rounded-md border bg-background px-2.5 placeholder:text-muted/70 focus-visible:border-accent'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input spellCheck={false} className={cn(field, 'h-8', className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      spellCheck={false}
      className={cn(field, 'resize-none py-2 font-mono text-xs leading-5', className)}
      {...props}
    />
  )
}
