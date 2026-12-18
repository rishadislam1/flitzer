import { contextBridge, ipcRenderer } from 'electron'
import type { FlitzerApi } from '@flitzer/contracts'
import {
  CLOUD_OPERATIONS,
  cloudChannel,
  DATA_OPERATIONS,
  dataChannel,
  DEVELOPER_OPERATIONS,
  developerChannel,
  IPC_CHANNELS,
  IPC_EVENTS,
} from '@flitzer/contracts/channels'

// One function per storage operation, from the fixed list.
const data = Object.fromEntries(
  DATA_OPERATIONS.map((operation) => [
    operation,
    (request: unknown) => ipcRenderer.invoke(dataChannel(operation), request),
  ]),
) as FlitzerApi['data']

const developer = Object.fromEntries(
  DEVELOPER_OPERATIONS.map((operation) => [
    operation,
    (request: unknown) => ipcRenderer.invoke(developerChannel(operation), request),
  ]),
) as FlitzerApi['developer']

const cloud = {
  ...Object.fromEntries(
    CLOUD_OPERATIONS.map((operation) => [
      operation,
      (request: unknown) => ipcRenderer.invoke(cloudChannel(operation), request),
    ]),
  ),
  onState: (listener: (state: unknown) => void) => {
    const forward = (_event: unknown, state: unknown) => listener(state)
    ipcRenderer.on(IPC_EVENTS.cloudState, forward)
    return () => {
      ipcRenderer.removeListener(IPC_EVENTS.cloudState, forward)
    }
  },
} as FlitzerApi['cloud']

// A fixed list of functions. Never expose ipcRenderer or a generic "send any channel" helper.
const api: FlitzerApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo),
    reportError: (error) => ipcRenderer.invoke(IPC_CHANNELS.reportRendererError, error),
  },
  http: {
    execute: (request) => ipcRenderer.invoke(IPC_CHANNELS.executeRequest, request),
    cancel: (executionId) => ipcRenderer.invoke(IPC_CHANNELS.cancelRequest, { executionId }),
    readBody: (bodyId, offset, length) =>
      ipcRenderer.invoke(IPC_CHANNELS.readResponseBody, { bodyId, offset, length }),
    onProgress: (listener) => {
      // The page receives the data only, never the Electron event object.
      const forward = (_event: unknown, progress: Parameters<typeof listener>[0]) =>
        listener(progress)
      ipcRenderer.on(IPC_EVENTS.requestProgress, forward)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.requestProgress, forward)
      }
    },
  },
  files: {
    pick: () => ipcRenderer.invoke(IPC_CHANNELS.pickFile),
  },
  scripts: {
    run: (run) => ipcRenderer.invoke(IPC_CHANNELS.runScript, run),
    cancel: (executionId) => ipcRenderer.invoke(IPC_CHANNELS.cancelScript, { executionId }),
  },
  reports: {
    save: (report) => ipcRenderer.invoke(IPC_CHANNELS.saveReport, report),
  },
  mocks: {
    start: (collectionId, config) =>
      ipcRenderer.invoke(IPC_CHANNELS.startMock, { collectionId, config }),
    stop: (collectionId) => ipcRenderer.invoke(IPC_CHANNELS.stopMock, { collectionId }),
    list: () => ipcRenderer.invoke(IPC_CHANNELS.listMocks),
  },
  connections: {
    open: (request) => ipcRenderer.invoke(IPC_CHANNELS.openConnection, request),
    send: (request) => ipcRenderer.invoke(IPC_CHANNELS.sendConnection, request),
    end: (connectionId) => ipcRenderer.invoke(IPC_CHANNELS.endConnection, { connectionId }),
    close: (connectionId) => ipcRenderer.invoke(IPC_CHANNELS.closeConnection, { connectionId }),
    describeGrpc: (request) => ipcRenderer.invoke(IPC_CHANNELS.describeGrpc, request),
    onEvents: (listener) => {
      const forward = (_event: unknown, events: Parameters<typeof listener>[0]) => listener(events)
      ipcRenderer.on(IPC_EVENTS.connectionEvents, forward)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.connectionEvents, forward)
      }
    },
  },
  data,
  cloud,
  developer,
  cookies: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.listCookies),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.clearCookies),
  },
}

contextBridge.exposeInMainWorld('flitzer', api)
