import type { HttpResponse } from '@flitzer/contracts'

export function headerValue(response: HttpResponse, name: string): string {
  return response.headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? ''
}

export const mimeType = (response: HttpResponse) =>
  headerValue(response, 'content-type').split(';')[0]!.trim().toLowerCase()

export function editorLanguage(mime: string) {
  if (/[/+]json$/.test(mime)) return 'json' as const
  if (/[/+]xml$/.test(mime)) return 'xml' as const
  if (mime === 'text/html') return 'html' as const
  if (/javascript|ecmascript/.test(mime)) return 'javascript' as const
  return 'plaintext' as const
}

export type PreviewKind = 'image' | 'html' | undefined

export function previewKind(mime: string): PreviewKind {
  if (/^image\/(png|jpeg|gif|webp|bmp|svg\+xml|x-icon)$/.test(mime)) return 'image'
  return mime === 'text/html' ? 'html' : undefined
}

export function responseCookies(response: HttpResponse) {
  return response.headers
    .filter(([key]) => key.toLowerCase() === 'set-cookie')
    .map(([, header]) => {
      const [pair = '', ...attributes] = header.split(';')
      const equals = pair.indexOf('=')
      return {
        name: pair.slice(0, equals).trim(),
        value: pair.slice(equals + 1).trim(),
        attributes: attributes.map((part) => part.trim()).join('; '),
      }
    })
}
