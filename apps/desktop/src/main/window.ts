import { app, BrowserWindow, dialog } from 'electron'
import path from 'node:path'
import taskbarIcon from '../../build/icon.ico?asset'
import icon from '../../build/icon.png?asset'
import type { AppConfig } from './config'
import { appId } from './identity'
import type { Logger } from './logger'
import { APP_ORIGIN } from './security'

export function createMainWindow(config: AppConfig, logger: Logger): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Flitzer',
    // Packaged builds take the icon from the executable; this covers development and Linux.
    icon,
    backgroundColor: '#0b0d12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  })

  // A development run is Electron's own program: tell the taskbar which icon is ours.
  if (process.platform === 'win32' && !app.isPackaged) {
    window.setAppDetails({ appId: appId(false), appIconPath: taskbarIcon })
  }

  window.once('ready-to-show', () => window.show())

  window.webContents.on('did-fail-load', (_event, code, description) => {
    logger.error(`Window failed to load: ${code} ${description}`)
    window.show()
  })

  window.webContents.on('render-process-gone', (_event, details) => {
    logger.error(`Renderer process gone: ${details.reason}`)
    if (details.reason === 'clean-exit' || window.isDestroyed()) return
    const choice = dialog.showMessageBoxSync(window, {
      type: 'error',
      message: 'The Flitzer window stopped working.',
      buttons: ['Reload', 'Quit'],
      defaultId: 0,
      cancelId: 1,
    })
    if (choice === 0) window.webContents.reload()
    else app.quit()
  })

  window
    .loadURL(config.devServerUrl ?? `${APP_ORIGIN}/index.html`)
    .catch((error) => logger.error('Could not load the window', error))

  return window
}
