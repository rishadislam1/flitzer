/** Socket.IO: events with JSON payloads, namespaces and acknowledgements. */
import { io } from 'socket.io-client'
import { errorText, headerRecord, ProtocolError, webUrl, type OpenSession } from './session'

const ACK_TIMEOUT = 30_000

function parseAuth(text: string): Record<string, unknown> | undefined {
  if (!text.trim()) return undefined
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>
    }
  } catch {
    // Reported below.
  }
  throw new ProtocolError('The auth payload must be a JSON object.')
}

/** JSON when it is JSON, otherwise the text itself. */
function payload(text: string): unknown[] {
  if (!text.trim()) return []
  try {
    return [JSON.parse(text)]
  } catch {
    return [text]
  }
}

const show = (args: unknown[]) =>
  args.length === 0
    ? ''
    : JSON.stringify(
        args.length === 1 ? args[0] : args,
        (_key, value: unknown) =>
          value && typeof value === 'object' && (value as { type?: string }).type === 'Buffer'
            ? '(binary)'
            : value,
        2,
      )

export const openSocketIo: OpenSession = (request, emit, { agent }) => {
  const url = webUrl(request.url, request.query, ['http:', 'https:', 'ws:', 'wss:'])
  // The path of the URL names the namespace.
  const socket = io(url.origin + url.pathname, {
    path: request.socketPath || '/socket.io',
    query: Object.fromEntries(url.searchParams),
    extraHeaders: headerRecord(request.headers),
    auth: parseAuth(request.authPayload),
    timeout: request.timeoutMs || 20_000,
    rejectUnauthorized: request.verifyTls,
    reconnection: false,
    // Node only: the browser type of this option is a string or boolean.
    ...(agent ? { agent: agent as unknown as string } : {}),
    forceNew: true,
  })
  let closed = false
  const finish = (data: string) => {
    if (closed) return
    closed = true
    emit({ type: 'close', data })
    socket.close()
  }

  socket.on('connect', () => emit({ type: 'open', data: `Connected, id ${socket.id}` }))
  socket.on('connect_error', (error) => {
    const detail = (error as Error & { data?: unknown }).data
    const extra = detail === undefined ? '' : ` ${JSON.stringify(detail)}`
    emit({ type: 'error', data: errorText(error) + extra })
    finish('Not connected')
  })
  socket.on('disconnect', (reason) => finish(`Disconnected: ${reason}`))
  socket.onAny((name: string, ...args: unknown[]) => {
    // A function at the end is the server asking for an acknowledgement.
    const data = args.filter((arg) => typeof arg !== 'function')
    emit({ type: 'message', direction: 'in', label: name, data: show(data) })
  })

  return {
    send({ data, event, ack }) {
      if (!socket.connected) throw new ProtocolError('Not connected yet.')
      if (!event.trim()) throw new ProtocolError('Enter the name of the event to emit.')
      const args = payload(data)
      emit({ type: 'message', direction: 'out', label: event, data: show(args) })
      if (!ack) return void socket.emit(event, ...args)
      socket
        .timeout(ACK_TIMEOUT)
        .emit(event, ...args, (error: Error | null, ...reply: unknown[]) =>
          error
            ? emit({ type: 'error', data: `No acknowledgement for "${event}".` })
            : emit({ type: 'message', direction: 'in', label: `ack ${event}`, data: show(reply) }),
        )
    },
    close() {
      finish('Disconnected')
    },
  }
}
