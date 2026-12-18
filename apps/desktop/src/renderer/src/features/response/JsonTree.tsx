import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ExactNumber } from './json'

/** Children shown at once, so a huge array does not freeze the window. */
const PAGE = 100

function scalar(value: unknown) {
  if (value instanceof ExactNumber) return { text: value.source, tone: 'text-method-put' }
  if (typeof value === 'string') return { text: JSON.stringify(value), tone: 'text-success' }
  if (typeof value === 'number') return { text: String(value), tone: 'text-method-put' }
  return { text: String(value), tone: 'text-method-patch' }
}

export function JsonTree({
  value,
  name,
  depth = 0,
}: {
  value: unknown
  name?: string
  depth?: number
}) {
  const [open, setOpen] = useState(depth < 2)
  const [limit, setLimit] = useState(PAGE)
  const label = name !== undefined && <span className="text-accent">{name}: </span>

  if (value === null || typeof value !== 'object' || value instanceof ExactNumber) {
    const { text, tone } = scalar(value)
    return (
      <div className="pl-4 break-all">
        {label}
        <span className={tone}>{text}</span>
      </div>
    )
  }

  const entries = Object.entries(value)
  const summary = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`
  const Chevron = open ? ChevronDown : ChevronRight

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center rounded hover:bg-elevated"
        onClick={() => setOpen(!open)}
      >
        <Chevron className="size-4 text-muted" aria-hidden />
        {label}
        <span className="text-muted">{summary}</span>
      </button>
      {open && (
        <div className="ml-2 border-l pl-2">
          {entries.slice(0, limit).map(([key, child]) => (
            <JsonTree key={key} name={key} value={child} depth={depth + 1} />
          ))}
          {entries.length > limit && (
            <Button variant="ghost" onClick={() => setLimit(limit + PAGE)}>
              Show more ({entries.length - limit} left)
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
