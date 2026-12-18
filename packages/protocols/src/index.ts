/** Holds the open connections and turns what they report into bounded, ordered events. */
import type { ConnectionEvent, ConnectRequest, ProtocolKind } from '@flitzer/contracts'
import { openGrpc } from './grpc'
import {
  errorText,
  ProtocolError,
  type EventInput,
  type OpenSession,
  type Outgoing,
  type Session,
  type SessionDeps,
} from './session'
import { openSocketIo } from './socketio'
import { openSse } from './sse'
import { openWebSocket } from './websocket'

export { describeGrpc, grpcTarget } from './grpc'
export { createSseParser } from './sse'
export { ProtocolError } from './session'

const CLIENTS: Record<ProtocolKind, OpenSession> = {
  websocket: openWebSocket,
  socketio: openSocketIo,
  sse: openSse,
  grpc: openGrpc,
}

export const MAX_CONNECTIONS = 20
/** Longer messages are cut before they are shown. */
export const MAX_SHOWN = 256 * 1024

export function createConnectionManager(onEvent: (event: ConnectionEvent) => void) {
  const open = new Map<string, Session>()

  const reporter = (connectionId: string) => {
    let seq = 0
    let done = false
    return (input: EventInput) => {
      // Nothing follows `close`.
      if (done) return
      if (input.type === 'close') {
        done = true
        open.delete(connectionId)
      }
      const size = input.data.length
      onEvent({
        ...input,
        connectionId,
        seq: seq++,
        at: new Date().toISOString(),
        data: size > MAX_SHOWN ? input.data.slice(0, MAX_SHOWN) : input.data,
        size,
        ...(size > MAX_SHOWN ? { truncated: true } : {}),
      })
    }
  }

  const session = (connectionId: string) => {
    const found = open.get(connectionId)
    if (!found) throw new ProtocolError('That connection is closed.')
    return found
  }

  return {
    /** Failures are reported as events, so the log tells the whole story. */
    open(request: ConnectRequest, deps: SessionDeps = {}): void {
      const { connectionId, kind } = request
      if (open.has(connectionId)) throw new ProtocolError('Already connected.')
      if (open.size >= MAX_CONNECTIONS) {
        throw new ProtocolError(`Close a connection first: ${MAX_CONNECTIONS} are open.`)
      }
      const emit = reporter(connectionId)
      let closedAlready = false
      try {
        const client = CLIENTS[kind](
          request,
          (event) => {
            closedAlready ||= event.type === 'close'
            emit(event)
          },
          deps,
        )
        if (!closedAlready) open.set(connectionId, client)
      } catch (error) {
        emit({ type: 'error', data: errorText(error) })
        emit({ type: 'close', data: 'Not connected' })
      }
    },
    send(connectionId: string, message: Outgoing): void {
      session(connectionId).send(message)
    },
    end(connectionId: string): void {
      session(connectionId).end?.()
    },
    close(connectionId: string): void {
      open.get(connectionId)?.close()
    },
    closeAll(): void {
      for (const client of [...open.values()]) client.close()
    },
    get size() {
      return open.size
    },
  }
}

export type ConnectionManager = ReturnType<typeof createConnectionManager>
