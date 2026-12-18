import { describe, expect, it } from 'vitest'
import { redactRequest, toCurl, toFetch, toHar } from './export'

const request = {
  method: 'POST',
  url: 'https://user:pw@api.test/a?token=abc&page=2',
  headers: [
    ['Authorization', 'Bearer abc.def'],
    ['Content-Type', 'application/json'],
  ] as [string, string][],
  body: '{"password":"hunter2","name":"O\'Brien"}',
}

describe('request export', () => {
  it('redacts credentials in the address, headers and body', () => {
    const clean = redactRequest(request)
    const all = JSON.stringify(clean)
    for (const secret of ['pw@', 'abc', 'hunter2']) expect(all).not.toContain(secret)
    expect(clean.url).toBe('https://api.test/a?token=REDACTED&page=2')
    expect(all).toContain("O'Brien")
  })

  it('quotes for a shell so that nothing in a value is run', () => {
    const curl = toCurl({ ...request, body: "'; rm -rf / #" })
    expect(curl).toContain(`--data-raw ''\\''; rm -rf / #'`)
    expect(toFetch(request)).toContain('"method": "POST"')
  })

  it('writes an HTTP archive', () => {
    const har = JSON.parse(toHar(redactRequest(request), null, '2026-01-01T00:00:00Z'))
    expect(har.log.version).toBe('1.2')
    expect(har.log.entries[0].request.queryString).toContainEqual({ name: 'page', value: '2' })
  })
})
