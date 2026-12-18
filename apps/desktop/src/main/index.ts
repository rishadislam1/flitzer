import { IPC_EVENTS } from '@apiforge/contracts'
import { HttpEngine } from '@apiforge/engine'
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
      // Response bodies are temporary: clear leftovers now and again on exit.
      const engine = new HttpEngine({
        bodyDirectory: path.join(app.getPath('userData'), 'response-bodies'),
        userAgent: `APIForge/${app.getVersion()}`,
      })
      void engine.dispose()
      let disposed = false
      app.on('will-quit', (event) => {
        if (disposed) return
        event.preventDefault()
        disposed = true
        engine
          .dispose()
          .catch((error) => logger.error('Could not remove response bodies', error))
          .finally(() => app.quit())
      })
      if (!config.devServerUrl) serveRenderer(path.join(import.meta.dirname, '../renderer'))
      registerIpc({
        handlers: createHandlers({
          config,
          logger,
          engine,
          sendProgress: (progress) =>
            mainWindow?.webContents.send(IPC_EVENTS.requestProgress, progress),
        }),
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
