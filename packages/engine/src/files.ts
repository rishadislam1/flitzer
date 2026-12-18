/**
 * Files chosen for upload. Callers hold an opaque id, never a path, so a compromised page
 * cannot make the engine read a file the user did not pick.
 */
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { MAX_UPLOAD_BYTES, type FileRef } from '@flitzer/contracts'
import { EngineError } from './errors'

const TYPES: Record<string, string> = {
  '.csv': 'text/csv',
  '.gif': 'image/gif',
  '.html': 'text/html',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
}

export interface UploadFile {
  name: string
  contentType: string
  data: Buffer
}

/** Where chosen files are remembered. The app keeps them in its database. */
export interface FileStore {
  add(file: { path: string; ref: FileRef }): void
  get(id: string): { path: string; ref: FileRef } | undefined
}

function memoryStore(): FileStore {
  const files = new Map<string, { path: string; ref: FileRef }>()
  return { add: (file) => void files.set(file.ref.id, file), get: (id) => files.get(id) }
}

export class FileRegistry {
  private readonly files: FileStore

  constructor(files: FileStore = memoryStore()) {
    this.files = files
  }

  async register(filePath: string): Promise<FileRef> {
    const { size } = await stat(filePath)
    const name = path.basename(filePath)
    const contentType = TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream'
    const ref = { id: randomUUID(), name, sizeBytes: size, contentType }
    this.files.add({ path: filePath, ref })
    return ref
  }

  /** Reads the file as it is now: the user may have saved it again since choosing it. */
  async read(id: string): Promise<UploadFile> {
    const file = this.files.get(id)
    if (!file) throw new EngineError('INVALID_REQUEST', 'Choose the file again')
    const { name, contentType } = file.ref
    const size = await stat(file.path).then(
      (info) => info.size,
      () => {
        throw new EngineError('INVALID_REQUEST', `Cannot read ${name}. Was it moved or deleted?`)
      },
    )
    if (size > MAX_UPLOAD_BYTES) {
      throw new EngineError('INVALID_REQUEST', `${name} is larger than the upload limit`)
    }
    return { name, contentType, data: await readFile(file.path) }
  }
}
