import { describe, expect, it } from 'vitest'
import { DATA_OPERATIONS, dataChannel, IPC_CHANNELS } from './channels'
import { ipcContract, rendererErrorSchema } from './ipc'

describe('IPC contract', () => {
  it('defines a schema pair for every channel', () => {
    expect(Object.keys(ipcContract).sort()).toEqual(
      [...Object.values(IPC_CHANNELS), ...DATA_OPERATIONS.map(dataChannel)].sort(),
    )
  })

  it('rejects unknown fields and oversized messages', () => {
    expect(rendererErrorSchema.safeParse({ message: 'x', extra: 1 }).success).toBe(false)
    expect(rendererErrorSchema.safeParse({ message: 'x'.repeat(2_001) }).success).toBe(false)
  })
})
