/** Local storage: one SQLite file, typed repositories, encrypted content. */
import type { CollectionTree, FileRef } from '@flitzer/contracts'
import { Connections } from './connections'
import { openDatabase } from './database'
import { Environments } from './environments'
import { History } from './history'
import { Nodes } from './nodes'
import { Settings } from './settings'
import { Sync } from './sync'
import {
  cleanTree,
  exportCollection,
  exportTree,
  importCollection,
  importTree,
  readTree,
} from './transfer'
import { Vault, type Cipher } from './vault'
import { Versions } from './versions'

export { StorageError } from './errors'
export { MAX_IMPORT_BYTES } from './transfer'
export type { Cipher } from './vault'
export type { VersionSummary } from './versions'
export type { Link, ServerCopy, SharedCopy, SharedWorkspace, SyncKind, SyncRecord } from './sync'

export interface StoredFile {
  path: string
  ref: FileRef
}

export function openStorage(file: string, cipher: Cipher, historyLimit?: number) {
  const db = openDatabase(file)
  const vault = new Vault(cipher)
  const nodes = new Nodes(db, vault)

  return {
    nodes,
    environments: new Environments(db, vault),
    history: new History(db, vault, historyLimit),
    connections: new Connections(db, vault),
    settings: new Settings(db, vault),
    versions: new Versions(db, vault),
    sync: new Sync(db, vault),
    /** Remembers chosen upload files, so saved requests still find them after a restart. */
    files: {
      add(upload: StoredFile): void {
        db.prepare('INSERT OR REPLACE INTO files (id, content) VALUES (?, ?)').run(
          upload.ref.id,
          vault.seal(upload),
        )
      },
      get(id: string): StoredFile | undefined {
        const row = db.prepare('SELECT content FROM files WHERE id = ?').get(id)
        return row ? vault.open<StoredFile>(row.content) : undefined
      },
    },
    exportCollection: (id: string) => exportCollection(nodes, id),
    importCollection: (text: string) => importCollection(db, nodes, text),
    readTree: (id: string) => readTree(nodes, id),
    exportTree: (id: string) => exportTree(nodes, id),
    importTree: (tree: CollectionTree) => importTree(db, nodes, tree),
    withoutSecrets: (tree: CollectionTree) => cleanTree(tree).tree,
    /** Changes whenever anything is written, for those who cache what they read. */
    revision: () => Number(db.prepare('SELECT total_changes() AS n').get()!.n),
    close: () => db.close(),
  }
}

export type Storage = ReturnType<typeof openStorage>
