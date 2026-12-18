import { z } from 'zod'
import {
  CLOUD_OPERATIONS,
  cloudChannel,
  DATA_OPERATIONS,
  dataChannel,
  DEVELOPER_OPERATIONS,
  developerChannel,
  IPC_CHANNELS,
  type DataOperation,
} from './channels'
import {
  cloudContract,
  type CloudContract,
  type CloudOperation,
  type CloudRequest,
  type CloudResponse,
  type CloudState,
} from './cloud'
import {
  developerContract,
  type DeveloperContract,
  type DeveloperOperation,
  type DeveloperRequest,
  type DeveloperResponse,
} from './developer'
import { dataContract, type DataContract, type DataRequest, type DataResponse } from './data'
import {
  cancelRequestSchema,
  cancelResultSchema,
  cookieSchema,
  executionResultSchema,
  fileRefSchema,
  httpRequestSchema,
  readBodyRequestSchema,
  readBodyResultSchema,
  type ExecutionResult,
  type FileRef,
  type HttpRequest,
  type Progress,
  type StoredCookie,
} from './http'
import {
  reportSchema,
  scriptCancelSchema,
  scriptResultSchema,
  scriptRunSchema,
  type Report,
  type ScriptResult,
  type ScriptRun,
} from './scripts'
import type { MockConfig } from './data'
import {
  connectionIdSchema,
  connectRequestSchema,
  describeRequestSchema,
  grpcDescriptionSchema,
  sendRequestSchema,
  type ConnectionEvent,
  type ConnectRequest,
  type DescribeRequest,
  type GrpcDescription,
  type SendRequest,
} from './protocols'
import { mockStartSchema, mockStatusSchema, mockStopSchema, type MockStatus } from './mocks'

export const appInfoSchema = z.strictObject({
  name: z.string(),
  version: z.string(),
  environment: z.enum(['development', 'production']),
  platform: z.string(),
  versions: z.strictObject({ electron: z.string(), chrome: z.string(), node: z.string() }),
})

export const rendererErrorSchema = z.strictObject({
  message: z.string().max(2_000),
  stack: z.string().max(10_000).optional(),
})

type DataChannels = { [K in DataOperation as `data:${K}`]: DataContract[K] }
const dataChannels = Object.fromEntries(
  DATA_OPERATIONS.map((operation) => [dataChannel(operation), dataContract[operation]]),
) as DataChannels

type DeveloperChannels = {
  [K in DeveloperOperation as `developer:${K}`]: DeveloperContract[K]
}
const developerChannels = Object.fromEntries(
  DEVELOPER_OPERATIONS.map((operation) => [
    developerChannel(operation),
    developerContract[operation],
  ]),
) as DeveloperChannels

type CloudChannels = { [K in CloudOperation as `cloud:${K}`]: CloudContract[K] }
const cloudChannels = Object.fromEntries(
  CLOUD_OPERATIONS.map((operation) => [cloudChannel(operation), cloudContract[operation]]),
) as CloudChannels

/** The single source of truth for every IPC operation: what goes in and what comes out. */
export const ipcContract = {
  ...dataChannels,
  ...cloudChannels,
  ...developerChannels,
  [IPC_CHANNELS.getAppInfo]: { request: z.undefined(), response: appInfoSchema },
  [IPC_CHANNELS.reportRendererError]: { request: rendererErrorSchema, response: z.undefined() },
  [IPC_CHANNELS.executeRequest]: { request: httpRequestSchema, response: executionResultSchema },
  [IPC_CHANNELS.cancelRequest]: { request: cancelRequestSchema, response: cancelResultSchema },
  [IPC_CHANNELS.readResponseBody]: {
    request: readBodyRequestSchema,
    response: readBodyResultSchema,
  },
  // Opens the system file dialog. The page cannot name a path; null means it was dismissed.
  [IPC_CHANNELS.pickFile]: { request: z.undefined(), response: fileRefSchema.nullable() },
  [IPC_CHANNELS.listCookies]: { request: z.undefined(), response: z.array(cookieSchema) },
  [IPC_CHANNELS.clearCookies]: { request: z.undefined(), response: z.undefined() },
  [IPC_CHANNELS.runScript]: { request: scriptRunSchema, response: scriptResultSchema },
  [IPC_CHANNELS.cancelScript]: { request: scriptCancelSchema, response: z.undefined() },
  // Shows a save dialog; false means it was dismissed.
  [IPC_CHANNELS.saveReport]: { request: reportSchema, response: z.boolean() },
  [IPC_CHANNELS.startMock]: { request: mockStartSchema, response: mockStatusSchema },
  [IPC_CHANNELS.stopMock]: { request: mockStopSchema, response: z.undefined() },
  [IPC_CHANNELS.listMocks]: { request: z.undefined(), response: z.array(mockStatusSchema) },
  [IPC_CHANNELS.openConnection]: { request: connectRequestSchema, response: z.undefined() },
  [IPC_CHANNELS.sendConnection]: { request: sendRequestSchema, response: z.undefined() },
  [IPC_CHANNELS.endConnection]: { request: connectionIdSchema, response: z.undefined() },
  [IPC_CHANNELS.closeConnection]: { request: connectionIdSchema, response: z.undefined() },
  [IPC_CHANNELS.describeGrpc]: { request: describeRequestSchema, response: grpcDescriptionSchema },
} as const

