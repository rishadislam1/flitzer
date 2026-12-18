/** The collection tree: collections at the root, folders and requests nested below. */
import type { DatabaseSync } from 'node:sqlite'
import type {
  MockConfig,
  NodeKind,
  RequestDefinition,
  TreeNodeRecord,
  Variable,
} from '@flitzer/contracts'
import { transaction } from './database'
import { StorageError } from './errors'
import { newId, timestamp } from './ids'
import type { Vault } from './vault'

interface Row {
  id: string
  parent_id: string | null
  kind: NodeKind
  name: string
  method: TreeNodeRecord['method']
  position: number
  content: Uint8Array | null
}

/** A request's definition, or what a collection or folder carries. */
export interface NodeContent {
  definition?: RequestDefinition
  variables?: Variable[]
  /** Set on a collection imported with scripts, until the user trusts them. */
  untrusted?: boolean
  /** Of a collection or folder; a request keeps its own in the definition. */
  description?: string
  meta?: Record<string, unknown>
  mock?: MockConfig
}

export interface NewNode extends NodeContent {
  parentId: string | null
  kind: NodeKind
  name: string
}

export class Nodes {
  private readonly db: DatabaseSync
  private readonly vault: Vault

  constructor(db: DatabaseSync, vault: Vault) {
    this.db = db
    this.vault = vault
  }

  /** Every live node. Children of a deleted node are left out with it. */
  list(): TreeNodeRecord[] {
    const rows = this.db
      .prepare(
        `WITH RECURSIVE live AS (
           SELECT * FROM nodes WHERE parent_id IS NULL AND deleted_at IS NULL
           UNION ALL
           SELECT n.* FROM nodes n JOIN live ON n.parent_id = live.id WHERE n.deleted_at IS NULL
         )
         SELECT id, parent_id, kind, name, method, position FROM live ORDER BY position, id`,
      )
      .all() as unknown as Row[]
    return rows.map(({ id, parent_id, kind, name, method, position }) => ({
      id,
      parentId: parent_id,
      kind,
      name,
      method,
      position,
    }))
  }

  create(node: NewNode): string {
    return transaction(this.db, () => this.insert(node))
  }

  rename(id: string, name: string): void {
    this.row(id)
    this.touch(id, 'name = ?', name)
  }

  /** Soft delete: the rows stay in the file. */
  remove(id: string): void {
    const row = this.row(id)
    transaction(this.db, () => {
      this.touch(id, 'deleted_at = ?', timestamp())
      this.reorder(this.siblings(row.parent_id))
    })
  }

  move(id: string, parentId: string | null, index: number): void {
    const row = this.row(id)
    this.checkPlacement(row.kind, parentId)
    for (let above = parentId; above; above = this.row(above).parent_id) {
      if (above === id) throw new StorageError('A folder cannot be moved into itself.')
    }
    transaction(this.db, () => {
      this.touch(id, 'parent_id = ?', parentId)
      const order = this.siblings(parentId).filter((sibling) => sibling !== id)
      order.splice(index, 0, id)
      this.reorder(order)
      if (row.parent_id !== parentId) this.reorder(this.siblings(row.parent_id))
    })
  }

  /** Copies a node and everything in it, placed right after the original. */
  duplicate(id: string): string {
    const source = this.row(id)
    return transaction(this.db, () => {
      const copy = this.copy(source, source.parent_id, `${source.name} copy`)
      const order = this.siblings(source.parent_id).filter((sibling) => sibling !== copy)
      order.splice(order.indexOf(id) + 1, 0, copy)
      this.reorder(order)
      return copy
    })
  }

  content(id: string): NodeContent {
    const { content } = this.row(id)
    return content ? this.vault.open<NodeContent>(content) : {}
  }

  definition(id: string): RequestDefinition {
    const { definition } = this.content(id)
    if (!definition) throw new StorageError('This request has no saved content.')
    return definition
  }

