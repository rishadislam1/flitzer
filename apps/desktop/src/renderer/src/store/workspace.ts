/** Open request tabs. `session.ts` keeps them across restarts. */
import type {
  KeyValueRow,
  ProtocolConfig,
  ProtocolKind,
  RequestDefinition,
} from '@flitzer/contracts'
import { create } from 'zustand'
import { useUiStore } from './ui'

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export type HttpMethod = (typeof HTTP_METHODS)[number]

export const REQUEST_SECTIONS = [
  'params',
  'auth',
  'headers',
  'body',
  'scripts',
  'settings',
  'docs',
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
  graphql: 'GraphQL',
  formdata: 'Form-data',
  urlencoded: 'URL-encoded',
  binary: 'Binary',
} as const
export type BodyType = keyof typeof BODY_TYPES

export type { KeyValueRow }

export const PROTOCOLS: Record<ProtocolKind, { name: string; badge: string; example: string }> = {
  websocket: { name: 'WebSocket', badge: 'WS', example: 'wss://echo.example.com/socket' },
  socketio: { name: 'Socket.IO', badge: 'IO', example: 'https://example.com/namespace' },
  sse: { name: 'Server-Sent Events', badge: 'SSE', example: 'https://example.com/events' },
  grpc: { name: 'gRPC', badge: 'gRPC', example: 'grpc://localhost:50051' },
}

export interface RequestDraft extends RequestDefinition {
  id: string
  section: RequestSection
  /** The saved request this tab edits, if it has been saved. */
  savedId?: string
  /** For a copy from history: the request it was sent from, whose trust rules apply. */
  sourceId?: string
  /** Snapshot of the definition as last saved or opened; absent for a blank tab. */
  saved?: string
  /** Set on a WebSocket, Socket.IO, SSE or gRPC tab. */
  protocol?: ProtocolConfig
}

export const emptyDefinition = (): RequestDefinition => ({
  method: 'GET',
  url: '',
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
})

export function createDraft(definition?: RequestDefinition): RequestDraft {
  const own = { id: crypto.randomUUID(), section: 'params' as const }
  if (definition) return { ...definition, ...own }
  // A blank request starts from the preferences, and is not "changed" for having them.
  const blank = emptyDefinition()
  blank.settings = { ...blank.settings, ...useUiStore.getState().requestDefaults }
  const text = snapshot(blank)
  return { ...blank, ...own, ...(text === snapshot(emptyDefinition()) ? {} : { saved: text }) }
}

export function createProtocolDraft(kind: ProtocolKind): RequestDraft {
  return {
    ...createDraft(),
    section: 'body',
    protocol: {
      kind,
      message: '',
      event: kind === 'socketio' ? 'message' : '',
      ack: false,
      authPayload: '',
      socketPath: '',
      subprotocols: '',
      reconnect: kind === 'sse',
      service: '',
      method: '',
    },
  }
}

/** The part of a draft that gets saved. */
export function definitionOf(draft: RequestDraft): RequestDefinition {
  const { method, url, params, headers, auth, body, scripts, settings } = draft
  const { description, examples, meta } = draft
  return {
    method,
    url,
    params,
    headers,
    auth,
    body,
    scripts,
    settings,
    // Present only when they hold something, so an empty one does not count as a change.
    ...(description ? { description } : {}),
    ...(examples?.length ? { examples } : {}),
    ...(meta ? { meta } : {}),
  }
}

/** Stable text of a definition: key order and absent-versus-undefined do not matter. */
export function snapshot(definition: RequestDefinition): string {
  return JSON.stringify(definition, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  )
}

const BLANK = snapshot(emptyDefinition())

/** True when closing the tab would lose something the user typed. */
export const isDirty = (draft: RequestDraft) =>
  // Connections are not saved, so there is nothing to lose but what history keeps.
  !draft.protocol && snapshot(definitionOf(draft)) !== (draft.saved ?? BLANK)

export function tabTitle(draft: RequestDraft): string {
  if (draft.url.trim()) return draft.url.trim()
  return draft.protocol ? PROTOCOLS[draft.protocol.kind].name : 'Untitled request'
}

interface WorkspaceState {
  tabs: RequestDraft[]
  activeTabId: string | undefined
  newTab: () => void
  newConnection: (kind: ProtocolKind) => void
  openDraft: (draft: RequestDraft) => void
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
  newConnection: (kind) =>
    set((state) => {
      const draft = createProtocolDraft(kind)
      return { tabs: [...state.tabs, draft], activeTabId: draft.id }
    }),
  openDraft: (draft) => set((state) => ({ tabs: [...state.tabs, draft], activeTabId: draft.id })),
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
