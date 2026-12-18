import { Check } from 'lucide-react'
import { DropdownMenu as Menu } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// Menus are non-modal: Radix's modal mode injects a <style> tag, which our CSP forbids.
export function DropdownMenu(props: ComponentProps<typeof Menu.Root>) {
  return <Menu.Root modal={false} {...props} />
}

export const DropdownMenuTrigger = Menu.Trigger
export const DropdownMenuRadioGroup = Menu.RadioGroup

export function DropdownMenuContent({ className, ...props }: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={4}
        align="start"
        className={cn('z-50 min-w-40 rounded-lg border bg-surface p-1 shadow-xl', className)}
        {...props}
      />
    </Menu.Portal>
  )
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem
      className={cn(
        'flex cursor-pointer items-center justify-between gap-4 rounded-md px-2 py-1.5 text-xs outline-none data-highlighted:bg-elevated',
        className,
      )}
      {...props}
    >
      {children}
      <Menu.ItemIndicator>
        <Check className="size-3.5 text-accent" />
      </Menu.ItemIndicator>
    </Menu.RadioItem>
  )
}

export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Menu.Item>) {
  return (
    <Menu.Item
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs outline-none data-disabled:opacity-40 data-highlighted:bg-elevated [&_svg]:size-3.5',
        className,
      )}
      {...props}
    />
  )
}