  saveDefinition(id: string, definition: RequestDefinition): void {
    if (this.row(id).kind !== 'request') throw new StorageError('Only requests can be saved over.')
    this.touch(id, 'method = ?, content = ?', definition.method, this.vault.seal({ definition }))
  }

  saveVariables(id: string, variables: Variable[]): void {
    if (this.row(id).kind !== 'collection') {
      throw new StorageError('Only collections have variables.')
    }
    const content: NodeContent = { ...this.content(id), variables }
    this.touch(id, 'content = ?', this.vault.seal(content))
  }

  saveDescription(id: string, description: string): void {
    if (this.row(id).kind === 'request') {
      throw new StorageError('A request is described in its own editor.')
    }
    const content: NodeContent = { ...this.content(id), description }
    this.touch(id, 'content = ?', this.vault.seal(content))
  }

  saveMockConfig(id: string, mock: MockConfig): void {
    if (this.row(id).kind !== 'collection') {
      throw new StorageError('Only collections have a mock server.')
    }
    const content: NodeContent = { ...this.content(id), mock }
    this.touch(id, 'content = ?', this.vault.seal(content))
  }

  /** The user has read an imported collection's scripts and allows them to run. */
  trust(id: string): void {
    const content: NodeContent = { ...this.content(id) }
    delete content.untrusted
    this.touch(id, 'content = ?', this.vault.seal(content))
  }

  /** Stops a collection's scripts from running until the user has looked at them. */
  distrust(id: string): void {
    const content: NodeContent = { ...this.content(id), untrusted: true }
    this.touch(id, 'content = ?', this.vault.seal(content))
  }

  /** Call inside a transaction. */
  insert({ parentId, kind, name, ...data }: NewNode): string {
    const { definition } = data
    this.checkPlacement(kind, parentId)
    if (kind === 'request' && !definition) throw new StorageError('A request needs content.')
    const id = newId()
    const now = timestamp()
    const content = Object.values(data).some(Boolean)
      ? this.vault.seal(data satisfies NodeContent)
      : null
    this.db
      .prepare(
        `INSERT INTO nodes (id, parent_id, kind, name, method, position, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        parentId,
        kind,
        name,
        definition?.method ?? null,
        this.siblings(parentId).length,
        content,
        now,
        now,
      )
    return id
  }

  private copy(source: Row, parentId: string | null, name: string): string {
    const content = source.content ? this.vault.open<NodeContent>(source.content) : {}
    const children = this.siblings(source.id)
    const id = this.insert({ parentId, kind: source.kind, name, ...content })
    for (const child of children) {
      const row = this.row(child)
      this.copy(row, id, row.name)
    }
    return id
  }

  private checkPlacement(kind: NodeKind, parentId: string | null): void {
    if (kind === 'collection') {
      if (parentId) throw new StorageError('A collection cannot be inside something else.')
    } else if (!parentId || this.row(parentId).kind === 'request') {
      throw new StorageError('Folders and requests belong inside a collection or folder.')
    }
  }

  private row(id: string): Row {
    const row = this.db
      .prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL')
      .get(id) as unknown as Row | undefined
    if (!row) throw new StorageError('That item no longer exists.')
    return row
  }

  private siblings(parentId: string | null): string[] {
    return this.db
      .prepare(
        'SELECT id FROM nodes WHERE parent_id IS ? AND deleted_at IS NULL ORDER BY position, id',
      )
      .all(parentId)
      .map((row) => row.id as string)
  }

  private reorder(ids: string[]): void {
    const update = this.db.prepare('UPDATE nodes SET position = ? WHERE id = ?')
    ids.forEach((id, position) => update.run(position, id))
  }

  private touch(id: string, assignment: string, ...values: (string | Uint8Array | null)[]): void {
    this.db
      .prepare(`UPDATE nodes SET ${assignment}, updated_at = ?, version = version + 1 WHERE id = ?`)
      .run(...values, timestamp(), id)
  }
}
