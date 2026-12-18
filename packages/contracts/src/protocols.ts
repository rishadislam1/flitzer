/** WebSocket, Socket.IO, Server-Sent Events and gRPC connections. */
import { z } from 'zod'
import { fileRefSchema } from './http'

export const PROTOCOL_KINDS = ['websocket', 'socketio', 'sse', 'grpc'] as const
export type ProtocolKind = (typeof PROTOCOL_KINDS)[number]

const MAX_MESSAGE = 4_000_000
const message = z.string().max(MAX_MESSAGE)
const short = z.string().max(1_000)

/** What a protocol tab holds besides URL, headers, parameters and authorization. */
export const protocolConfigSchema = z.strictObject({
  kind: z.enum(PROTOCOL_KINDS),
  /** The message being written; for gRPC, the request message as JSON. */
  message,
  /** Socket.IO: the event name to emit. */
  event: short,
  /** Socket.IO: ask the server to acknowledge. */
  ack: z.boolean(),
  /** Socket.IO: JSON sent as the handshake `auth` object. */
  authPayload: z.string().max(64_000),
  /** Socket.IO: the server's mount path. */
  socketPath: short,
  /** WebSocket: comma-separated subprotocols to offer. */
  subprotocols: short,
  /** SSE: connect again when the stream ends. */
  reconnect: z.boolean(),
  /** gRPC: `package.Service` and the method name. */
  service: short,
  method: short,
  /** gRPC: a .proto file; without one the server is asked by reflection. */
  protoFile: fileRefSchema.optional(),
})

const pairs = z.array(z.strictObject({ name: short, value: z.string().max(64_000) })).max(200)

const target = {
  url: z.string().min(1).max(16_000),
  headers: pairs,
  verifyTls: z.boolean(),
  protoFileId: z.string().max(100).nullable(),
}

/** A connection to open: variables resolved, authorization already in headers or query. */
export const connectRequestSchema = z.strictObject({
  ...target,
  connectionId: z.uuid(),
  kind: z.enum(PROTOCOL_KINDS),
  query: pairs,
  timeoutMs: z.int().min(0).max(600_000),
  subprotocols: z.array(short).max(20),
  authPayload: z.string().max(64_000),
  socketPath: short,
  reconnect: z.boolean(),
  service: short,
  method: short,
  /** gRPC: the first request message. */
  message,
})

export const sendRequestSchema = z.strictObject({
  connectionId: z.uuid(),
  data: message,
  event: short,
  ack: z.boolean(),
})

export const connectionIdSchema = z.strictObject({ connectionId: z.uuid() })

export const connectionEventSchema = z.strictObject({
  connectionId: z.uuid(),
  /** Increases with every event of one connection. */
  seq: z.int(),
  at: z.string(),
  type: z.enum(['open', 'message', 'info', 'error', 'close']),
  direction: z.enum(['in', 'out']).optional(),
  /** An event name, a status or a message kind. */
  label: z.string().optional(),
  data: z.string(),
  /** The size before cutting, in characters. */
  size: z.int(),
  truncated: z.boolean().optional(),
})

export const describeRequestSchema = z.strictObject(target)

export const grpcMethodSchema = z.strictObject({
  name: z.string(),
  clientStream: z.boolean(),
  serverStream: z.boolean(),
  /** An example request message as JSON. */
  template: z.string(),
})

export const grpcDescriptionSchema = z.strictObject({
  source: z.enum(['proto', 'reflection']),
  services: z.array(z.strictObject({ name: z.string(), methods: z.array(grpcMethodSchema) })),
})

export type ProtocolConfig = z.infer<typeof protocolConfigSchema>
export type ConnectRequest = z.infer<typeof connectRequestSchema>
export type SendRequest = z.infer<typeof sendRequestSchema>
export type ConnectionEvent = z.infer<typeof connectionEventSchema>
export type DescribeRequest = z.infer<typeof describeRequestSchema>
export type GrpcDescription = z.infer<typeof grpcDescriptionSchema>
export type GrpcMethod = z.infer<typeof grpcMethodSchema>
