/** Holds response bodies: small ones in memory, large ones in temporary files. */
import { randomUUID } from 'node:crypto'
import { mkdir, open, rm, type FileHandle } from 'node:fs/promises'
import path from 'node:path'

const MEMORY_LIMIT = 2 * 1024 * 1024
const KEEP = 20

interface StoredBody {
  size: number
  memory?: Buffer
  file?: string
}

export class BodyWriter {
  private chunks: Buffer[] = []
  private handle?: FileHandle
  private head: Buffer[] = []
  private headSize = 0
  size = 0

  readonly id: string
  private readonly file: string
  private readonly previewLimit: number

  constructor(id: string, file: string, previewLimit: number) {
    this.id = id
    this.file = file
    this.previewLimit = previewLimit
  }

  async write(chunk: Buffer): Promise<void> {
    if (this.headSize < this.previewLimit) {
      const part = chunk.subarray(0, this.previewLimit - this.headSize)
      this.head.push(part)
      this.headSize += part.length
    }
    this.size += chunk.length
    if (!this.handle && this.size > MEMORY_LIMIT) {
      await mkdir(path.dirname(this.file), { recursive: true })
      this.handle = await open(this.file, 'w')
      for (const earlier of this.chunks) await this.handle.write(earlier)
      this.chunks = []
    }
    if (this.handle) await this.handle.write(chunk)
    else this.chunks.push(chunk)
  }

  preview(): Buffer {
    return Buffer.concat(this.head)
  }

  async finish(): Promise<StoredBody> {
    if (!this.handle) return { size: this.size, memory: Buffer.concat(this.chunks) }
    await this.handle.close()
    return { size: this.size, file: this.file }
  }

  async discard(): Promise<void> {
    await this.handle?.close()
    if (this.handle) await rm(this.file, { force: true })
  }
}

export class BodyStore {
  private readonly bodies = new Map<string, StoredBody>()

  private readonly directory: string
  private readonly previewLimit: number

  constructor(directory: string, previewLimit: number) {
    this.directory = directory
    this.previewLimit = previewLimit
  }

  create(): BodyWriter {
    const id = randomUUID()
    return new BodyWriter(id, path.join(this.directory, id), this.previewLimit)
  }

  /** Keeps the newest bodies and deletes the rest. */
  async keep(writer: BodyWriter): Promise<void> {
    this.bodies.set(writer.id, await writer.finish())
    for (const [id, body] of this.bodies) {
      if (this.bodies.size <= KEEP) break
      this.bodies.delete(id)
      if (body.file) await rm(body.file, { force: true })
    }
  }

  async read(id: string, offset: number, length: number) {
    const body = this.bodies.get(id)
    if (!body) throw new Error('This response body is no longer available')
    if (body.memory) {
      return { data: body.memory.subarray(offset, offset + length), totalBytes: body.size }
    }
    const handle = await open(body.file!, 'r')
    try {
      const buffer = Buffer.alloc(Math.max(0, Math.min(length, body.size - offset)))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
      return { data: buffer.subarray(0, bytesRead), totalBytes: body.size }
    } finally {
      await handle.close()
    }
  }

  async clear(): Promise<void> {
    this.bodies.clear()
    await rm(this.directory, { recursive: true, force: true })
  }
}
