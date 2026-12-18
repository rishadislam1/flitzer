/** gRPC with messages written as JSON. Services come from a .proto file or reflection. */
import type { DescribeRequest, GrpcDescription } from '@flitzer/contracts'
import * as grpc from '@grpc/grpc-js'
import * as protoLoader from '@grpc/proto-loader'
import path from 'node:path'
import { LOAD_OPTIONS, reflect } from './reflection'
import {
  errorText,
  headerRecord,
  ProtocolError,
  type OpenSession,
  type SessionDeps,
} from './session'

type Method = protoLoader.MethodDefinition<object, object>
type Services = Map<string, Map<string, Method>>

const MAX_MESSAGE = 16 * 1024 * 1024

/** `grpc://` is plain text, `grpcs://` is TLS; a bare address is TLS unless it is this computer. */
export function grpcTarget(url: string): { address: string; secure: boolean } {
  const match = /^(?:([a-z]+):\/\/)?([^/?#]+)\/?$/i.exec(url.trim())
  if (!match) throw new ProtocolError('Enter the address as host:port, without a path.')
  const scheme = match[1]?.toLowerCase()
  const address = match[2]!
  if (scheme && !['grpc', 'grpcs', 'http', 'https'].includes(scheme)) {
    throw new ProtocolError('The address must start with grpc:// or grpcs://.')
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(address)
  return { address, secure: scheme ? scheme === 'grpcs' || scheme === 'https' : !local }
}

function createClient(url: string, verifyTls: boolean): grpc.Client {
  const { address, secure } = grpcTarget(url)
  const credentials = secure
    ? grpc.credentials.createSsl(null, null, null, { rejectUnauthorized: verifyTls })
    : grpc.credentials.createInsecure()
  return new grpc.Client(address, credentials, {
    'grpc.max_receive_message_length': MAX_MESSAGE,
  })
}

function toMetadata(headers: DescribeRequest['headers']): grpc.Metadata {
  const metadata = new grpc.Metadata()
  for (const [name, value] of Object.entries(headerRecord(headers))) {
    try {
      metadata.add(name, name.endsWith('-bin') ? Buffer.from(value, 'base64') : value)
    } catch (error) {
      throw new ProtocolError(`Metadata "${name}": ${errorText(error)}`)
    }
  }
  return metadata
}

async function loadDefinition(
  request: DescribeRequest,
  client: grpc.Client,
  deps: SessionDeps,
  timeoutMs: number,
): Promise<protoLoader.PackageDefinition> {
  if (!request.protoFileId) return reflect(client, toMetadata(request.headers), timeoutMs)
  if (!deps.protoPath) throw new ProtocolError('Choose the .proto file again.')
  try {
    return await protoLoader.load(deps.protoPath, {
      ...LOAD_OPTIONS,
      includeDirs: [path.dirname(deps.protoPath)],
    })
  } catch (error) {
    throw new ProtocolError(`The .proto file could not be read: ${errorText(error)}`)
  }
}

interface Field {
  name: string
  label: string
  type: string
  typeName: string
}

interface TypeInfo {
  type?: { field?: Field[] }
}

/** Finds a type named as a field names it, looking outwards from where it is used. */
function lookup(definition: protoLoader.PackageDefinition, name: string, scope: string) {
  const bare = name.replace(/^\./, '')
  const parts = scope.split('.')
  for (let i = parts.length; i >= 0; i--) {
    const key = [...parts.slice(0, i), bare].join('.')
    const found = definition[key]
    if (found) return { key, info: found as unknown as TypeInfo & { type?: { value?: unknown } } }
  }
  return undefined
}

/** An example message with every field, to be filled in. */
function template(
  definition: protoLoader.PackageDefinition,
  info: TypeInfo,
  scope: string,
  depth = 0,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const field of info.type?.field ?? []) {
    let value: unknown
    if (field.type === 'TYPE_STRING' || field.type === 'TYPE_BYTES') value = ''
    else if (field.type === 'TYPE_BOOL') value = false
    else if (field.type === 'TYPE_ENUM') {
      const found = lookup(definition, field.typeName, scope)
      const values = (found?.info.type as { value?: { name: string }[] } | undefined)?.value
      value = values?.[0]?.name ?? 0
    } else if (field.type === 'TYPE_MESSAGE') {
      const found = depth < 3 ? lookup(definition, field.typeName, scope) : undefined
      value = found ? template(definition, found.info, found.key, depth + 1) : {}
    } else value = 0
    result[field.name] = field.label === 'LABEL_REPEATED' ? [value] : value
  }
  return result
}

function services(definition: protoLoader.PackageDefinition): Services {
  const found: Services = new Map()
  for (const [name, entry] of Object.entries(definition)) {
    if ('format' in entry) continue
    const methods = new Map<string, Method>()
    for (const [method, value] of Object.entries(entry)) {
      methods.set(method, value as unknown as Method)
    }
    if (methods.size) found.set(name, methods)
  }
  return found
}

const scopeOf = (service: string) => service.split('.').slice(0, -1).join('.')

export async function describeGrpc(
  request: DescribeRequest,
  deps: SessionDeps = {},
): Promise<GrpcDescription> {
  const client = createClient(request.url, request.verifyTls)
  try {
    const definition = await loadDefinition(request, client, deps, 15_000)
    return {
      source: request.protoFileId ? 'proto' : 'reflection',
      services: [...services(definition)].map(([name, methods]) => ({
        name,
        methods: [...methods].map(([method, info]) => {
          const type = info.requestType as unknown as TypeInfo & { type?: { name?: string } }
          return {
            name: method,
            clientStream: info.requestStream,
            serverStream: info.responseStream,
            template: JSON.stringify(template(definition, type, scopeOf(name)), null, 2),
          }
        }),
      })),
    }
  } catch (error) {
    throw new ProtocolError(errorText(error))
  } finally {
    client.close()
  }
}

function parseMessage(text: string, method: Method): { value: object; unknown: string[] } {
  let value: unknown
  try {
    value = JSON.parse(text.trim() || '{}')
  } catch (error) {
    throw new ProtocolError(`The message is not valid JSON: ${errorText(error)}`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProtocolError('The message must be a JSON object.')
  }
  // Protobuf drops fields it does not know; say so rather than send less than was typed.
  const fields = (method.requestType as unknown as TypeInfo).type?.field ?? []
  const known = new Set(fields.map((field) => field.name))
  return { value, unknown: Object.keys(value).filter((key) => !known.has(key)) }
}

export const openGrpc: OpenSession = (request, emit, deps) => {
  const client = createClient(request.url, request.verifyTls)
  const metadata = toMetadata(request.headers)
  let call: grpc.ClientWritableStream<object> | grpc.ClientDuplexStream<object, object> | undefined
  let cancel: (() => void) | undefined
  let method: Method | undefined
  let closed = false

  const finish = (label: string, data: string) => {
    if (closed) return
    closed = true
    client.close()
    emit({ type: 'close', label, data })
  }
  const status = (code: grpc.status, details: string) => {
    const name = grpc.status[code] ?? String(code)
    if (code !== grpc.status.OK) emit({ type: 'error', label: name, data: details || name })
    finish(name, `Finished with ${code} ${name}`)
  }
  const received = (value: object) =>
    emit({ type: 'message', direction: 'in', data: JSON.stringify(value, null, 2) })

  const write = (text: string) => {
    const { value, unknown } = parseMessage(text, method!)
    if (unknown.length) {
      emit({ type: 'info', data: `Not in the message type, so not sent: ${unknown.join(', ')}` })
    }
    // Fails here, not later, when a value does not fit its field.
    try {
      method!.requestSerialize(value)
    } catch (error) {
      throw new ProtocolError(`The message does not fit its type: ${errorText(error)}`)
    }
    emit({ type: 'message', direction: 'out', data: JSON.stringify(value, null, 2) })
    return value
  }

  const start = async () => {
    const definition = await loadDefinition(request, client, deps, request.timeoutMs)
    if (closed) return
    method = services(definition).get(request.service)?.get(request.method)
    if (!method) {
      throw new ProtocolError(`There is no method ${request.service}/${request.method}.`)
    }
    const { path: name, requestSerialize: out, responseDeserialize: back } = method
    // The timeout bounds single calls; a stream may stay open as long as it likes.
    const streaming = method.requestStream || method.responseStream
    const options: grpc.CallOptions =
      streaming || !request.timeoutMs ? {} : { deadline: Date.now() + request.timeoutMs }
    const unary: grpc.requestCallback<object> = (error, value) => {
      if (value) received(value)
      if (error) status(error.code, error.details)
    }

    emit({ type: 'open', data: `Calling ${request.service}/${request.method}` })
    let made: grpc.ClientUnaryCall | grpc.ClientReadableStream<object>
    if (!method.requestStream) {
      const value = write(request.message)
      made = method.responseStream
        ? client.makeServerStreamRequest(name, out, back, value, metadata, options)
        : client.makeUnaryRequest(name, out, back, value, metadata, options, unary)
    } else if (!method.responseStream) {
      const stream = client.makeClientStreamRequest(name, out, back, metadata, options, unary)
      call = stream
      made = stream as unknown as grpc.ClientReadableStream<object>
    } else {
      const stream = client.makeBidiStreamRequest(name, out, back, metadata, options)
      call = stream
      made = stream
    }
    cancel = () => made.cancel()
    if (method.responseStream) (made as grpc.ClientReadableStream<object>).on('data', received)
    // Errors arrive as the status too.
    ;(made as grpc.ClientReadableStream<object>).on('error', () => {})
    made.on('status', (result: grpc.StatusObject) => status(result.code, result.details))
  }

  start().catch((error) => {
    emit({ type: 'error', data: errorText(error) })
    finish('failed', 'Not sent')
  })

  return {
    send({ data }) {
      if (!call) {
        throw new ProtocolError(
          method ? 'This method takes a single message.' : 'The call has not started yet.',
        )
      }
      call.write(write(data))
    },
    end() {
      call?.end()
    },
    close() {
      cancel?.()
      finish('CANCELLED', 'Cancelled')
    },
  }
}
