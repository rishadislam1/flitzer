import { app, session, shell } from 'electron'
import type { AppConfig } from './config'
import type { Logger } from './logger'
import { developmentCsp, isAppUrl, isSafeExternalUrl } from './security'

/** Applies to every web contents the app ever creates. */
export function hardenApp(config: AppConfig, logger: Logger): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (!isAppUrl(url, config.devServerUrl)) {
        event.preventDefault()
        logger.warn('Blocked navigation away from the application')
      }
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url).catch((error) => logger.error('Could not open link', error))
      }
      return { action: 'deny' }
    })
  })
}

/** Needs a ready app. */
export function hardenSession(config: AppConfig): void {
  const current = session.defaultSession
  current.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  current.setPermissionCheckHandler(() => false)

  const { devServerUrl } = config
  if (devServerUrl) {
    current.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [developmentCsp(devServerUrl)],
        },
      })
    })
  }
}
