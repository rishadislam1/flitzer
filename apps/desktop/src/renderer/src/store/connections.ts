/** The connection behind each protocol tab, and its log. */
import type { ConnectionEvent, ProtocolConfig, Variable } from '@flitzer/contracts'
import { create } from 'zustand'
import { buildConnection, buildMessage } from '@/features/protocols/buildConnection'
import { data, unwrap } from './library'
import { loadSession } from './testing'
import { definitionOf, useWorkspaceStore, type RequestDraft } from './workspace'

const LOG_LIMIT = 1_000

export interface LogEntry extends ConnectionEvent {
  key: number
}

export interface Connection {
  id: string
  status: 'connecting' | 'open' | 'closed'
  log: LogEntry[]
  sent: number
  received: number
  startedAt: number
  historyId?: string
  error?: string
}

interface ConnectionsState {
  byTab: Record<string, Connection | undefined>
  /** Changes when connection history does. */
  version: number
}

export const useConnections = create<ConnectionsState>()(() => ({ byTab: {}, version: 0 }))

let nextKey = 0

export const isLive = (connection: Connection | undefined) =>
  !!connection && connection.status !== 'closed'

function patch(tabId: string, change: (connection: Connection) => Connection) {
  const { byTab } = useConnections.getState()
  const connection = byTab[tabId]
  if (connection) useConnections.setState({ byTab: { ...byTab, [tabId]: change(connection) } })
}

const local = (connectionId: string, type: 'error' | 'info', text: string): ConnectionEvent => ({
  connectionId,
  seq: -1,
  at: new Date().toISOString(),
  type,
  data: text,
  size: text.length,
})

function append(connection: Connection, event: ConnectionEvent): Connection {
  const log = [...connection.log, { ...event, key: nextKey++ }]
  return {
    ...connection,
    log: log.length > LOG_LIMIT ? log.slice(-LOG_LIMIT) : log,
    status: event.type === 'open' ? 'open' : event.type === 'close' ? 'closed' : connection.status,
    sent: connection.sent + (event.direction === 'out' ? 1 : 0),
    received: connection.received + (event.direction === 'in' ? 1 : 0),
    error: event.type === 'error' ? event.data : connection.error,
  }
}

const changed = () => useConnections.setState((state) => ({ version: state.version + 1 }))

/** Records how a finished connection ended. */
function finishHistory(connection: Connection) {
  const { historyId, error, sent, received, startedAt, log } = connection
  if (!historyId) return
  const close = log.findLast((entry) => entry.type === 'close')
  const outcome = (error ?? close?.data ?? 'Closed').slice(0, 500)
  void window.flitzer.data
    .finishConnection({
      id: historyId,
      outcome,
      durationMs: Date.now() - startedAt,
      sent,
      received,
    })
    .then(changed)
}

function receive(events: ConnectionEvent[]) {
  const byTab = { ...useConnections.getState().byTab }
  const tabs = new Map(Object.entries(byTab).map(([tabId, value]) => [value!.id, tabId]))
  const ended = new Set<string>()
  for (const event of events) {
    const tabId = tabs.get(event.connectionId)
    if (!tabId) continue
    byTab[tabId] = append(byTab[tabId]!, event)
    if (event.type === 'close') ended.add(tabId)
  }
  useConnections.setState({ byTab })
  for (const tabId of ended) finishHistory(byTab[tabId]!)
}

/** Subscribes to the main process, and ends the connections of closed tabs. */
export function listenForEvents(): () => void {
  const stopEvents = window.flitzer.connections.onEvents(receive)
  const stopTabs = useWorkspaceStore.subscribe((state) => {
    for (const [tabId, connection] of Object.entries(useConnections.getState().byTab)) {
      if (state.tabs.some((tab) => tab.id === tabId) || !isLive(connection)) continue
      void window.flitzer.connections.close(connection!.id)
    }
  })
  return () => {
    stopEvents()
    stopTabs()
  }
}

/** Connections belong to no collection, so globals and the active environment apply. */
export async function variableScopes(): Promise<Variable[][]> {
  const { globals, environment } = await loadSession(undefined)
  return [globals, environment]
}

export async function connect(draft: RequestDraft, config: ProtocolConfig): Promise<void> {
  const id = crypto.randomUUID()
  const connection: Connection = {
    id,
    status: 'connecting',
    log: [],
    sent: 0,
    received: 0,
    startedAt: Date.now(),
  }
  useConnections.setState(({ byTab }) => ({ byTab: { ...byTab, [draft.id]: connection } }))
  const fail = (message: string) =>
    patch(draft.id, (current) =>
      current.id === id
        ? { ...append(current, local(id, 'error', message)), status: 'closed' }
        : current,
    )
  try {
    const request = buildConnection(draft, config, id, ...(await variableScopes()))
    const { id: historyId } = await unwrap(
      data().addConnection({ definition: definitionOf(draft), protocol: config }),
    )
    patch(draft.id, (current) => ({ ...current, historyId }))
    changed()
    const reply = await window.flitzer.connections.open(request)
    if (!reply.ok) {
      fail(reply.error.message)
      const failed = useConnections.getState().byTab[draft.id]
      if (failed) finishHistory(failed)
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
}

/** A failure to send is written into the log and the connection stays. */
async function deliver(
  tabId: string,
  action: (connectionId: string) => Promise<{ ok: boolean; error?: { message: string } }>,
) {
  const connection = useConnections.getState().byTab[tabId]
  if (!connection) return
  const note = (message: string) =>
    patch(tabId, (current) => append(current, local(current.id, 'info', message)))
  try {
    const reply = await action(connection.id)
    if (!reply.ok) note(reply.error!.message)
  } catch (error) {
    note(error instanceof Error ? error.message : String(error))
  }
}

export const sendMessage = (tabId: string, config: ProtocolConfig) =>
  deliver(tabId, async (connectionId) =>
    window.flitzer.connections.send({
      connectionId,
      data: buildMessage(config.message, ...(await variableScopes())),
      event: config.event.trim(),
      ack: config.ack,
    }),
  )

export const endStream = (tabId: string) =>
  deliver(tabId, (connectionId) => window.flitzer.connections.end(connectionId))

export const disconnect = (tabId: string) =>
  deliver(tabId, (connectionId) => window.flitzer.connections.close(connectionId))

export const clearLog = (tabId: string) => patch(tabId, (current) => ({ ...current, log: [] }))
