import { beforeEach, describe, expect, it } from 'vitest'
import {
  createDraft,
  definitionOf,
  isDirty,
  snapshot,
  tabTitle,
  useWorkspaceStore,
} from './workspace'

const state = () => useWorkspaceStore.getState()
const ids = () => state().tabs.map((tab) => tab.id)

beforeEach(() => useWorkspaceStore.setState({ tabs: [], activeTabId: undefined }))

describe('workspace store', () => {
  it('opens a tab and makes it active', () => {
    state().newTab()
    expect(state().tabs).toHaveLength(1)
    expect(state().activeTabId).toBe(ids()[0])
    expect(tabTitle(state().tabs[0]!)).toBe('Untitled request')
  })

  it('activates a neighbor when the active tab closes', () => {
    state().newTab()
    state().newTab()
    state().newTab()
    const [first, second, third] = ids() as [string, string, string]
    state().selectTab(second)
    state().closeTab(second)
    expect(state().activeTabId).toBe(third)
    state().closeTab(third)
    expect(state().activeTabId).toBe(first)
    state().closeTab(first)
    expect(state().activeTabId).toBeUndefined()
  })

  it('keeps the active tab when another one closes, and ignores unknown ids', () => {
    state().newTab()
    state().newTab()
    const [first, second] = ids() as [string, string]
    state().closeTab(first)
    state().closeTab('missing')
    expect(state().activeTabId).toBe(second)
  })

  it('cycles through tabs in both directions', () => {
    state().cycleTab(1)
    state().newTab()
    state().newTab()
    const [first, second] = ids()
    state().cycleTab(1)
    expect(state().activeTabId).toBe(first)
    state().cycleTab(-1)
    expect(state().activeTabId).toBe(second)
  })

  it('changes only the requested tab', () => {
    state().newTab()
    state().newTab()
    state().updateTab(ids()[0]!, { method: 'POST' })
    expect(state().tabs.map((tab) => tab.method)).toEqual(['POST', 'GET'])
  })
})

describe('unsaved changes', () => {
  it('ignores a blank tab and key order, and notices edits', () => {
    const draft = createDraft()
    expect(isDirty(draft)).toBe(false)
    expect(isDirty({ ...draft, url: 'x' })).toBe(true)
    const { auth, ...rest } = definitionOf({ ...draft, url: 'x' })
    expect(isDirty({ ...draft, url: 'x', saved: snapshot({ ...rest, auth }) })).toBe(false)
  })
})
