/** Past WebSocket, Socket.IO, SSE and gRPC connections. Their messages are never stored. */
import type { DatabaseSync } from 'node:sqlite'
import type { ConnectionSummary, DataRequest, DataResponse } from '@flitzer/contracts'
import { StorageError } from './errors'
import { newId, timestamp } from './ids'
import type { Vault } from './vault'

export const CONNECTION_LIMIT = 500

type Content = DataResponse<'getConnection'>

interface Row {
  id: string
  connected_at: string
  protocol: ConnectionSummary['protocol']
  outcome: string | null
  duration_ms: number | null
  sent: number
  received: number
  content: Uint8Array
}

export class Connections {
  private readonly db: DatabaseSync
  private readonly vault: Vault

  constructor(db: DatabaseSync, vault: Vault) {
    this.db = db
    this.vault = vault
  }

  add(content: Content): string {
    const id = newId()
    this.db
      .prepare('INSERT INTO connections (id, connected_at, protocol, content) VALUES (?, ?, ?, ?)')
      .run(id, timestamp(), content.protocol.kind, this.vault.seal(content))
    this.db
      .prepare(
        'DELETE FROM connections WHERE id NOT IN (SELECT id FROM connections ORDER BY id DESC LIMIT ?)',
      )
      .run(CONNECTION_LIMIT)
    return id
  }

  finish({ id, outcome, durationMs, sent, received }: DataRequest<'finishConnection'>): void {
    this.db
      .prepare(
        'UPDATE connections SET outcome = ?, duration_ms = ?, sent = ?, received = ? WHERE id = ?',
      )
      .run(outcome, durationMs, sent, received, id)
  }

  /** Newest first. The search looks in the address and the protocol. */
  list({ search }: DataRequest<'listConnections'>): ConnectionSummary[] {
    const rows = this.db
      .prepare('SELECT * FROM connections ORDER BY id DESC')
      .all() as unknown as Row[]
    const wanted = search.trim().toLowerCase()
    return rows
      .map((row) => ({
        id: row.id,
        connectedAt: row.connected_at,
        protocol: row.protocol,
        url: this.vault.open<Content>(row.content).definition.url,
        outcome: row.outcome,
        durationMs: row.duration_ms,
        sent: row.sent,
        received: row.received,
      }))
      .filter((item) => `${item.protocol} ${item.url}`.toLowerCase().includes(wanted))
  }

  get(id: string): Content {
    const row = this.db.prepare('SELECT content FROM connections WHERE id = ?').get(id)
    if (!row) throw new StorageError('That history entry no longer exists.')
    return this.vault.open<Content>(row.content as Uint8Array)
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM connections WHERE id = ?').run(id)
  }
}
