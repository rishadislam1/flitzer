/** A GraphQL answer read as GraphQL: errors first, then the data. */
import { JsonTree } from './JsonTree'

interface GraphqlError {
  message?: unknown
  path?: unknown
  locations?: unknown
}

export function GraphqlView({ body }: { body: unknown }) {
  const answer = (body ?? {}) as { data?: unknown; errors?: unknown }
  const errors = Array.isArray(answer.errors) ? (answer.errors as GraphqlError[]) : []

  return (
    <div className="space-y-3 p-3 text-xs select-text">
      {errors.length > 0 && (
        <ul aria-label="GraphQL errors" className="space-y-1">
          {errors.map((error, index) => (
            <li key={index} className="rounded-md border border-danger/40 p-2">
              <p className="text-danger">{String(error?.message ?? 'Unknown error')}</p>
              {Array.isArray(error?.path) && (
                <p className="font-mono text-muted">at {error.path.join('.')}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {'data' in answer ? (
        <div>
          <h3 className="pb-1 font-medium">Data</h3>
          <div className="font-mono leading-5">
            <JsonTree value={answer.data as never} />
          </div>
        </div>
      ) : (
        errors.length === 0 && <p className="text-muted">This is not a GraphQL response.</p>
      )}
    </div>
  )
}
