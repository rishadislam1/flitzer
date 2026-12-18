import {
  HTTP_REQUEST_METHODS,
  type DataRequest,
  type HistorySummary,
  type HttpMethodName,
} from '@flitzer/contracts'
import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { attempt } from '@/features/collections/actions'
import { confirm } from '@/features/dialogs/prompts'
import { METHOD_COLOR } from '@/features/request/method'
import { cn } from '@/lib/utils'
import { data, unwrap, useLibrary } from '@/store/library'
import { createDraft, snapshot, useWorkspaceStore } from '@/store/workspace'

const SELECT = 'h-7 flex-1 rounded-md border bg-background px-1.5 text-xs'
const changed = () => useLibrary.setState((state) => ({ historyVersion: state.historyVersion + 1 }))

/** Opens a copy, so editing it never changes a saved request. */
function open(id: string) {
  return attempt(async () => {
    const { definition, nodeId } = await unwrap(data().getHistory({ id }))
    useWorkspaceStore.getState().openDraft({
      ...createDraft(definition),
      saved: snapshot(definition),
      sourceId: nodeId ?? undefined,
    })
  })
}

export function HistoryList() {
  const version = useLibrary((state) => state.historyVersion)
  const [query, setQuery] = useState<DataRequest<'listHistory'>>({
    search: '',
    method: null,
    outcome: 'all',
  })
  const [items, setItems] = useState<HistorySummary[]>([])
  const filtered = query.search !== '' || query.method !== null || query.outcome !== 'all'

  useEffect(() => {
    let current = true
    void attempt(async () => {
      const found = await unwrap(data().listHistory(query))
      if (current) setItems(found)
    })
    return () => {
      current = false
    }
  }, [query, version])

  const clear = () =>
    attempt(async () => {
      const yes = await confirm({
        title: 'Clear history?',
        message: 'Every history entry will be deleted. Saved requests are not affected.',
        confirmLabel: 'Clear history',
      })
      if (!yes) return
      await unwrap(data().deleteHistory({ id: null }))
      changed()
    })

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-1.5 p-2">
        <Input
          type="search"
          aria-label="Search history"
          placeholder="Search by URL"
          className="h-7 text-xs"
          value={query.search}
          onChange={(event) => setQuery({ ...query, search: event.target.value })}
        />
        <div className="flex gap-1.5">
          <select
            aria-label="Method filter"
            className={SELECT}
            value={query.method ?? ''}
            onChange={(event) =>
              setQuery({ ...query, method: (event.target.value || null) as HttpMethodName | null })
            }
          >
            <option value="">All methods</option>
            {HTTP_REQUEST_METHODS.map((method) => (
              <option key={method}>{method}</option>
            ))}
          </select>
          <select
            aria-label="Result filter"
            className={SELECT}
            value={query.outcome}
            onChange={(event) =>
              setQuery({ ...query, outcome: event.target.value as typeof query.outcome })
            }
          >
            <option value="all">All results</option>
            <option value="success">Successful</option>
            <option value="failure">Failed</option>
          </select>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted">
          {filtered ? 'Nothing matches.' : 'Requests you send will be listed here.'}
        </p>
      ) : (
        <>
          <ul aria-label="History" className="min-h-0 flex-1 overflow-auto px-1.5">
            {items.map((item) => (
              <li key={item.id} className="group flex items-center rounded-md hover:bg-elevated">
                <button
                  type="button"
                  className="min-w-0 flex-1 px-2 py-1 text-left text-xs"
                  onClick={() => void open(item.id)}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn('font-mono text-[10px] font-bold', METHOD_COLOR[item.method])}
                    >
                      {item.method}
                    </span>
                    <span className="truncate">{item.url || 'No URL'}</span>
                  </span>
                  <span className="text-[10px] text-muted">
                    <span
                      className={item.status && item.status < 400 ? 'text-success' : 'text-danger'}
                    >
                      {item.status ?? item.errorCode}
                    </span>{' '}
                    · {new Date(item.at).toLocaleString()}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete history entry ${item.url}`}
                  className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() =>
                    void attempt(async () => {
                      await unwrap(data().deleteHistory({ id: item.id }))
                      changed()
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" className="m-1.5" onClick={() => void clear()}>
            Clear history
          </Button>
        </>
      )}
    </div>
  )
}