export type IpcContract = typeof ipcContract
export type IpcRequest<C extends keyof IpcContract> = z.infer<IpcContract[C]['request']>
export type IpcResponse<C extends keyof IpcContract> = z.infer<IpcContract[C]['response']>

export type AppInfo = z.infer<typeof appInfoSchema>
export type RendererError = z.infer<typeof rendererErrorSchema>

export type IpcErrorCode = 'FORBIDDEN' | 'INVALID_REQUEST' | 'INTERNAL'

/** Every IPC reply has this shape, so errors cross the boundary without stack traces. */
export type IpcResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: IpcErrorCode; message: string } }

/** The API the preload script exposes on `window.flitzer`. */
export interface FlitzerApi {
  app: {
    getInfo(): Promise<IpcResult<AppInfo>>
    reportError(error: RendererError): Promise<IpcResult<undefined>>
  }
  http: {
    execute(request: HttpRequest): Promise<IpcResult<ExecutionResult>>
    cancel(executionId: string): Promise<IpcResult<{ cancelled: boolean }>>
    readBody(
      bodyId: string,
      offset: number,
      length: number,
    ): Promise<IpcResult<{ base64: string; totalBytes: number }>>
    /**
     * Progress is advisory: it may arrive after the result, so match on `executionId`.
     * Returns a function that stops listening.
     */
    onProgress(listener: (progress: Progress) => void): () => void
  }
  files: {
    pick(): Promise<IpcResult<FileRef | null>>
  }
  /** Runs a user script in the sandbox. */
  scripts: {
    run(run: ScriptRun): Promise<IpcResult<ScriptResult>>
    cancel(executionId: string): Promise<IpcResult<undefined>>
  }
  reports: {
    save(report: Report): Promise<IpcResult<boolean>>
  }
  /** Mock servers on this computer. */
  mocks: {
    start(collectionId: string, config: MockConfig): Promise<IpcResult<MockStatus>>
    stop(collectionId: string): Promise<IpcResult<undefined>>
    list(): Promise<IpcResult<MockStatus[]>>
  }
  /** WebSocket, Socket.IO, Server-Sent Events and gRPC. */
  connections: {
    open(request: ConnectRequest): Promise<IpcResult<undefined>>
    send(request: SendRequest): Promise<IpcResult<undefined>>
    end(connectionId: string): Promise<IpcResult<undefined>>
    close(connectionId: string): Promise<IpcResult<undefined>>
    describeGrpc(request: DescribeRequest): Promise<IpcResult<GrpcDescription>>
    /** What open connections report, in batches. Returns a function that unsubscribes. */
    onEvents(listener: (events: ConnectionEvent[]) => void): () => void
  }
  /** The optional account: team workspaces and synchronization. */
  developer: {
    [K in DeveloperOperation]: (
      request: DeveloperRequest<K>,
    ) => Promise<IpcResult<DeveloperResponse<K>>>
  }
  cloud: {
    [K in CloudOperation]: (request: CloudRequest<K>) => Promise<IpcResult<CloudResponse<K>>>
  } & {
    /** Returns a function that unsubscribes. */
    onState(listener: (state: CloudState) => void): () => void
  }
  /** Local storage. */
  data: { [K in DataOperation]: (request: DataRequest<K>) => Promise<IpcResult<DataResponse<K>>> }
  cookies: {
    list(): Promise<IpcResult<StoredCookie[]>>
    clear(): Promise<IpcResult<undefined>>
  }
}
