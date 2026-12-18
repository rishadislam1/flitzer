import { ArrowDown, ArrowUp, CircleAlert, Info } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatJson } from '@/features/response/json'
import { cn } from '@/lib/utils'
import { clearLog, type LogEntry } from '@/store/connections'

const time = (at: string) => new Date(at).toLocaleTimeString()

function Icon({ entry }: { entry: LogEntry }) {
  if (entry.direction === 'in') return <ArrowDown aria-label="Received" className="text-success" />
  if (entry.direction === 'out') return <ArrowUp aria-label="Sent" className="text-accent" />
  if (entry.type === 'error') return <CircleAlert aria-label="Error" className="text-danger" />
  return <Info aria-label="Status" className="text-muted" />
}

/** One line per event; opening a message shows all of it. */
function Entry({ entry }: { entry: LogEntry }) {
  const [open, setOpen] = useState(false)
  const full = open ? (formatJson(entry.data) ?? entry.data) : ''

  return (
    <li className="border-b text-xs">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-elevated [&_svg]:size-3.5 [&_svg]:shrink-0"
        onClick={() => setOpen(!open)}
      >
        <Icon entry={entry} />
        {entry.label && <span className="shrink-0 font-medium">{entry.label}</span>}
        <span
          className={cn(
            'min-w-0 flex-1 truncate',
            entry.direction ? 'font-mono' : 'text-muted',
            entry.type === 'error' && 'text-danger',
          )}
        >
          {entry.data.slice(0, 300)}
        </span>
        <span className="shrink-0 text-[10px] text-muted">{time(entry.at)}</span>
      </button>
      {open && (
        <div className="px-3 pb-2 select-text">
          <pre className="max-h-72 overflow-auto rounded-md border bg-surface p-2 font-mono leading-5 break-all whitespace-pre-wrap">
            {full}
          </pre>
          {entry.truncated && (
            <p className="pt-1 text-muted">
              Cut: the message has {entry.size.toLocaleString()} characters.
            </p>
          )}
        </div>
      )}
    </li>
  )
}

export function ConnectionLog({ tabId, log }: { tabId: string; log: LogEntry[] }) {
  const [filter, setFilter] = useState('')
  const list = useRef<HTMLDivElement>(null)
  // Follows new events until the user scrolls up to read.
  const following = useRef(true)
  const wanted = filter.trim().toLowerCase()
  const shown = wanted
    ? log.filter((entry) => `${entry.label ?? ''} ${entry.data}`.toLowerCase().includes(wanted))
    : log

  useEffect(() => {
    const element = list.current
    if (element && following.current) element.scrollTop = element.scrollHeight
  }, [shown.length])

  return (
    <section aria-label="Connection log" className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        <h3 className="shrink-0 text-xs font-semibold">Log</h3>
        <Input
          type="search"
          aria-label="Filter the log"
          placeholder="Filter"
          className="h-7 text-xs"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <Button variant="ghost" onClick={() => clearLog(tabId)} disabled={!log.length}>
          Clear
        </Button>
      </div>
      <div
        ref={list}
        className="min-h-0 flex-1 overflow-auto"
        onScroll={(event) => {
          const element = event.currentTarget
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24
        }}
      >
        {shown.length === 0 ? (
          <p className="p-3 text-xs text-muted">
            {log.length ? 'Nothing matches.' : 'Connect to see messages and events here.'}
          </p>
        ) : (
          <ol aria-label="Events">
            {shown.map((entry) => (
              <Entry key={entry.key} entry={entry} />
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
