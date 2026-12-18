/** Local storage: one SQLite file, typed repositories, encrypted content. */
import type { FileRef } from '@flitzer/contracts'
import { openDatabase } from './database'
import { Environments } from './environments'
import { History } from './history'
import { Nodes } from './nodes'
import { Settings } from './settings'
import { exportCollection, importCollection } from './transfer'
import { Vault, type Cipher } from './vault'

export { StorageError } from './errors'
export { MAX_IMPORT_BYTES } from './transfer'
export type { Cipher } from './vault'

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
    settings: new Settings(db, vault),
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
    close: () => db.close(),
  }
}

export type Storage = ReturnType<typeof openStorage>
