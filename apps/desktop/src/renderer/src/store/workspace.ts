/** Open request tabs. In memory only: saving and drafts arrive with persistence. */
import type { FileRef } from '@flitzer/contracts'
import { create } from 'zustand'

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export type HttpMethod = (typeof HTTP_METHODS)[number]

export const REQUEST_SECTIONS = [
  'params',
  'auth',
  'headers',
  'body',
  'scripts',
  'settings',
] as const
export type RequestSection = (typeof REQUEST_SECTIONS)[number]

export const AUTH_TYPES = {
  none: 'No auth',
  bearer: 'Bearer token',
  basic: 'Basic auth',
  apikey: 'API key',
} as const
export type AuthType = keyof typeof AUTH_TYPES

export const BODY_TYPES = {
  none: 'None',
  json: 'JSON',
  xml: 'XML',
  text: 'Text',
  formdata: 'Form-data',
  urlencoded: 'URL-encoded',
  binary: 'Binary',
} as const
export type BodyType = keyof typeof BODY_TYPES

export interface KeyValueRow {
  id: string
  enabled: boolean
  key: string
  value: string
  /** Form-data only: this row uploads a file instead of the typed value. */
  kind?: 'text' | 'file'
  file?: FileRef
}

export interface RequestDraft {
  id: string
  method: HttpMethod
  url: string
  section: RequestSection
  params: KeyValueRow[]
  headers: KeyValueRow[]
  auth: {
    type: AuthType
    token: string
    username: string
    password: string
    keyName: string
    keyValue: string
    keyIn: 'header' | 'query'
  }
  body: {
    type: BodyType
    text: string
    /** URL-encoded fields. */
    fields: KeyValueRow[]
    /** Form-data fields. */
    parts: KeyValueRow[]
    file?: FileRef
  }
  scripts: { preRequest: string; postResponse: string }
  settings: { timeoutMs: number; followRedirects: boolean; verifyTls: boolean }
}

export function createDraft(): RequestDraft {
  return {
    id: crypto.randomUUID(),
    method: 'GET',
    url: '',
    section: 'params',
    params: [],
    headers: [],
    auth: {
      type: 'none',
      token: '',
      username: '',
      password: '',
      keyName: '',
      keyValue: '',
      keyIn: 'header',
    },
    body: { type: 'none', text: '', fields: [], parts: [] },
    scripts: { preRequest: '', postResponse: '' },
    settings: { timeoutMs: 30_000, followRedirects: true, verifyTls: true },
  }
}

export function tabTitle(draft: RequestDraft): string {
  return draft.url.trim() || 'Untitled request'
}

interface WorkspaceState {
  tabs: RequestDraft[]
  activeTabId: string | undefined
  newTab: () => void
  closeTab: (id: string) => void
  selectTab: (id: string) => void
  /** Moves by `step` tabs, wrapping around. */
  cycleTab: (step: 1 | -1) => void
  updateTab: (id: string, patch: Partial<Omit<RequestDraft, 'id'>>) => void
}

export const useWorkspaceStore = create<WorkspaceState>()((set) => ({
  tabs: [],
  activeTabId: undefined,
  newTab: () =>
    set((state) => {
      const draft = createDraft()
      return { tabs: [...state.tabs, draft], activeTabId: draft.id }
    }),
  closeTab: (id) =>
    set((state) => {
      const index = state.tabs.findIndex((tab) => tab.id === id)
      if (index === -1) return state
      const tabs = state.tabs.filter((tab) => tab.id !== id)
      const neighbor = tabs[Math.min(index, tabs.length - 1)]
      return { tabs, activeTabId: state.activeTabId === id ? neighbor?.id : state.activeTabId }
    }),
  selectTab: (id) => set({ activeTabId: id }),
  cycleTab: (step) =>
    set((state) => {
      const { length } = state.tabs
      if (length === 0) return state
      const index = state.tabs.findIndex((tab) => tab.id === state.activeTabId)
      return { activeTabId: state.tabs[(index + step + length) % length]?.id }
    }),
  updateTab: (id, patch) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)),
    })),
}))
