import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExecutionResult, FlitzerApi, IpcResult } from '@flitzer/contracts'
import { response } from '@/test-fixtures'
import { useExecutionStore } from './execution'
import { useWorkspaceStore } from './workspace'

type Reply = IpcResult<ExecutionResult>

let answer: (reply: Reply) => void
const execute = vi.fn(() => new Promise<Reply>((resolve) => (answer = resolve)))
const cancel = vi.fn()
const addHistory = vi.fn(async () => ({ ok: true, data: undefined }))

const store = () => useExecutionStore.getState()
const completed: Reply = { ok: true, data: { status: 'completed', response: response() } }

function openTab(url = 'http://api.test') {
  useWorkspaceStore.getState().newTab()
  const id = useWorkspaceStore.getState().activeTabId!
  useWorkspaceStore.getState().updateTab(id, { url })
  return useWorkspaceStore.getState().tabs.find((tab) => tab.id === id)!
}

beforeEach(() => {
  vi.clearAllMocks()
  useExecutionStore.setState({ byTab: {} })
  useWorkspaceStore.setState({ tabs: [], activeTabId: undefined })
  vi.stubGlobal('window', {
    flitzer: {
      http: { execute, cancel },
      scripts: { cancel: vi.fn() },
      data: { addHistory },
    } as unknown as FlitzerApi,
  })
})

describe('execution store', () => {
  it('goes from loading to the result, ignoring a second send', async () => {
    const draft = openTab()
    const sending = store().send(draft)
    void store().send(draft)
    expect(store().byTab[draft.id]?.status).toBe('loading')
    await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce())
    answer(completed)
    await sending
    expect(store().byTab[draft.id]).toMatchObject({ status: 'done' })
    expect(addHistory).toHaveBeenCalledWith(expect.objectContaining({ status: 200 }))
  })

  it('attaches progress to the request it belongs to', () => {
    const draft = openTab()
    void store().send(draft)
    const { executionId } = store().byTab[draft.id]!
    store().progress({ executionId, stage: 'receiving', receivedBytes: 9 })
    store().progress({ executionId: crypto.randomUUID(), stage: 'waiting', receivedBytes: 0 })
    expect(store().byTab[draft.id]).toMatchObject({ progress: { receivedBytes: 9 } })
  })

  it('cancels only a request in flight', async () => {
    const draft = openTab()
    store().cancel(draft.id)
    const sending = store().send(draft)
    await vi.waitFor(() => expect(execute).toHaveBeenCalled())
    store().cancel(draft.id)
    expect(cancel).toHaveBeenCalledOnce()
    answer(completed)
    await sending
  })

  it('cancels and forgets the request of a closed tab', async () => {
    const draft = openTab()
    const sending = store().send(draft)
    await vi.waitFor(() => expect(execute).toHaveBeenCalled())
    useWorkspaceStore.getState().closeTab(draft.id)
    expect(cancel).toHaveBeenCalledOnce()
    answer(completed)
    await sending
    expect(store().byTab).toEqual({})
  })

  it('reports an unsendable draft and a rejected payload', async () => {
    const empty = openTab('')
    await store().send(empty)
    expect(store().byTab[empty.id]).toMatchObject({ status: 'invalid' })
    expect(execute).not.toHaveBeenCalled()

    const draft = openTab()
    const sending = store().send(draft)
    await vi.waitFor(() => expect(execute).toHaveBeenCalled())
    answer({ ok: false, error: { code: 'INVALID_REQUEST', message: 'Too large' } })
    await sending
    expect(store().byTab[draft.id]).toMatchObject({ status: 'invalid', message: 'Too large' })
  })
})
