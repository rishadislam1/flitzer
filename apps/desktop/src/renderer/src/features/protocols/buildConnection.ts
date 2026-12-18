/** Turns a connection tab into what the main process opens: variables and authorization applied. */
import type { ConnectRequest, DescribeRequest, ProtocolConfig, Variable } from '@flitzer/contracts'
import { applyAuth } from '@/features/request/auth'
import { pairs } from '@/features/request/buildRequest'
import { createResolver } from '@/features/variables/resolve'
import type { RequestDraft } from '@/store/workspace'

function target(draft: RequestDraft, config: ProtocolConfig, scopes: Variable[][]) {
  const resolver = createResolver(...scopes)
  const { resolve } = resolver
  const url = resolve(draft.url.trim())
  if (!url) throw new Error('Enter a URL to connect to.')
  const query = pairs(draft.params, resolve)
  const headers = applyAuth(draft.auth, resolve, pairs(draft.headers, resolve), query)
  return {
    resolver,
    query,
    base: {
      url,
      headers,
      verifyTls: draft.settings.verifyTls,
      protoFileId: config.protoFile?.id ?? null,
    },
  }
}

export function buildConnection(
  draft: RequestDraft,
  config: ProtocolConfig,
  connectionId: string,
  ...scopes: Variable[][]
): ConnectRequest {
  const { resolver, query, base } = target(draft, config, scopes)
  const { resolve } = resolver
  const { kind } = config
  if (kind === 'grpc' && (!config.service || !config.method)) {
    throw new Error('Load the services and choose a method first.')
  }
  const request: ConnectRequest = {
    ...base,
    connectionId,
    kind,
    query,
    timeoutMs: draft.settings.timeoutMs,
    subprotocols:
      kind === 'websocket'
        ? config.subprotocols
            .split(',')
            .map((name) => name.trim())
            .filter(Boolean)
        : [],
    authPayload: kind === 'socketio' ? resolve(config.authPayload) : '',
    socketPath: config.socketPath.trim(),
    reconnect: config.reconnect,
    service: config.service,
    method: config.method,
    message: kind === 'grpc' ? resolve(config.message) : '',
  }
  resolver.assertComplete()
  return request
}

export function buildDescribe(
  draft: RequestDraft,
  config: ProtocolConfig,
  ...scopes: Variable[][]
): DescribeRequest {
  const { resolver, query, base } = target(draft, config, scopes)
  resolver.assertComplete()
  if (query.length) throw new Error('gRPC has no query parameters: remove them or use headers.')
  return base
}

export function buildMessage(text: string, ...scopes: Variable[][]): string {
  const resolver = createResolver(...scopes)
  const resolved = resolver.resolve(text)
  resolver.assertComplete()
  return resolved
}
