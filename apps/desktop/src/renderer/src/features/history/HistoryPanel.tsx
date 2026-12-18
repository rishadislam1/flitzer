import { useState } from 'react'
import { Choice } from '@/features/request/Choice'
import { ConnectionHistory } from './ConnectionHistory'
import { HistoryList } from './HistoryList'

export function HistoryPanel() {
  const [shown, setShown] = useState<'requests' | 'connections'>('requests')

  return (
    <div className="flex h-full flex-col">
      <div className="px-2 pt-2">
        <Choice
          name="history-kind"
          label="Kind of history"
          options={{ requests: 'Requests', connections: 'Connections' }}
          value={shown}
          onChange={setShown}
        />
      </div>
      <div className="min-h-0 flex-1">
        {shown === 'requests' ? <HistoryList /> : <ConnectionHistory />}
      </div>
    </div>
  )
}
