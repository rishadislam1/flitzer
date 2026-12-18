/** Channel names only: imported by the sandboxed preload, so keep this file dependency-free. */
export const IPC_CHANNELS = {
  getAppInfo: 'app:get-info',
  reportRendererError: 'app:report-renderer-error',
  executeRequest: 'http:execute',
  cancelRequest: 'http:cancel',
  readResponseBody: 'http:read-body',
  pickFile: 'files:pick',
  listCookies: 'cookies:list',
  clearCookies: 'cookies:clear',
  runScript: 'script:run',
  cancelScript: 'script:cancel',
  saveReport: 'report:save',
  startMock: 'mock:start',
  stopMock: 'mock:stop',
  listMocks: 'mock:list',
  openConnection: 'connection:open',
  sendConnection: 'connection:send',
  endConnection: 'connection:end',
  closeConnection: 'connection:close',
  describeGrpc: 'grpc:describe',
} as const

/** Local storage operations, each exposed on its own channel. A fixed list, never open-ended. */
export const DATA_OPERATIONS = [
  'load',
  'getSetting',
  'setSetting',
  'createNode',
  'renameNode',
  'deleteNode',
  'duplicateNode',
  'moveNode',
  'getRequest',
  'saveRequest',
  'getVariables',
  'saveVariables',
  'saveGlobals',
  'saveEnvironment',
  'deleteEnvironment',
  'addHistory',
  'listHistory',
  'getHistory',
  'deleteHistory',
  'exportCollection',
  'importCollection',
  'isTrusted',
  'trustScripts',
  'getDocs',
  'saveDescription',
  'saveMockConfig',
  'addConnection',
  'finishConnection',
  'listConnections',
  'getConnection',
  'deleteConnection',
] as const
export type DataOperation = (typeof DATA_OPERATIONS)[number]
export const dataChannel = <K extends DataOperation>(operation: K) => `data:${operation}` as const

/** Messages sent from the main process to the page. */
export const IPC_EVENTS = {
  requestProgress: 'http:progress',
  connectionEvents: 'connection:events',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
