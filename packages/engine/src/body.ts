import type { HttpRequest } from '@apiforge/contracts'

export interface EncodedBody {
  data: Buffer
  contentType: string | null
}

export function encodeBody(body: HttpRequest['body']): EncodedBody | null {
  switch (body.type) {
    case 'none':
      return null
    case 'text':
      return { data: Buffer.from(body.content, 'utf8'), contentType: body.contentType || null }
    case 'binary':
      return { data: Buffer.from(body.base64, 'base64'), contentType: body.contentType || null }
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
