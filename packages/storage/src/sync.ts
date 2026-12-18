/**
 * What synchronization keeps beside the local data: which items are shared, what the server had
 * the last time they agreed, and unresolved disagreements. The data itself stays where it was, so
 * working offline needs nothing special.
 */
import type { DatabaseSync } from 'node:sqlite'
import type { Variable } from '@flitzer/contracts'
import { transaction } from './database'
import { timestamp } from './ids'
import type { NodeContent } from './nodes'
import type { Vault } from './vault'

export type SyncKind = 'collection' | 'folder' | 'request' | 'environment'

/** One item as it is, locally or on the server. `content` is what its kind carries. */
export interface SyncRecord {
  id: string
  kind: SyncKind
  parentId: string | null
  name: string
  position: number
  content: NodeContent | { variables?: Variable[] }
}

export interface SharedCopy extends Omit<SyncRecord, 'content'> {
  content: string
}
export interface ServerCopy extends SharedCopy {
  version: number
  deleted: boolean
}

export interface Link {
  workspaceId: string
  itemId: string
  kind: SyncKind
  /** The server version the local item is based on; 0 if it has never been sent. */
  version: number
  base: SharedCopy | null
  conflict: ServerCopy | null
  problem: string | null
}

export interface SharedWorkspace {
  id: string
  name: string
  role: 'viewer' | 'editor' | 'owner'
  canEditCollections: boolean
  canEditEnvironments: boolean
  canManageMonitors?: boolean
  seatsUsed: number
}

interface NodeRow {
  id: string
  parent_id: string | null
  kind: Exclude<SyncKind, 'environment'>
  name: string
  position: number
  content: Uint8Array | null
}

export class Sync {
  private readonly db: DatabaseSync
  private readonly vault: Vault

  constructor(db: DatabaseSync, vault: Vault) {
    this.db = db
    this.vault = vault
  }

  transaction<T>(work: () => T): T {
    return transaction(this.db, work)
  }

  workspaces(): (SharedWorkspace & { cursor: number })[] {
    return this.db
      .prepare('SELECT details, cursor FROM sync_workspaces ORDER BY id')
      .all()
      .map((row) => ({
        ...this.vault.open<SharedWorkspace>(row.details as Uint8Array),
        cursor: row.cursor as number,
      }))
  }

  /** Keeps the list as the server has it. Those left behind stay as ordinary local data. */
  saveWorkspaces(list: SharedWorkspace[]): void {
    transaction(this.db, () => {
      const keep = new Set(list.map((workspace) => workspace.id))
      for (const { id } of this.workspaces()) {
        if (!keep.has(id)) this.forget(id)
      }
      for (const workspace of list) {
        this.db
          .prepare(
            `INSERT INTO sync_workspaces (id, details) VALUES (?, ?)
             ON CONFLICT(id) DO UPDATE SET details = excluded.details`,
          )
          .run(workspace.id, this.vault.seal(workspace))
      }
    })
  }

  setCursor(workspaceId: string, cursor: number): void {
    this.db.prepare('UPDATE sync_workspaces SET cursor = ? WHERE id = ?').run(cursor, workspaceId)
  }

  forget(workspaceId: string): void {
    this.db.prepare('DELETE FROM sync_links WHERE workspace_id = ?').run(workspaceId)
    this.db.prepare('DELETE FROM sync_workspaces WHERE id = ?').run(workspaceId)
  }

  clear(): void {
    this.db.exec('DELETE FROM sync_links; DELETE FROM sync_workspaces')
  }

  links(workspaceId?: string): Link[] {
    return this.db
      .prepare('SELECT * FROM sync_links WHERE workspace_id = COALESCE(?, workspace_id)')
      .all(workspaceId ?? null)
      .map((row) => ({
        workspaceId: row.workspace_id as string,
        itemId: row.item_id as string,
        kind: row.kind as SyncKind,
        version: row.version as number,
        base: row.base ? this.vault.open<SharedCopy>(row.base as Uint8Array) : null,
        conflict: row.conflict ? this.vault.open<ServerCopy>(row.conflict as Uint8Array) : null,
        problem: row.problem as string | null,
      }))
  }

