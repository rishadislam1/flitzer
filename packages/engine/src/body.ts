import { randomBytes } from 'node:crypto'
import { MAX_UPLOAD_BYTES, type HttpRequest } from '@flitzer/contracts'
import { EngineError } from './errors'
import type { UploadFile } from './files'

export interface EncodedBody {
  data: Buffer
  contentType: string | null
}

export type ReadFile = (fileId: string) => Promise<UploadFile>

/** Quoting used by browsers for names inside Content-Disposition. */
const quoted = (value: string) =>
  value.replaceAll('\r', '%0D').replaceAll('\n', '%0A').replaceAll('"', '%22')

async function multipart(
  parts: Extract<HttpRequest['body'], { type: 'multipart' }>['parts'],
  readFile: ReadFile,
): Promise<EncodedBody> {
  const boundary = `----FlitzerBoundary${randomBytes(12).toString('hex')}`
  const chunks: Buffer[] = []
  let size = 0
  for (const part of parts) {
    if (part.name === '') continue
    let header = `--${boundary}\r\nContent-Disposition: form-data; name="${quoted(part.name)}"`
    let data: Buffer
    if (part.kind === 'file') {
      const file = await readFile(part.fileId)
      header += `; filename="${quoted(file.name)}"\r\nContent-Type: ${file.contentType}`
      data = file.data
    } else {
      data = Buffer.from(part.value, 'utf8')
    }
    size += data.length
    if (size > MAX_UPLOAD_BYTES) {
      throw new EngineError('INVALID_REQUEST', 'The form is larger than the upload limit')
    }
    chunks.push(Buffer.from(`${header}\r\n\r\n`), data, Buffer.from('\r\n'))
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`))
  return { data: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` }
}

export async function encodeBody(
  body: HttpRequest['body'],
  readFile: ReadFile,
): Promise<EncodedBody | null> {
  switch (body.type) {
    case 'none':
      return null
    case 'text':
      return { data: Buffer.from(body.content, 'utf8'), contentType: body.contentType || null }
    case 'binary':
      return { data: Buffer.from(body.base64, 'base64'), contentType: body.contentType || null }
    case 'file': {
      const file = await readFile(body.fileId)
      return { data: file.data, contentType: body.contentType || file.contentType }
    }
    case 'multipart':
      return multipart(body.parts, readFile)
    case 'urlencoded': {
      const fields = new URLSearchParams(
        body.fields.filter((f) => f.name !== '').map((f): [string, string] => [f.name, f.value]),
      )
      return {
        data: Buffer.from(fields.toString()),
        contentType: 'application/x-www-form-urlencoded',
      }
    }
  }
}
