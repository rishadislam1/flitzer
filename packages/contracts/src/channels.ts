/** Channel names only: imported by the sandboxed preload, so keep this file dependency-free. */
export const IPC_CHANNELS = {
  getAppInfo: 'app:get-info',
  reportRendererError: 'app:report-renderer-error',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
