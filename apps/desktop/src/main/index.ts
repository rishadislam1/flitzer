import { app, dialog, type BrowserWindow } from 'electron'
import path from 'node:path'
import { loadConfig } from './config'
import { hardenApp, hardenSession } from './hardening'
import { createHandlers } from './ipc/handlers'
import { registerIpc } from './ipc/register'
import { createLogger } from './logger'
import { installMenu } from './menu'
import { registerAppScheme, serveRenderer } from './protocol'
import { createMainWindow } from './window'

const config = loadConfig({
  isPackaged: app.isPackaged,
  logLevel: import.meta.env.MAIN_VITE_LOG_LEVEL,
  devServerUrl: process.env.ELECTRON_RENDERER_URL,
})

app.enableSandbox()
registerAppScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  start()
}

function start(): void {
  const logger = createLogger(app.getPath('logs'), config.logLevel)
  let mainWindow: BrowserWindow | undefined

  const openWindow = () => {
    mainWindow = createMainWindow(config, logger)
    mainWindow.on('closed', () => (mainWindow = undefined))
  }

  // State may be corrupt after an uncaught exception, so report it and exit.
  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', error)
    dialog.showErrorBox('APIForge has to close', 'An unexpected error occurred.')
    app.exit(1)
  })
  process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection', reason))

  hardenApp(config, logger)

  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app
    .whenReady()
    .then(() => {
      hardenSession(config)
      installMenu()
      if (!config.devServerUrl) serveRenderer(path.join(import.meta.dirname, '../renderer'))
      registerIpc({
        handlers: createHandlers(config, logger),
        getWindow: () => mainWindow,
        config,
        logger,
      })
      openWindow()
      app.on('activate', () => {
        if (!mainWindow) openWindow()
      })
      logger.info(`APIForge ${app.getVersion()} started (${config.environment})`)
    })
    .catch((error) => {
      logger.error('Startup failed', error)
      dialog.showErrorBox('APIForge could not start', 'See the log file for details.')
      app.exit(1)
    })
}
