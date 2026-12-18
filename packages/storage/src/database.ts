/** The SQLite file: opening, migrating and transactions. */
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { StorageError } from './errors'

/** Applied in order; the file records how many it has had. Never edit a released one. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE nodes (
    id         TEXT PRIMARY KEY,
    parent_id  TEXT REFERENCES nodes(id),
    kind       TEXT NOT NULL CHECK (kind IN ('collection', 'folder', 'request')),
    name       TEXT NOT NULL,
    method     TEXT,
    position   INTEGER NOT NULL,
    content    BLOB,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    version    INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX nodes_parent ON nodes(parent_id, position);
  CREATE TABLE environments (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    content    BLOB NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    version    INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE history (
    id          TEXT PRIMARY KEY,
    executed_at TEXT NOT NULL,
    node_id     TEXT,
    method      TEXT NOT NULL,
    status      INTEGER,
    error_code  TEXT,
    duration_ms REAL,
    size_bytes  INTEGER,
    content     BLOB NOT NULL
  );
  CREATE INDEX history_time ON history(executed_at);
  CREATE TABLE settings (key TEXT PRIMARY KEY, content BLOB NOT NULL);
  CREATE TABLE files (id TEXT PRIMARY KEY, content BLOB NOT NULL);
  `,
  `
  CREATE TABLE connections (
    id           TEXT PRIMARY KEY,
    connected_at TEXT NOT NULL,
    protocol     TEXT NOT NULL,
    outcome      TEXT,
    duration_ms  REAL,
    sent         INTEGER NOT NULL DEFAULT 0,
    received     INTEGER NOT NULL DEFAULT 0,
    content      BLOB NOT NULL
  );
  `,
  `
  CREATE TABLE sync_workspaces (
    id      TEXT PRIMARY KEY,
    details BLOB NOT NULL,
    cursor  INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE sync_links (
    workspace_id TEXT NOT NULL,
    item_id      TEXT NOT NULL,
    kind         TEXT NOT NULL,
    version      INTEGER NOT NULL,
    base         BLOB,
    conflict     BLOB,
    problem      TEXT,
    PRIMARY KEY (workspace_id, item_id)
  );
  `,
  `
  CREATE TABLE collection_versions (
    id            TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL,
    label         TEXT NOT NULL,
    notes         TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    content       BLOB NOT NULL,
    UNIQUE (collection_id, label)
  );
  `,
]

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function migrate(db: DatabaseSync, file: string, migrations: string[]): void {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
    user_version: number
  }
  if (version > migrations.length) {
    throw new StorageError(
      'This data was saved by a newer version of Flitzer. Update the app to open it.',
    )
  }
  if (version === migrations.length) return
  // Keep a copy of existing data before changing its shape.
  const backup = `${file}.backup-v${version}`
  if (version > 0 && file !== ':memory:' && !existsSync(backup)) {
    db.prepare('VACUUM INTO ?').run(backup)
  }
  for (let next = version; next < migrations.length; next++) {
    transaction(db, () => {
      db.exec(migrations[next]!)
      db.exec(`PRAGMA user_version = ${next + 1}`)
    })
  }
}

/** Throws without changing anything if the file is damaged or from a newer version. */
export function openDatabase(file: string, migrations = MIGRATIONS): DatabaseSync {
  const db = new DatabaseSync(file)
  try {
    const check = db.prepare('PRAGMA quick_check').get() as { quick_check: string }
    if (check.quick_check !== 'ok') throw new StorageError('The database file is damaged.')
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON')
    migrate(db, file, migrations)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}
