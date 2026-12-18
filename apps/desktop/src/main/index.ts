import { IPC_EVENTS } from '@flitzer/contracts'
import { HttpEngine } from '@flitzer/engine'
import type { Storage } from '@flitzer/storage'
import { app, dialog, net, Notification, session, shell, type BrowserWindow } from 'electron'
import path from 'node:path'
import { createCloudService } from './cloud/service'
import { loadConfig } from './config'
import { createConnectionHost } from './connections'
import { createDeveloperService } from './developer/service'
import { hardenApp, hardenSession } from './hardening'
import { appId, registerIdentity } from './identity'
import iconFile from '../../build/icon.png?asset'
import { fileDialogs } from './dialogs'
import { createHandlers } from './ipc/handlers'
import { registerIpc } from './ipc/register'
import { createLogger } from './logger'
import { createMockHost } from './mocks'
import { installMenu } from './menu'
import { createNetwork } from './network'
import { openAppStorage } from './storage'
import { createScriptHost } from './scripts/host'
import { registerAppScheme, serveRenderer } from './protocol'
import { createMainWindow } from './window'

const config = loadConfig({
  isPackaged: app.isPackaged,
  logLevel: import.meta.env.MAIN_VITE_LOG_LEVEL,
  devServerUrl: process.env.ELECTRON_RENDERER_URL,
})

app.enableSandbox()
// Windows attributes notifications by this id.
app.setAppUserModelId(appId(app.isPackaged))
registerAppScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  start()
}

function start(): void {
  const logger = createLogger(app.getPath('logs'), config.logLevel)
  let mainWindow: BrowserWindow | undefined

  let connections: ReturnType<typeof createConnectionHost> | undefined

  const openWindow = () => {
    mainWindow = createMainWindow(config, logger)
    // A reloaded or closed window can no longer show or stop its connections.
    mainWindow.webContents.on('did-navigate', () => connections?.closeAll())
    mainWindow.on('closed', () => connections?.closeAll())
    mainWindow.on('closed', () => (mainWindow = undefined))
  }

  // State may be corrupt after an uncaught exception, so report it and exit.
  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', error)
    dialog.showErrorBox('Flitzer has to close', 'An unexpected error occurred.')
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
      // Not for a throwaway profile, whose copy of the icon would not last.
      if (process.platform === 'win32' && !app.commandLine.hasSwitch('user-data-dir')) {
        registerIdentity(app.getPath('userData'), iconFile, appId(app.isPackaged)).catch((error) =>
          logger.error('Could not register the notification name', error),
        )
      }
      let storage: Storage
      try {
        storage = openAppStorage(app.getPath('userData'))
      } catch (error) {
        // Leave the file exactly as it is: it may be recoverable.
        logger.error('Could not open the database', error)
        dialog.showErrorBox(
          'Flitzer could not open your data',
          `${error instanceof Error ? error.message : ''}\n\nNothing was changed. Your data is in ${app.getPath('userData')}`,
        )
        app.exit(1)
        return
      }
      const network = createNetwork(storage, session.defaultSession)
      // A bad saved proxy must not stop the app: it can be corrected in Settings.
      network.apply().catch((error) => logger.error('Could not apply the proxy settings', error))
      const proxyFor = (url: URL) => network.proxyFor(url)
      // Response bodies are temporary: clear leftovers now and again on exit.
      const engine = new HttpEngine({
        bodyDirectory: path.join(app.getPath('userData'), 'response-bodies'),
        userAgent: `Flitzer/${app.getVersion()}`,
        files: storage.files,
        proxyFor,
      })
      void engine.dispose()
      const mocks = createMockHost(storage)
      const host = createConnectionHost(
        storage,
        (events) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(IPC_EVENTS.connectionEvents, events)
          }
        },
        proxyFor,
      )
      connections = host
      const cloud = createCloudService({
        storage,
        publish: (state) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(IPC_EVENTS.cloudState, state)
          }
        },
        logError: (message, error) => logger.error(message, error),
        // Chromium's stack, so the system's certificates and proxy apply.
        fetch: (input, init) => net.fetch(input as string, init),
        proxyFor,
        openExternal: (url) => shell.openExternal(url),
        notify: (title, body) => {
          if (!Notification.isSupported()) return
          const shown = new Notification({ title, body })
          shown.on('click', () => mainWindow?.focus())
          shown.show()
        },
      })
      let disposed = false
      app.on('will-quit', (event) => {
        if (disposed) return
        event.preventDefault()
        disposed = true
        host.closeAll()
        cloud.dispose()
        Promise.all([engine.dispose(), mocks.dispose()])
          .catch((error) => logger.error('Could not clean up on exit', error))
          .finally(() => {
            storage.close()
            app.quit()
          })
      })
      if (!config.devServerUrl) serveRenderer(path.join(import.meta.dirname, '../renderer'))
      registerIpc({
        handlers: createHandlers({
          config,
          logger,
          engine,
          storage,
          dialogs: fileDialogs(() => mainWindow),
          developer: createDeveloperService({
            storage,
            network,
            dialogs: fileDialogs(() => mainWindow),
            fetch: (input, init) => net.fetch(input as string, init),
          }),
          scripts: createScriptHost(engine),
          mocks,
          connections: host,
          cloud,
          sendProgress: (progress) =>
            mainWindow?.webContents.send(IPC_EVENTS.requestProgress, progress),
        }),
        getWindow: () => mainWindow,
        config,
        logger,
      })
      openWindow()
      cloud.start()
      app.on('activate', () => {
        if (!mainWindow) openWindow()
      })
      logger.info(`Flitzer ${app.getVersion()} started (${config.environment})`)
    })
    .catch((error) => {
      logger.error('Startup failed', error)
      dialog.showErrorBox('Flitzer could not start', 'See the log file for details.')
      app.exit(1)
    })
}
