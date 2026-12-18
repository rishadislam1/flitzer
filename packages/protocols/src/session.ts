/** What every protocol client looks like to the rest of the app. */
import type { ConnectionEvent, ConnectRequest } from '@flitzer/contracts'
import type { Agent } from 'node:http'

export type EventInput = Pick<ConnectionEvent, 'type' | 'data'> &
  Partial<Pick<ConnectionEvent, 'direction' | 'label' | 'size' | 'truncated'>>

/** A client reports everything through this; `close` ends the connection and is final. */
export type Emit = (event: EventInput) => void

export interface Outgoing {
  data: string
  event: string
  ack: boolean
}

export interface Session {
  /** Throws with a message for the user when it cannot be sent. */
  send(message: Outgoing): void
  /** gRPC: no more request messages. */
  end?(): void
  close(): void
}

export interface SessionDeps {
  /** Where a chosen .proto file is on disk. */
  protoPath?: string
  /** Routes the connection through a proxy. gRPC reads the https_proxy variable instead. */
  agent?: Agent
}

export type OpenSession = (request: ConnectRequest, emit: Emit, deps: SessionDeps) => Session

/** A message for the user. */
export class ProtocolError extends Error {
  override name = 'ProtocolError'
}

export const errorText = (error: unknown): string =>
  error instanceof AggregateError
    ? error.errors.map(errorText).join('; ')
    : error instanceof Error
      ? error.message || error.name
      : String(error)

/** Checks the scheme and adds the query parameters. */
export function webUrl(address: string, query: ConnectRequest['query'], schemes: string[]): URL {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    throw new ProtocolError('The URL is not valid.')
  }
  if (!schemes.includes(url.protocol)) {
    const allowed = schemes.map((scheme) => `${scheme}//`).join(', ')
    throw new ProtocolError(`The URL must start with one of: ${allowed}`)
  }
  for (const { name, value } of query) url.searchParams.append(name, value)
  return url
}

/** Later values of a repeated header are joined, as HTTP allows. */
export function headerRecord(headers: ConnectRequest['headers']): Record<string, string> {
  const record: Record<string, string> = {}
  for (const { name, value } of headers) {
    const key = name.toLowerCase()
    record[key] = Object.hasOwn(record, key) ? `${record[key]}, ${value}` : value
  }
  return record
}
