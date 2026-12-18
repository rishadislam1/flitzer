import { app } from 'electron'
import { IPC_CHANNELS } from '@apiforge/contracts'
import type { AppConfig } from '../config'
import type { Logger } from '../logger'
import type { IpcHandlers } from './handle'

export function createHandlers(config: AppConfig, logger: Logger): IpcHandlers {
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
  }
}
