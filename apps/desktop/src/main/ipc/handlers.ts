import { app } from 'electron'
import { IPC_CHANNELS, type Progress } from '@flitzer/contracts'
import type { HttpEngine } from '@flitzer/engine'
import type { AppConfig } from '../config'
import type { Logger } from '../logger'
import type { IpcHandlers } from './handle'

export function createHandlers(options: {
  config: AppConfig
  logger: Logger
  engine: HttpEngine
  sendProgress: (progress: Progress) => void
  /** Shows the file dialog and returns the chosen path. */
  chooseFile: () => Promise<string | undefined>
}): IpcHandlers {
  const { config, logger, engine, sendProgress, chooseFile } = options

  return {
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
      const filePath = await chooseFile()
      return filePath ? engine.registerFile(filePath) : null
    },
    [IPC_CHANNELS.listCookies]: () => engine.listCookies(),
    [IPC_CHANNELS.clearCookies]: async () => {
      await engine.clearCookies()
      return undefined
    },
  }
}
