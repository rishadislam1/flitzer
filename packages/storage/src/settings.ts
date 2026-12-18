import type { DatabaseSync } from 'node:sqlite'
import type { Vault } from './vault'

/** Named values, encrypted like everything else: open tabs can hold credentials. */
export class Settings {
  private readonly db: DatabaseSync
  private readonly vault: Vault

  constructor(db: DatabaseSync, vault: Vault) {
    this.db = db
    this.vault = vault
  }

  get<T>(key: string): T | null {
    const row = this.db.prepare('SELECT content FROM settings WHERE key = ?').get(key)
    return row ? this.vault.open<T>(row.content) : null
  }

  set(key: string, value: unknown): void {
    if (value === null) {
      this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
      return
    }
    this.db
      .prepare(
        'INSERT INTO settings (key, content) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET content = excluded.content',
      )
      .run(key, this.vault.seal(value))
  }
}
