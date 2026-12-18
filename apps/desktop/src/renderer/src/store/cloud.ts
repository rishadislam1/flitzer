/** The optional account, as the main process reports it. */
import type { CloudState, RequestDefinition } from '@flitzer/contracts'
import { create } from 'zustand'
import { data, loadLibrary, unwrap } from './library'
import { definitionOf, isDirty, snapshot, useWorkspaceStore, type RequestDraft } from './workspace'

/** The hosted Flitzer server. Anyone running their own types its address instead. */
export const DEFAULT_SERVER = 'https://flitzerapi.onrender.com'

export const useCloud = create<CloudState>()(() => ({
  account: null,
  status: 'signedOut',
  message: '',
  lastSyncAt: null,
  live: false,
  workspaces: [],
  shared: {},
  issues: [],
  revision: 0,
  unread: 0,
}))

export const cloud = () => window.flitzer.cloud

/** Open tabs whose saved request a teammate changed while they held unsaved edits. */
export const useRemoteChanges = create<{ changed: Record<string, RequestDefinition> }>()(() => ({
  changed: {},
}))

const forget = (tabId: string) =>
  useRemoteChanges.setState(({ changed }) => {
    const { [tabId]: _gone, ...rest } = changed
    return { changed: rest }
  })

function replace(tab: RequestDraft, definition: RequestDefinition) {
  useWorkspaceStore.getState().updateTab(tab.id, {
    description: undefined,
    examples: undefined,
    meta: undefined,
    ...definition,
    saved: snapshot(definition),
  })
}

/** Shows synchronized changes in open tabs without losing anything typed. */
async function refreshTabs() {
  for (const tab of useWorkspaceStore.getState().tabs) {
    if (!tab.savedId) continue
    let latest: RequestDefinition
    try {
      latest = await unwrap(data().getRequest({ id: tab.savedId }))
    } catch {
      continue
    }
    if (snapshot(latest) === tab.saved) continue
    if (isDirty(tab)) {
      useRemoteChanges.setState(({ changed }) => ({ changed: { ...changed, [tab.id]: latest } }))
    } else replace(tab, latest)
  }
}

export function loadTheirs(tabId: string) {
  const tab = useWorkspaceStore.getState().tabs.find((t) => t.id === tabId)
  const latest = useRemoteChanges.getState().changed[tabId]
  if (tab && latest) replace(tab, latest)
  forget(tabId)
}

/** The tab keeps its edits; saving them will replace the newer version. */
export function keepMine(tabId: string) {
  const latest = useRemoteChanges.getState().changed[tabId]
  const tab = useWorkspaceStore.getState().tabs.find((t) => t.id === tabId)
  if (tab && latest) {
    useWorkspaceStore.getState().updateTab(tabId, { saved: snapshot(latest) })
    if (snapshot(definitionOf(tab)) === snapshot(latest)) replace(tab, latest)
  }
  forget(tabId)
}

async function reload() {
  await loadLibrary()
  await refreshTabs()
}

export function applyCloudState(state: CloudState) {
  const changed = state.revision !== useCloud.getState().revision
  useCloud.setState(state)
  if (changed) void reload()
}

export async function connectCloud(): Promise<void> {
  cloud().onState(applyCloudState)
  applyCloudState(await unwrap(cloud().state(undefined)))
}
