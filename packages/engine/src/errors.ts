/** Turns Node, OpenSSL and zlib failures into one small set of codes the interface can explain. */
import type { HttpError, HttpErrorCode, RequestPhase } from '@apiforge/contracts'

export class EngineError extends Error {
  readonly code: HttpErrorCode
  readonly phase: RequestPhase | null
  readonly causeCode: string | null

  constructor(
    code: HttpErrorCode,
    message: string,
    phase: RequestPhase | null = null,
    causeCode: string | null = null,
  ) {
    super(message)
    this.name = 'EngineError'
    this.code = code
    this.phase = phase
    this.causeCode = causeCode
  }

  toJSON(): HttpError {
    return { code: this.code, message: this.message, phase: this.phase, cause: this.causeCode }
  }
}

const DNS = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'ENODATA', 'ESERVFAIL'])
const CONNECTION = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EADDRNOTAVAIL',
  'EACCES',
  'EPIPE',
  'ETIMEDOUT',
])
const TLS = /CERT|SSL|TLS|EPROTO|UNABLE_TO|SELF_SIGNED|ALTNAME/

const MESSAGES: Partial<Record<HttpErrorCode, string>> = {
  DNS: 'The host name could not be resolved',
  CONNECTION: 'Could not connect to the server',
  TLS: 'The secure connection could not be established',
  PROTOCOL: 'The server sent a response that is not valid HTTP',
  RESPONSE_BODY: 'The response body could not be decoded',
  INVALID_REQUEST: 'The request is not valid',
  UNKNOWN: 'The request failed',
}

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  // Trying several addresses in turn reports them together.
  if (error instanceof AggregateError) return errorCode(error.errors[0])
  const { code } = error as { code?: unknown }
  return typeof code === 'string' ? code : null
}

function categorize(cause: string | null, phase: RequestPhase | null): HttpErrorCode {
  if (!cause) return phase === 'tls' ? 'TLS' : 'UNKNOWN'
  if (cause.startsWith('HPE_')) return 'PROTOCOL'
  if (cause.startsWith('Z_') || cause.includes('BROTLI') || cause.startsWith('ZSTD')) {
    return 'RESPONSE_BODY'
  }
  if (cause.startsWith('ERR_INVALID_') || cause === 'ERR_HTTP_INVALID_HEADER_VALUE') {
    return 'INVALID_REQUEST'
  }
  if (DNS.has(cause)) return 'DNS'
  if (TLS.test(cause)) return 'TLS'
  if (CONNECTION.has(cause)) return phase === 'tls' ? 'TLS' : 'CONNECTION'
  return 'UNKNOWN'
}

export function classifyError(error: unknown, phase: RequestPhase | null): EngineError {
  if (error instanceof EngineError) return error
  const cause = errorCode(error)
  const code = categorize(cause, phase)
  const detail = error instanceof Error && error.message ? error.message : cause
  const summary = MESSAGES[code] ?? 'The request failed'
  return new EngineError(code, detail ? `${summary}: ${detail}` : summary, phase, cause)
}