  saveLink(link: Link): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO sync_links
           (workspace_id, item_id, kind, version, base, conflict, problem)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        link.workspaceId,
        link.itemId,
        link.kind,
        link.version,
        link.base && this.vault.seal(link.base),
        link.conflict && this.vault.seal(link.conflict),
        link.problem,
      )
  }

  deleteLink(workspaceId: string, itemId: string): void {
    this.db
      .prepare('DELETE FROM sync_links WHERE workspace_id = ? AND item_id = ?')
      .run(workspaceId, itemId)
  }

  /** A live local item, shared or not. */
  get(id: string, kind: SyncKind): SyncRecord | undefined {
    if (kind === 'environment') {
      const row = this.db
        .prepare('SELECT * FROM environments WHERE id = ? AND deleted_at IS NULL')
        .get(id)
      return row ? this.environment(row) : undefined
    }
    const row = this.db
      .prepare('SELECT * FROM nodes WHERE id = ? AND kind = ? AND deleted_at IS NULL')
      .get(id, kind) as unknown as NodeRow | undefined
    return row && this.node(row)
  }

  /** Every live item inside the shared collections and environments of a workspace. */
  shared(workspaceId: string): SyncRecord[] {
    const nodes = this.db
      .prepare(
        `WITH RECURSIVE live AS (
           SELECT n.* FROM nodes n JOIN sync_links l ON l.item_id = n.id
             WHERE l.workspace_id = ? AND l.kind = 'collection' AND n.deleted_at IS NULL
           UNION ALL
           SELECT n.* FROM nodes n JOIN live ON n.parent_id = live.id WHERE n.deleted_at IS NULL
         )
         SELECT * FROM live`,
      )
      .all(workspaceId) as unknown as NodeRow[]
    const environments = this.db
      .prepare(
        `SELECT e.* FROM environments e JOIN sync_links l ON l.item_id = e.id
         WHERE l.workspace_id = ? AND l.kind = 'environment' AND e.deleted_at IS NULL`,
      )
      .all(workspaceId)
    return [
      ...nodes.map((row) => this.node(row)),
      ...environments.map((row) => this.environment(row)),
    ]
  }

  /** Writes an item as given, bringing it back if it had been deleted here. */
  put(record: SyncRecord): void {
    const now = timestamp()
    if (record.kind === 'environment') {
      const variables = (record.content as { variables?: Variable[] }).variables ?? []
      this.db
        .prepare(
          `INSERT INTO environments (id, name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, content = excluded.content,
             updated_at = excluded.updated_at, deleted_at = NULL, version = version + 1`,
        )
        .run(record.id, record.name, this.vault.seal(variables), now, now)
      return
    }
    const content = record.content as NodeContent
    // Collections are ordered per device: sharing one must not rearrange the others.
    const existing = this.db.prepare('SELECT position FROM nodes WHERE id = ?').get(record.id)
    const position =
      record.kind !== 'collection'
        ? record.position
        : ((existing?.position as number | undefined) ??
          Number(
            this.db.prepare('SELECT COUNT(*) AS n FROM nodes WHERE parent_id IS NULL').get()!.n,
          ))
    this.db
      .prepare(
        `INSERT INTO nodes (id, parent_id, kind, name, method, position, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET parent_id = excluded.parent_id, name = excluded.name,
           method = excluded.method, position = excluded.position, content = excluded.content,
           updated_at = excluded.updated_at, deleted_at = NULL, version = version + 1`,
      )
      .run(
        record.id,
        record.parentId,
        record.kind,
        record.name,
        content.definition?.method ?? null,
        position,
        Object.keys(content).length ? this.vault.seal(content) : null,
        now,
        now,
      )
  }

  remove(id: string, kind: SyncKind): void {
    const table = kind === 'environment' ? 'environments' : 'nodes'
    this.db
      .prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`)
      .run(timestamp(), id)
  }

  private node(row: NodeRow): SyncRecord {
    return {
      id: row.id,
      kind: row.kind,
      parentId: row.parent_id,
      name: row.name,
      position: row.kind === 'collection' ? 0 : row.position,
      content: row.content ? this.vault.open<NodeContent>(row.content) : {},
    }
  }

  private environment(row: Record<string, unknown>): SyncRecord {
    return {
      id: row.id as string,
      kind: 'environment',
      parentId: null,
      name: row.name as string,
      position: 0,
      content: { variables: this.vault.open<Variable[]>(row.content as Uint8Array) },
    }
  }
}
