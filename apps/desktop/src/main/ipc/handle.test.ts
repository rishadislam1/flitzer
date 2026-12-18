import { IPC_CHANNELS } from '@apiforge/contracts'
import { describe, expect, it, vi } from 'vitest'
import { createInvoker, type IpcHandlers } from './handle'

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }

function setup() {
  const report = vi.fn(() => undefined)
  const handlers = {
    [IPC_CHANNELS.getAppInfo]: () => {
      throw new Error('secret path C:\\private')
    },
    [IPC_CHANNELS.reportRendererError]: report,
  } as Partial<IpcHandlers> as IpcHandlers
  return { invoke: createInvoker(handlers, logger), report }
}

describe('IPC invoker', () => {
  it('passes a valid request to the handler', async () => {
    const { invoke, report } = setup()
    const result = await invoke(IPC_CHANNELS.reportRendererError, true, { message: 'boom' })
    expect(result).toEqual({ ok: true, data: undefined })
    expect(report).toHaveBeenCalledWith({ message: 'boom' })
  })

  it('refuses untrusted senders without calling the handler', async () => {
    const { invoke, report } = setup()
    const result = await invoke(IPC_CHANNELS.reportRendererError, false, { message: 'boom' })
    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
    expect(report).not.toHaveBeenCalled()
  })

  it('refuses invalid payloads', async () => {
    const { invoke, report } = setup()
    const result = await invoke(IPC_CHANNELS.reportRendererError, true, { message: 5 })
    expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } })
    expect(report).not.toHaveBeenCalled()
  })

  it('does not leak error details to the renderer', async () => {
    const { invoke } = setup()
    const result = await invoke(IPC_CHANNELS.getAppInfo, true, undefined)
    expect(result).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Something went wrong' },
    })
  })
})
