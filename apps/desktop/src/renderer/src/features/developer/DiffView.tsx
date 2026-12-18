/** A line diff and a list of changes to a collection. */
import type { DeveloperResponse } from '@flitzer/contracts'
import type { DiffLine } from '@flitzer/versioning'
import { cn } from '@/lib/utils'

const CONTEXT = 3

/** Long unchanged stretches are folded away. */
export function DiffView({ lines }: { lines: DiffLine[] }) {
  const near = lines.map(() => false)
  lines.forEach((line, index) => {
    if (line.kind === 'same') return
    for (let i = index - CONTEXT; i <= index + CONTEXT; i++) near[i] = true
  })
  const shown = lines.flatMap((line, index): { line: DiffLine | null; index: number }[] =>
    near[index] ? [{ line, index }] : near[index - 1] ? [{ line: null, index }] : [],
  )
  return (
    <pre
      aria-label="Line differences"
      className="max-h-64 overflow-auto rounded-md border py-1 font-mono text-[11px] leading-4"
    >
      {shown.map(({ line, index }) => (
        <div
          key={index}
          className={cn(
            'px-2 whitespace-pre-wrap',
            line?.kind === 'added' && 'bg-success/15',
            line?.kind === 'removed' && 'bg-danger/15',
            !line && 'text-muted',
          )}
        >
          {line ? `${{ added: '+', removed: '-', same: ' ' }[line.kind]} ${line.text}` : '⋯'}
        </div>
      ))}
    </pre>
  )
}

type Change = DeveloperResponse<'compareStates'>['changes'][number]

export function ChangeList({ changes }: { changes: Change[] }) {
  if (!changes.length) return <p className="text-xs text-muted">No changes.</p>
  return (
    <ul aria-label="Changes" className="max-h-56 space-y-1 overflow-auto text-xs">
      {changes.map((change) => (
        <li key={`${change.type} ${change.path}`}>
          <p>
            <span
              className={cn(
                'mr-1 capitalize',
                change.type === 'added' && 'text-success',
                change.type === 'removed' && 'text-danger',
              )}
            >
              {change.type}
            </span>
            {change.from && `${change.from} → `}
            <span className="font-medium">{change.path}</span>
            {change.breaking && <span className="ml-1 text-danger">breaking</span>}
          </p>
          {change.details.map((detail, index) => (
            <p key={index} className="pl-4 font-mono text-[11px] break-all text-muted">
              {detail}
            </p>
          ))}
        </li>
      ))}
    </ul>
  )
}
