/** The open connections, and the batched delivery of what they report to the window. */
import type { ConnectionEvent, ConnectRequest } from '@flitzer/contracts'
import { tunnelAgent } from '@flitzer/engine'
import { createConnectionManager, describeGrpc } from '@flitzer/protocols'
import type { DescribeRequest } from '@flitzer/contracts'
import type { Storage } from '@flitzer/storage'

const FLUSH_MS = 50
/** A stream faster than the window can show loses messages rather than memory. */
const MAX_PENDING = 2_000

export function createConnectionHost(
  storage: Storage,
  deliver: (events: ConnectionEvent[]) => void,
  proxyFor: (url: URL) => Promise<string | null> = async () => null,
) {
  let pending: ConnectionEvent[] = []
  let dropped = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const flush = () => {
    timer = undefined
    const batch = pending
    pending = []
    if (dropped) {
      const last = batch.at(-1)!
      batch.push({
        connectionId: last.connectionId,
        seq: -1,
        at: new Date().toISOString(),
        type: 'info',
        data: `${dropped} messages arrived too fast to show.`,
        size: 0,
      })
      dropped = 0
    }
    deliver(batch)
  }

  const manager = createConnectionManager((event) => {
    // Opening, closing and errors are never dropped.
    if (event.type === 'message' && pending.length >= MAX_PENDING) dropped++
    else pending.push(event)
    timer ??= setTimeout(flush, FLUSH_MS)
  })

  const deps = (protoFileId: string | null) => ({
    protoPath: protoFileId ? storage.files.get(protoFileId)?.path : undefined,
  })

  return {
    open: async (request: ConnectRequest) => {
      let agent
      // gRPC addresses have no scheme and are left to its own proxy settings.
      if (request.kind !== 'grpc' && URL.canParse(request.url)) {
        const url = new URL(request.url.replace(/^ws/i, 'http'))
        const proxy = await proxyFor(url)
        if (proxy) agent = tunnelAgent(proxy, url.protocol === 'https:', request.verifyTls)
      }
      manager.open(request, { ...deps(request.protoFileId), agent })
    },
    send: manager.send,
    end: manager.end,
    close: manager.close,
    closeAll: manager.closeAll,
    describe: (request: DescribeRequest) => describeGrpc(request, deps(request.protoFileId)),
  }
}

export type ConnectionHost = ReturnType<typeof createConnectionHost>
