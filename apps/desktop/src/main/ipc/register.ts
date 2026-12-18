import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { ipcContract, type IpcContract } from '@apiforge/contracts'
import type { AppConfig } from '../config'
import type { Logger } from '../logger'
import { isAppUrl } from '../security'
import { createInvoker, type IpcHandlers } from './handle'

export function registerIpc(options: {
  handlers: IpcHandlers
  getWindow: () => BrowserWindow | undefined
  config: AppConfig
  logger: Logger
}): void {
  const invoke = createInvoker(options.handlers, options.logger)

  // Only the top frame of our own window, showing our own page, may call us.
  const isTrusted = (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame
    return (
      frame !== null &&
      frame === options.getWindow()?.webContents.mainFrame &&
      isAppUrl(frame.url, options.config.devServerUrl)
    )
  }

  for (const channel of Object.keys(ipcContract) as (keyof IpcContract)[]) {
    ipcMain.handle(channel, (event, payload) => invoke(channel, isTrusted(event), payload))
  }
}
