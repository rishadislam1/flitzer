import type { DatabaseSync } from 'node:sqlite'
import type { DataRequest, DataResponse, HistorySummary } from '@flitzer/contracts'
import { StorageError } from './errors'
import { newId, timestamp } from './ids'
import type { Vault } from './vault'

export const HISTORY_LIMIT = 1_000

type Content = Pick<DataRequest<'addHistory'>, 'definition'>

export class History {
  private readonly db: DatabaseSync
  private readonly vault: Vault
  private readonly limit: number

  constructor(db: DatabaseSync, vault: Vault, limit = HISTORY_LIMIT) {
    this.db = db
    this.vault = vault
    this.limit = limit
  }

  add(entry: DataRequest<'addHistory'>): void {
    // History is about what was sent: saved responses and imported details stay with the request.
    const definition = { ...entry.definition }
    delete definition.examples
    delete definition.meta
    this.db
      .prepare(
        `INSERT INTO history (id, executed_at, node_id, method, status, error_code, duration_ms, size_bytes, content)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId(),
        timestamp(),
        entry.nodeId,
        entry.definition.method,
        entry.status,
        entry.errorCode,
        entry.durationMs,
        entry.sizeBytes,
        this.vault.seal({ definition }),
      )
    this.db
      .prepare(
        'DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY id DESC LIMIT ?)',
      )
      .run(this.limit)
  }

  /**
   * Newest first. URLs are encrypted, so text search happens here after decrypting;
   * the history is small enough for that.
   */
  list({ search, method, outcome }: DataRequest<'listHistory'>): HistorySummary[] {
    const where = ['1']
    const values: string[] = []
    if (method) {
      where.push('method = ?')
      values.push(method)
    }
    if (outcome === 'success') where.push('status < 400')
    if (outcome === 'failure') where.push('(status IS NULL OR status >= 400)')
    const needle = search.trim().toLowerCase()

    return this.db
      .prepare(`SELECT * FROM history WHERE ${where.join(' AND ')} ORDER BY id DESC`)
      .all(...values)
      .map(
        (row) =>
          ({
            id: row.id,
            at: row.executed_at,
            method: row.method,
            url: this.vault.open<Content>(row.content).definition.url,
            status: row.status,
            errorCode: row.error_code,
            durationMs: row.duration_ms,
            sizeBytes: row.size_bytes,
            nodeId: row.node_id,
          }) as HistorySummary,
      )
      .filter((item) => !needle || item.url.toLowerCase().includes(needle))
  }

  get(id: string): DataResponse<'getHistory'> {
    const row = this.db.prepare('SELECT node_id, content FROM history WHERE id = ?').get(id)
    if (!row) throw new StorageError('That history entry no longer exists.')
    return {
      definition: this.vault.open<Content>(row.content).definition,
      nodeId: row.node_id as string | null,
    }
  }

  remove(id: string | null): void {
    if (id) this.db.prepare('DELETE FROM history WHERE id = ?').run(id)
    else this.db.exec('DELETE FROM history')
  }
}
