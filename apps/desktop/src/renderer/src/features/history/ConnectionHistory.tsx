import type { ConnectionSummary } from '@flitzer/contracts'
import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { attempt } from '@/features/collections/actions'
import { useConnections } from '@/store/connections'
import { data, unwrap } from '@/store/library'
import { createDraft, PROTOCOLS, useWorkspaceStore } from '@/store/workspace'

const changed = () => useConnections.setState((state) => ({ version: state.version + 1 }))

/** Opens the connection again, with everything as it was typed. */
function open(id: string) {
  return attempt(async () => {
    const { definition, protocol } = await unwrap(data().getConnection({ id }))
    useWorkspaceStore
      .getState()
      .openDraft({ ...createDraft(definition), section: 'body', protocol })
  })
}

export function ConnectionHistory() {
  const version = useConnections((state) => state.version)
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<ConnectionSummary[]>([])

  useEffect(() => {
    let current = true
    void attempt(async () => {
      const found = await unwrap(data().listConnections({ search }))
      if (current) setItems(found)
    })
    return () => {
      current = false
    }
  }, [search, version])

  return (
    <div className="flex h-full flex-col">
      <div className="p-2">
        <Input
          type="search"
          aria-label="Search connections"
          placeholder="Search by URL or protocol"
          className="h-7 text-xs"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {items.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted">
          {search ? 'Nothing matches.' : 'Connections you open will be listed here.'}
        </p>
      ) : (
        <ul aria-label="Connection history" className="min-h-0 flex-1 overflow-auto px-1.5">
          {items.map((item) => (
            <li key={item.id} className="group flex items-center rounded-md hover:bg-elevated">
              <button
                type="button"
                className="min-w-0 flex-1 px-2 py-1 text-left text-xs"
                onClick={() => void open(item.id)}
              >
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold text-accent">
                    {PROTOCOLS[item.protocol].badge}
                  </span>
                  <span className="truncate">{item.url}</span>
                </span>
                <span className="block truncate text-[10px] text-muted">
                  {/* Counts are written when a connection ends. */}
                  {item.outcome === null
                    ? 'Not closed yet'
                    : `${item.outcome} · ${item.sent} sent, ${item.received} received`}{' '}
                  · {new Date(item.connectedAt).toLocaleString()}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete connection entry ${item.url}`}
                className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() =>
                  void attempt(async () => {
                    await unwrap(data().deleteConnection({ id: item.id }))
                    changed()
                  })
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
