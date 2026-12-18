/** Where the services come from, and which method to call. */
import type { GrpcDescription, ProtocolConfig } from '@flitzer/contracts'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { pickFile } from '@/features/request/pickFile'
import { unwrap } from '@/store/library'
import { variableScopes } from '@/store/connections'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { buildDescribe } from './buildConnection'
import { streamKind } from './streamKind'

const SELECT = 'h-8 w-full rounded-md border bg-background px-1.5 font-mono text-xs'

export function GrpcPanel({
  draft,
  config,
  description,
  onDescribed,
}: {
  draft: RequestDraft
  config: ProtocolConfig
  description: GrpcDescription | undefined
  onDescribed: (description: GrpcDescription | undefined) => void
}) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const set = (change: Partial<ProtocolConfig>) =>
    updateTab(draft.id, { protocol: { ...config, ...change } })
  const service = description?.services.find((item) => item.name === config.service)

  const load = async () => {
    setLoading(true)
    setError(undefined)
    try {
      const request = buildDescribe(draft, config, ...(await variableScopes()))
      onDescribed(await unwrap(window.flitzer.connections.describeGrpc(request)))
    } catch (cause) {
      onDescribed(undefined)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  const choose = (serviceName: string, methodName: string) => {
    const method = description?.services
      .find((item) => item.name === serviceName)
      ?.methods.find((item) => item.name === methodName)
    // A message someone typed is kept; an example one is replaced.
    const untouched =
      !config.message.trim() ||
      description?.services.some((item) =>
        item.methods.some((candidate) => candidate.template === config.message),
      )
    set({
      service: serviceName,
      method: methodName,
      ...(method && untouched ? { message: method.template } : {}),
    })
  }

  return (
    <div className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted">Services from</span>
        <span className="truncate font-mono">{config.protoFile?.name ?? 'server reflection'}</span>
        <Button
          variant="outline"
          onClick={() =>
            void pickFile((protoFile) => {
              onDescribed(undefined)
              set({ protoFile })
            })
          }
        >
          Choose .proto
        </Button>
        {config.protoFile && (
          <Button
            variant="ghost"
            onClick={() => {
              onDescribed(undefined)
              set({ protoFile: undefined })
            }}
          >
            Use reflection
          </Button>
        )}
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? 'Loading…' : 'Load services'}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <select
          aria-label="Service"
          className={SELECT}
          value={config.service}
          onChange={(event) => choose(event.target.value, '')}
        >
          <option value="">{description ? 'Choose a service' : 'Load services first'}</option>
          {!description && config.service && <option>{config.service}</option>}
          {description?.services.map((item) => (
            <option key={item.name}>{item.name}</option>
          ))}
        </select>
        <select
          aria-label="Method"
          className={SELECT}
          value={config.method}
          onChange={(event) => choose(config.service, event.target.value)}
        >
          <option value="">Choose a method</option>
          {!description && config.method && <option value={config.method}>{config.method}</option>}
          {service?.methods.map((method) => (
            <option key={method.name} value={method.name}>
              {method.name} ({streamKind(method)})
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
