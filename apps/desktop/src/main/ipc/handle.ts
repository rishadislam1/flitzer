/** Validation and error envelope shared by every IPC handler. Free of Electron imports. */
import { ipcContract, type IpcContract, type IpcResult } from '@flitzer/contracts'
import type { IpcRequest, IpcResponse } from '@flitzer/contracts'
import type { Logger } from '../logger'

export type IpcHandlers = {
  [C in keyof IpcContract]: (request: IpcRequest<C>) => IpcResponse<C> | Promise<IpcResponse<C>>
}

export function createInvoker(handlers: IpcHandlers, logger: Logger) {
  return async <C extends keyof IpcContract>(
    channel: C,
    senderTrusted: boolean,
    payload: unknown,
  ): Promise<IpcResult<IpcResponse<C>>> => {
    if (!senderTrusted) {
      logger.warn(`Rejected IPC call from untrusted sender on ${channel}`)
      return { ok: false, error: { code: 'FORBIDDEN', message: 'Sender is not allowed' } }
    }

    const parsed = ipcContract[channel].request.safeParse(payload)
    if (!parsed.success) {
      logger.warn(`Rejected invalid IPC payload on ${channel}`)
      return { ok: false, error: { code: 'INVALID_REQUEST', message: 'Invalid request' } }
    }

    try {
      const handler = handlers[channel] as (request: unknown) => unknown
      const response = ipcContract[channel].response.parse(await handler(parsed.data))
      return { ok: true, data: response as IpcResponse<C> }
    } catch (error) {
      logger.error(`IPC handler failed on ${channel}`, error)
      // Storage errors are written for the user; anything else stays private.
      if (
        error instanceof Error &&
        ['StorageError', 'ProtocolError', 'CloudError'].includes(error.name)
      ) {
        return { ok: false, error: { code: 'INTERNAL', message: error.message } }
      }
      return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong' } }
    }
  }
}
