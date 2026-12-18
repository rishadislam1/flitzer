import type { ScriptLog, TestResult } from '@flitzer/contracts'
import { Check, Minus, X } from 'lucide-react'
import { cn } from '@/lib/utils'

const ICONS = {
  passed: { icon: Check, color: 'text-success' },
  failed: { icon: X, color: 'text-danger' },
  skipped: { icon: Minus, color: 'text-muted' },
}

const LOG_COLOR = { log: '', info: '', warn: 'text-method-post', error: 'text-danger' }

export function TestList({ tests }: { tests: TestResult[] }) {
  return (
    <ul aria-label="Test results" className="space-y-1">
      {tests.map((test, index) => {
        const { icon: Icon, color } = ICONS[test.status]
        return (
          <li key={index} className="flex gap-2">
            <Icon aria-hidden className={cn('mt-0.5 size-3.5 shrink-0', color)} />
            <span className="min-w-0">
              <span className="sr-only">{test.status}: </span>
              {test.name}
              {test.error && <span className="block text-danger">{test.error}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function LogList({ logs }: { logs: ScriptLog[] }) {
  return (
    <ul aria-label="Script log" className="space-y-0.5 font-mono">
      {logs.map((log, index) => (
        <li key={index} className={cn('break-all whitespace-pre-wrap', LOG_COLOR[log.level])}>
          {log.message}
        </li>
      ))}
    </ul>
  )
}
