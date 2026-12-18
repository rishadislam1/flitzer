export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded border bg-elevated px-1.5 py-px font-mono text-[10px] text-muted">
      {children}
    </kbd>
  )
}
