/** Kept states of a collection, each under a version label. Encrypted like the collection. */
import type { CollectionTree } from '@flitzer/contracts'
import type { DatabaseSync } from 'node:sqlite'
import { StorageError } from './errors'
import { newId, timestamp } from './ids'
import type { Vault } from './vault'

export const VERSION_LIMIT = 100

export interface VersionSummary {
  id: string
  label: string
  notes: string
  createdAt: string
}

export class Versions {
  private readonly db: DatabaseSync
  private readonly vault: Vault

  constructor(db: DatabaseSync, vault: Vault) {
    this.db = db
    this.vault = vault
  }

  /** Newest first. */
  list(collectionId: string): VersionSummary[] {
    return this.db
      .prepare(
        'SELECT id, label, notes, created_at AS createdAt FROM collection_versions WHERE collection_id = ? ORDER BY id DESC',
      )
      .all(collectionId) as unknown as VersionSummary[]
  }

  add(collectionId: string, label: string, notes: string, tree: CollectionTree): string {
    const existing = this.list(collectionId)
    if (existing.some((version) => version.label === label)) {
      throw new StorageError(`Version ${label} already exists.`)
    }
    if (existing.length >= VERSION_LIMIT) {
      throw new StorageError(`A collection keeps at most ${VERSION_LIMIT} versions. Delete one.`)
    }
    const id = newId()
    this.db
      .prepare(
        'INSERT INTO collection_versions (id, collection_id, label, notes, created_at, content) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, collectionId, label, notes, timestamp(), this.vault.seal(tree))
    return id
  }

  get(id: string): VersionSummary & { collectionId: string; tree: CollectionTree } {
    const row = this.db.prepare('SELECT * FROM collection_versions WHERE id = ?').get(id)
    if (!row) throw new StorageError('That version no longer exists.')
    return {
      id,
      collectionId: row.collection_id as string,
      label: row.label as string,
      notes: row.notes as string,
      createdAt: row.created_at as string,
      tree: this.vault.open<CollectionTree>(row.content),
    }
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM collection_versions WHERE id = ?').run(id)
  }
}
