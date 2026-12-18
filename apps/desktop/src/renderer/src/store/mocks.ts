/** The mock servers that are running, as last reported by the main process. */
import type { MockConfig, MockStatus } from '@flitzer/contracts'
import { create } from 'zustand'
import { unwrap } from './library'

export const useMocks = create<{ running: Record<string, MockStatus> }>()(() => ({ running: {} }))

export async function refreshMocks(): Promise<void> {
  const list = await unwrap(window.flitzer.mocks.list())
  useMocks.setState({
    running: Object.fromEntries(list.map((status) => [status.collectionId, status])),
  })
}

export async function startMock(collectionId: string, config: MockConfig): Promise<void> {
  await unwrap(window.flitzer.mocks.start(collectionId, config))
  await refreshMocks()
}

export async function stopMock(collectionId: string): Promise<void> {
  await unwrap(window.flitzer.mocks.stop(collectionId))
  await refreshMocks()
}
