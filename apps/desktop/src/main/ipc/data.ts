/** Maps each storage operation to the repositories. Payloads are already validated. */
import {
  dataChannel,
  type DataOperation,
  type DataRequest,
  type DataResponse,
} from '@flitzer/contracts'
import { MAX_IMPORT_BYTES, StorageError, type Storage } from '@flitzer/storage'
import { readFile, stat, writeFile } from 'node:fs/promises'
import type { FileDialogs } from '../dialogs'
import type { IpcHandlers } from './handle'

type Operations = {
  [K in DataOperation]: (request: DataRequest<K>) => DataResponse<K> | Promise<DataResponse<K>>
}

export function createDataHandlers(storage: Storage, dialogs: FileDialogs) {
  const { nodes, environments, history, settings } = storage
  const tree = () => ({ nodes: nodes.list() })
  const globals = () => settings.get<DataResponse<'getVariables'>>('globals') ?? []

  const operations: Operations = {
    load: () => ({ ...tree(), environments: environments.list(), globals: globals() }),
    getSetting: ({ key }) => settings.get<string>(key),
    setSetting: ({ key, value }) => void settings.set(key, value),

    createNode: (node) => {
      const id = nodes.create(node)
      return { ...tree(), id }
    },
    renameNode: ({ id, name }) => (nodes.rename(id, name), tree()),
    deleteNode: ({ id }) => (nodes.remove(id), tree()),
    duplicateNode: ({ id }) => {
      const copy = nodes.duplicate(id)
      return { ...tree(), id: copy }
    },
    moveNode: ({ id, parentId, index }) => (nodes.move(id, parentId, index), tree()),
    getRequest: ({ id }) => nodes.definition(id),
    saveRequest: ({ id, definition }) => (nodes.saveDefinition(id, definition), tree()),
    getVariables: ({ id }) => nodes.content(id).variables ?? [],
    saveVariables: ({ id, variables }) => void nodes.saveVariables(id, variables),

    saveGlobals: ({ variables }) => void settings.set('globals', variables),
    saveEnvironment: ({ id, name, variables }) => {
      const saved = environments.save(id, name, variables)
      return { environments: environments.list(), id: saved }
    },
    deleteEnvironment: ({ id }) => {
      environments.remove(id)
      return { environments: environments.list() }
    },

    addHistory: (entry) => void history.add(entry),
    listHistory: (query) => history.list(query),
    getHistory: ({ id }) => history.get(id),
    deleteHistory: ({ id }) => void history.remove(id),

    exportCollection: async ({ id }) => {
      const { text, name, removedSecrets } = storage.exportCollection(id)
      const file = await dialogs.saveJson(name)
      if (!file) return null
      await writeFile(file, text, 'utf8')
      return { removedSecrets }
    },
    importCollection: async () => {
      const file = await dialogs.openJson()
      if (!file) return null
      if ((await stat(file)).size > MAX_IMPORT_BYTES) {
        throw new StorageError('That file is too large to import.')
      }
      const id = storage.importCollection(await readFile(file, 'utf8'))
      return { ...tree(), id }
    },

    isTrusted: ({ id }) => !nodes.content(id).untrusted,
    trustScripts: ({ id }) => void nodes.trust(id),
  }

  return Object.fromEntries(
    Object.entries(operations).map(([operation, run]) => [
      dataChannel(operation as DataOperation),
      run,
    ]),
  ) as unknown as Pick<IpcHandlers, ReturnType<typeof dataChannel<DataOperation>>>
}
