import { describe, expect, it } from 'vitest'
import {
  CLOUD_OPERATIONS,
  cloudChannel,
  DATA_OPERATIONS,
  dataChannel,
  DEVELOPER_OPERATIONS,
  developerChannel,
  IPC_CHANNELS,
} from './channels'
import { ipcContract, rendererErrorSchema } from './ipc'

describe('IPC contract', () => {
  it('defines a schema pair for every channel', () => {
    expect(Object.keys(ipcContract).sort()).toEqual(
      [
        ...Object.values(IPC_CHANNELS),
        ...DATA_OPERATIONS.map(dataChannel),
        ...CLOUD_OPERATIONS.map(cloudChannel),
        ...DEVELOPER_OPERATIONS.map(developerChannel),
      ].sort(),
    )
  })

  it('rejects unknown fields and oversized messages', () => {
    expect(rendererErrorSchema.safeParse({ message: 'x', extra: 1 }).success).toBe(false)
    expect(rendererErrorSchema.safeParse({ message: 'x'.repeat(2_001) }).success).toBe(false)
  })
})
