/** Shared by the renderer tests. */
import type { HttpResponse } from '@flitzer/contracts'

export function response(overrides: Partial<HttpResponse> = {}): HttpResponse {
  return {
    status: 200,
    statusText: 'OK',
    httpError: null,
    httpVersion: '1.1',
    url: 'http://api.test/',
    headers: [['content-type', 'application/json']],
    requestHeaders: [],
    redirects: [],
    body: {
      id: crypto.randomUUID(),
      preview: '{"id":12345678901234567890,"tags":["a"]}',
      encoding: 'utf8',
      previewTruncated: false,
      sizeBytes: 2048,
      incomplete: false,
    },
    sizes: {
      requestHeaderBytes: 1,
      requestBodyBytes: 0,
      responseHeaderBytes: 1,
      responseWireBytes: 2048,
    },
    timings: {
      dnsMs: 1,
      connectMs: 2,
      tlsMs: null,
      firstByteMs: 5,
      downloadMs: 1,
      totalMs: 12,
    },
    tls: null,
    viaProxy: false,
    ...overrides,
  }
}
