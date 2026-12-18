import type { DatabaseSync } from 'node:sqlite'
import type { Environment, Variable } from '@flitzer/contracts'
import { StorageError } from './errors'
import { newId, timestamp } from './ids'
import type { Vault } from './vault'

export class Environments {
  private readonly db: DatabaseSync
  private readonly vault: Vault

  constructor(db: DatabaseSync, vault: Vault) {
    this.db = db
    this.vault = vault
  }

  list(): Environment[] {
    return this.db
      .prepare('SELECT id, name, content FROM environments WHERE deleted_at IS NULL ORDER BY id')
      .all()
      .map((row) => ({
        id: row.id as string,
        name: row.name as string,
        variables: this.vault.open<Variable[]>(row.content),
      }))
  }

  save(id: string | null, name: string, variables: Variable[]): string {
    const now = timestamp()
    const content = this.vault.seal(variables)
    if (id === null) {
      const created = newId()
      this.db
        .prepare(
          'INSERT INTO environments (id, name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(created, name, content, now, now)
      return created
    }
    const { changes } = this.db
      .prepare(
        `UPDATE environments SET name = ?, content = ?, updated_at = ?, version = version + 1
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .run(name, content, now, id)
    if (!changes) throw new StorageError('That environment no longer exists.')
    return id
  }

  remove(id: string): void {
    this.db.prepare('UPDATE environments SET deleted_at = ? WHERE id = ?').run(timestamp(), id)
  }
}
