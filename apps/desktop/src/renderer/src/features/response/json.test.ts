import { describe, expect, it } from 'vitest'
import { response } from '@/test-fixtures'
import { editorLanguage, mimeType, previewKind, responseCookies } from './content'
import { ExactNumber, formatJson, parseJson } from './json'

describe('formatJson', () => {
  it('indents without rewriting values', () => {
    expect(formatJson('{"a":12345678901234567890,"b":[],"c":{},"d":["x, {y}",1.50]}')).toBe(
      [
        '{',
        '  "a": 12345678901234567890,',
        '  "b": [],',
        '  "c": {},',
        '  "d": [',
        '    "x, {y}",',
        '    1.50',
        '  ]',
        '}',
      ].join('\n'),
    )
  })

  it('refuses invalid JSON', () => {
    expect(formatJson('{"a":}')).toBeUndefined()
    expect(parseJson('nope')).toBeUndefined()
  })

  it('keeps numbers that would lose precision', () => {
    const { value } = parseJson('[12345678901234567890, 5]')!
    const [big, small] = value as [ExactNumber, number]
    expect(big.source).toBe('12345678901234567890')
    expect(small).toBe(5)
  })
})

describe('response content', () => {
  it('chooses a language and preview from the content type', () => {
    const problem = response({ headers: [['Content-Type', 'Application/Problem+JSON; a=b']] })
    expect(editorLanguage(mimeType(problem))).toBe('json')
    expect([editorLanguage('text/xml'), editorLanguage('text/csv')]).toEqual(['xml', 'plaintext'])
    expect([previewKind('image/png'), previewKind('text/html'), previewKind('text/css')]).toEqual([
      'image',
      'html',
      undefined,
    ])
  })

  it('reads cookies from Set-Cookie headers', () => {
    const headers: [string, string][] = [['Set-Cookie', 'a=b=c; Path=/; HttpOnly']]
    expect(responseCookies(response({ headers }))).toEqual([
      { name: 'a', value: 'b=c', attributes: 'Path=/; HttpOnly' },
    ])
  })
})
