import { z } from 'zod'

export const HTTP_REQUEST_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const

/** Largest slice of a stored response body that one IPC call may return. */
export const MAX_BODY_CHUNK = 1024 * 1024
/** Largest request body accepted over IPC, in characters. */
export const MAX_REQUEST_BODY = 20 * 1024 * 1024
/** Largest file, or whole multipart form, that can be uploaded. It is held in memory. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

const nameValue = z.strictObject({
  name: z.string().max(1_000),
  value: z.string().max(64_000),
})

const formPart = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('text'),
    name: z.string().max(1_000),
    value: z.string().max(1_000_000),
  }),
  z.strictObject({ kind: z.literal('file'), name: z.string().max(1_000), fileId: z.uuid() }),
])

export const fileRefSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  sizeBytes: z.int(),
  contentType: z.string(),
})

export const requestBodySchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('none') }),
  // JSON, XML and raw text are all text: the content type tells them apart.
  z.strictObject({
    type: z.literal('text'),
    content: z.string().max(MAX_REQUEST_BODY),
    contentType: z.string().max(200),
  }),
  z.strictObject({ type: z.literal('urlencoded'), fields: z.array(nameValue).max(1_000) }),
  z.strictObject({
    type: z.literal('binary'),
    base64: z.base64().max(MAX_REQUEST_BODY),
    contentType: z.string().max(200),
  }),
  // Files are referred to by the id returned when the user chose them.
  z.strictObject({
    type: z.literal('file'),
    fileId: z.uuid(),
    contentType: z.string().max(200),
  }),
  z.strictObject({ type: z.literal('multipart'), parts: z.array(formPart).max(200) }),
])

export const requestSettingsSchema = z.strictObject({
  /** Deadline for the whole exchange, redirects included. 0 means none. */
  timeoutMs: z.int().min(0).max(600_000),
  followRedirects: z.boolean(),
  maxRedirects: z.int().min(0).max(20),
  verifyTls: z.boolean(),
  useCookies: z.boolean(),
  /** An HTTP or HTTPS proxy, such as http://user:password@127.0.0.1:8080. */
  proxyUrl: z.string().max(2_000).nullable(),
})

export const httpRequestSchema = z.strictObject({
  executionId: z.uuid(),
  method: z.enum(HTTP_REQUEST_METHODS),
  url: z.string().min(1).max(16_000),
  query: z.array(nameValue).max(1_000),
  headers: z.array(nameValue).max(500),
  body: requestBodySchema,
  settings: requestSettingsSchema,
})

const headerPairs = z.array(z.tuple([z.string(), z.string()]))
const milliseconds = z.number().nonnegative()

/** Phases of the final hop. A phase that did not happen, such as TLS over HTTP, is null. */
export const timingsSchema = z.strictObject({
  dnsMs: milliseconds.nullable(),
  connectMs: milliseconds.nullable(),
  tlsMs: milliseconds.nullable(),
  firstByteMs: milliseconds,
  downloadMs: milliseconds,
  /** From the start of the first hop to the last byte. */
  totalMs: milliseconds,
})

export const tlsInfoSchema = z.strictObject({
  protocol: z.string(),
  cipher: z.string(),
  authorized: z.boolean(),
  authorizationError: z.string().nullable(),
  subject: z.string(),
  issuer: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
})

export const httpResponseSchema = z.strictObject({
  status: z.int(),
  statusText: z.string(),
  /** Set for 4xx and 5xx. The exchange itself still succeeded. */
  httpError: z.enum(['client', 'server']).nullable(),
  httpVersion: z.string(),
  url: z.string(),
  headers: headerPairs,
  requestHeaders: headerPairs,
  redirects: z.array(z.strictObject({ status: z.int(), url: z.string(), location: z.string() })),
  body: z.strictObject({
    id: z.uuid(),
    /** The first part of the decoded body. `base64` is used when it is not valid UTF-8. */
    preview: z.string(),
    encoding: z.enum(['utf8', 'base64']),
    previewTruncated: z.boolean(),
    /** Decoded bytes held for reading. */
    sizeBytes: z.int(),
    /** Set when the download stopped at the size limit. */
    incomplete: z.boolean(),
  }),
  sizes: z.strictObject({
    requestHeaderBytes: z.int(),
    requestBodyBytes: z.int(),
    responseHeaderBytes: z.int(),
    /** Body bytes as received, before decompression. */
    responseWireBytes: z.int(),
  }),
  timings: timingsSchema,
  tls: tlsInfoSchema.nullable(),
  viaProxy: z.boolean(),
})

export const HTTP_ERROR_CODES = [
  'INVALID_REQUEST',
  'DNS',
  'CONNECTION',
  'TLS',
  'TIMEOUT',
  'CANCELLED',
  'PROXY',
  'TOO_MANY_REDIRECTS',
  'PROTOCOL',
  'RESPONSE_BODY',
  'UNKNOWN',
] as const

export const REQUEST_PHASES = ['dns', 'connect', 'tls', 'response', 'download'] as const

export const httpErrorSchema = z.strictObject({
  code: z.enum(HTTP_ERROR_CODES),
  message: z.string(),
  /** How far the exchange got. */
  phase: z.enum(REQUEST_PHASES).nullable(),
  /** The system or OpenSSL code, such as ECONNREFUSED. */
  cause: z.string().nullable(),
})

export const executionResultSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('completed'), response: httpResponseSchema }),
  z.strictObject({ status: z.literal('failed'), error: httpErrorSchema }),
])

export const progressSchema = z.strictObject({
  executionId: z.uuid(),
  stage: z.enum(['sending', 'waiting', 'receiving']),
  receivedBytes: z.int(),
})

export const cancelRequestSchema = z.strictObject({ executionId: z.uuid() })
export const cancelResultSchema = z.strictObject({ cancelled: z.boolean() })

export const readBodyRequestSchema = z.strictObject({
  bodyId: z.uuid(),
  offset: z.int().min(0),
  length: z.int().min(1).max(MAX_BODY_CHUNK),
})
export const readBodyResultSchema = z.strictObject({ base64: z.string(), totalBytes: z.int() })

export const cookieSchema = z.strictObject({
  name: z.string(),
  value: z.string(),
  domain: z.string(),
  path: z.string(),
  expires: z.string().nullable(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
})

export type FileRef = z.infer<typeof fileRefSchema>
export type HttpRequest = z.infer<typeof httpRequestSchema>
export type HttpMethodName = HttpRequest['method']
export type RequestSettings = HttpRequest['settings']
export type NameValue = z.infer<typeof nameValue>
export type HttpResponse = z.infer<typeof httpResponseSchema>
export type HttpError = z.infer<typeof httpErrorSchema>
export type HttpErrorCode = HttpError['code']
export type RequestPhase = (typeof REQUEST_PHASES)[number]
export type Timings = z.infer<typeof timingsSchema>
export type TlsInfo = z.infer<typeof tlsInfoSchema>
export type ExecutionResult = z.infer<typeof executionResultSchema>
export type Progress = z.infer<typeof progressSchema>
export type StoredCookie = z.infer<typeof cookieSchema>
