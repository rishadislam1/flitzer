/** Maps each storage operation to the repositories. Payloads are already validated. */
import {
  dataChannel,
  type DataOperation,
  type DataRequest,
  type DataResponse,
} from '@flitzer/contracts'
import { detect, exportTree, importText, ImportError, parseText } from '@flitzer/interchange'
import { MAX_IMPORT_BYTES, StorageError, type Storage } from '@flitzer/storage'
import { readFile, stat, writeFile } from 'node:fs/promises'
import type { FileDialogs } from '../dialogs'
import type { MockHost } from '../mocks'
import type { IpcHandlers } from './handle'

type Operations = {
  [K in DataOperation]: (request: DataRequest<K>) => DataResponse<K> | Promise<DataResponse<K>>
}

/** Reads a file of any supported kind into a new collection. */
function importFile(storage: Storage, text: string) {
  try {
    if (detect(parseText(text)) === 'flitzer') {
      return { id: storage.importCollection(text), format: 'flitzer' as const, warnings: [] }
    }
    const { tree, format, warnings } = importText(text)
    return { id: storage.importTree(tree), format, warnings }
  } catch (error) {
    // These messages are written for the user.
    if (error instanceof ImportError) throw new StorageError(error.message)
    throw error
  }
}

export function createDataHandlers(storage: Storage, dialogs: FileDialogs, mocks: MockHost) {
  const { nodes, environments, history, settings, connections } = storage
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
    deleteNode: async ({ id }) => {
      nodes.remove(id)
      await mocks.prune()
      return tree()
    },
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

    exportCollection: async ({ id, format }) => {
      const { tree: collection, removedSecrets } = storage.exportTree(id)
      let text: string
      let extension: string
      let warnings: string[] = []
      if (format === 'flitzer') {
        ;({ text } = storage.exportCollection(id))
        extension = 'flitzer.json'
      } else {
        const written = exportTree(collection, format)
        ;({ text, warnings } = written)
        extension =
          format === 'postman' ? 'postman_collection.json' : `openapi.${written.extension}`
      }
      const filter = format === 'openapi-yaml' ? 'yaml' : 'json'
      const file = await dialogs.saveAs(collection.name, extension, [
        { name: filter.toUpperCase(), extensions: [filter] },
      ])
      if (!file) return null
      await writeFile(file, text, 'utf8')
      return { removedSecrets, warnings }
    },
    importCollection: async () => {
      const file = await dialogs.open([
        { name: 'Collections and API specifications', extensions: ['json', 'yaml', 'yml'] },
      ])
      if (!file) return null
      if ((await stat(file)).size > MAX_IMPORT_BYTES) {
        throw new StorageError('That file is too large to import.')
      }
      const imported = importFile(storage, await readFile(file, 'utf8'))
      return { ...tree(), ...imported }
    },

    getDocs: ({ id }) => ({ tree: storage.readTree(id), mock: nodes.content(id).mock ?? null }),
    saveDescription: ({ id, description }) => void nodes.saveDescription(id, description),
    saveMockConfig: ({ id, config }) => void nodes.saveMockConfig(id, config),

    addConnection: (content) => ({ id: connections.add(content) }),
    finishConnection: (end) => void connections.finish(end),
    listConnections: (query) => connections.list(query),
    getConnection: ({ id }) => connections.get(id),
    deleteConnection: ({ id }) => void connections.remove(id),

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
