import { app } from 'electron'
import {
  CLOUD_OPERATIONS,
  cloudChannel,
  DATA_OPERATIONS,
  dataChannel,
  DEVELOPER_OPERATIONS,
  developerChannel,
  IPC_CHANNELS,
  type Progress,
} from '@flitzer/contracts'
import type { HttpEngine } from '@flitzer/engine'
import type { Storage } from '@flitzer/storage'
import { writeFile } from 'node:fs/promises'
import type { CloudService } from '../cloud/service'
import type { DeveloperHandlers } from '../developer/service'
import type { AppConfig } from '../config'
import type { ConnectionHost } from '../connections'
import type { FileDialogs } from '../dialogs'
import type { MockHost } from '../mocks'
import type { ScriptHost } from '../scripts/host'
import type { Logger } from '../logger'
import { createDataHandlers } from './data'
import type { IpcHandlers } from './handle'

export function createHandlers(options: {
  config: AppConfig
  logger: Logger
  engine: HttpEngine
  sendProgress: (progress: Progress) => void
  storage: Storage
  dialogs: FileDialogs
  scripts: ScriptHost
  mocks: MockHost
  connections: ConnectionHost
  cloud: CloudService
  developer: DeveloperHandlers
}): IpcHandlers {
  const { config, logger, engine, sendProgress, storage, dialogs, scripts, mocks, connections } =
    options

  const cloudHandlers = Object.fromEntries(
    CLOUD_OPERATIONS.map((operation) => [
      cloudChannel(operation),
      options.cloud.handlers[operation],
    ]),
  ) as unknown as Pick<
    IpcHandlers,
    ReturnType<typeof cloudChannel<(typeof CLOUD_OPERATIONS)[number]>>
  >

  const developerHandlers = Object.fromEntries(
    DEVELOPER_OPERATIONS.map((operation) => [
      developerChannel(operation),
      // These two add a collection, which may be one to synchronize.
      operation === 'restoreVersion' || operation === 'gitLoad'
        ? async (request: never) => {
            const response = await options.developer[operation](request)
            options.cloud.schedule()
            return response
          }
        : options.developer[operation],
    ]),
  ) as unknown as Pick<
    IpcHandlers,
    ReturnType<typeof developerChannel<(typeof DEVELOPER_OPERATIONS)[number]>>
  >

  // After anything that may have changed shared data, synchronize shortly.
  const data = createDataHandlers(storage, dialogs, mocks)
  const reading =
    /^(load|get|list|export|isTrusted|addHistory|addConnection|finishConnection|deleteHistory|deleteConnection|setSetting)/
  for (const operation of DATA_OPERATIONS) {
    if (reading.test(operation)) continue
    const channel = dataChannel(operation)
    const run = data[channel] as (request: unknown) => unknown
    ;(data as Record<string, unknown>)[channel] = async (request: unknown) => {
      const response = await run(request)
      options.cloud.schedule()
      return response
    }
  }

  return {
    ...data,
    ...cloudHandlers,
    ...developerHandlers,
    [IPC_CHANNELS.startMock]: ({ collectionId, config }) => mocks.start(collectionId, config),
    [IPC_CHANNELS.stopMock]: async ({ collectionId }) => {
      await mocks.stop(collectionId)
      return undefined
    },
    [IPC_CHANNELS.listMocks]: () => mocks.list(),
    [IPC_CHANNELS.openConnection]: async (request) => {
      await connections.open(request)
      return undefined
    },
    [IPC_CHANNELS.sendConnection]: ({ connectionId, data, event, ack }) =>
      void connections.send(connectionId, { data, event, ack }),
    [IPC_CHANNELS.endConnection]: ({ connectionId }) => void connections.end(connectionId),
    [IPC_CHANNELS.closeConnection]: ({ connectionId }) => void connections.close(connectionId),
    [IPC_CHANNELS.describeGrpc]: (request) => connections.describe(request),
    [IPC_CHANNELS.getAppInfo]: () => ({
      name: app.getName(),
      version: app.getVersion(),
      environment: config.environment,
      platform: process.platform,
      versions: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
      },
    }),
    [IPC_CHANNELS.reportRendererError]: ({ message, stack }) => {
      logger.error(`Renderer error: ${message}`, stack)
      return undefined
    },
    [IPC_CHANNELS.executeRequest]: async (request) => {
      const { executionId } = request
      const result = await engine.execute(request, (progress) =>
        sendProgress({ executionId, ...progress }),
      )
      // Log the outcome only: URLs, headers and bodies can hold secrets.
      logger.debug(
        `Request ${executionId}: ${
          result.status === 'completed' ? result.response.status : result.error.code
        }`,
      )
      return result
    },
    [IPC_CHANNELS.cancelRequest]: ({ executionId }) => ({
      cancelled: engine.cancel(executionId),
    }),
    [IPC_CHANNELS.readResponseBody]: async ({ bodyId, offset, length }) => {
      const { data, totalBytes } = await engine.readBody(bodyId, offset, length)
      return { base64: data.toString('base64'), totalBytes }
    },
    [IPC_CHANNELS.pickFile]: async () => {
      const filePath = await dialogs.open()
      return filePath ? engine.registerFile(filePath) : null
    },
    [IPC_CHANNELS.runScript]: (run) => scripts.run(run),
    [IPC_CHANNELS.cancelScript]: ({ executionId }) => {
      scripts.cancel(executionId)
      return undefined
    },
    [IPC_CHANNELS.saveReport]: async ({ format, name, content }) => {
      const file = await dialogs.saveAs(name, format, [
        { name: format.toUpperCase(), extensions: [format] },
      ])
      if (!file) return false
      await writeFile(file, content, 'utf8')
      return true
    },
    [IPC_CHANNELS.listCookies]: () => engine.listCookies(),
    [IPC_CHANNELS.clearCookies]: async () => {
      await engine.clearCookies()
      return undefined
    },
  }
}
