/** Channel names only: imported by the sandboxed preload, so keep this file dependency-free. */
export const IPC_CHANNELS = {
  getAppInfo: 'app:get-info',
  reportRendererError: 'app:report-renderer-error',
  executeRequest: 'http:execute',
  cancelRequest: 'http:cancel',
  readResponseBody: 'http:read-body',
  pickFile: 'files:pick',
  listCookies: 'cookies:list',
  clearCookies: 'cookies:clear',
} as const

/** Messages sent from the main process to the page. */
export const IPC_EVENTS = {
  requestProgress: 'http:progress',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
