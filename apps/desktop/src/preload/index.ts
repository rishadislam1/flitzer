import { contextBridge, ipcRenderer } from 'electron'
import type { ForgeApi } from '@apiforge/contracts'
import { IPC_CHANNELS } from '@apiforge/contracts/channels'

// A fixed list of functions. Never expose ipcRenderer or a generic "send any channel" helper.
const api: ForgeApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo),
    reportError: (error) => ipcRenderer.invoke(IPC_CHANNELS.reportRendererError, error),
  },
}

contextBridge.exposeInMainWorld('forge', api)
