import { z } from 'zod'
import { IPC_CHANNELS } from './channels'

export const appInfoSchema = z.strictObject({
  name: z.string(),
  version: z.string(),
  environment: z.enum(['development', 'production']),
  platform: z.string(),
  versions: z.strictObject({ electron: z.string(), chrome: z.string(), node: z.string() }),
})

export const rendererErrorSchema = z.strictObject({
  message: z.string().max(2_000),
  stack: z.string().max(10_000).optional(),
})

/** The single source of truth for every IPC operation: what goes in and what comes out. */
export const ipcContract = {
  [IPC_CHANNELS.getAppInfo]: { request: z.undefined(), response: appInfoSchema },
  [IPC_CHANNELS.reportRendererError]: { request: rendererErrorSchema, response: z.undefined() },
} as const

export type IpcContract = typeof ipcContract
export type IpcRequest<C extends keyof IpcContract> = z.infer<IpcContract[C]['request']>
export type IpcResponse<C extends keyof IpcContract> = z.infer<IpcContract[C]['response']>

export type AppInfo = z.infer<typeof appInfoSchema>
export type RendererError = z.infer<typeof rendererErrorSchema>

export type IpcErrorCode = 'FORBIDDEN' | 'INVALID_REQUEST' | 'INTERNAL'

/** Every IPC reply has this shape, so errors cross the boundary without stack traces. */
export type IpcResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: IpcErrorCode; message: string } }

/** The API the preload script exposes on `window.forge`. */
export interface ForgeApi {
  app: {
    getInfo(): Promise<IpcResult<AppInfo>>
    reportError(error: RendererError): Promise<IpcResult<undefined>>
  }
}
