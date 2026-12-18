/** Versions, Git and AI for the page. Each collection leaves here with credentials removed. */
import { AI_HOST, buildPrompt, send, type AiModel, type Prompt } from '@flitzer/ai'
import {
  developerContract,
  type CollectionPoint,
  type CollectionTree,
  type DeveloperOperation,
  type DeveloperRequest,
  type DeveloperResponse,
} from '@flitzer/contracts'
import { StorageError, type Storage } from '@flitzer/storage'
import { changelog, diffLines, diffTrees, suggestVersion } from '@flitzer/versioning'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Network } from '../network'
import * as git from './git'

export type DeveloperHandlers = {
  [K in DeveloperOperation]: (
    request: DeveloperRequest<K>,
  ) => Promise<DeveloperResponse<K>> | DeveloperResponse<K>
}

export interface DeveloperDialogs {
  folder(): Promise<string | undefined>
  saveAs(
    name: string,
    extension: string,
    filters: { name: string; extensions: string[] }[],
  ): Promise<string | undefined>
}

interface Link {
  folder: string
  file: string
  /** A digest of the file's content as this collection last wrote or loaded it. */
  seen: string | null
}

interface AiStored {
  enabled: boolean
  model: AiModel
  apiKey: string | null
}

const digest = (text: string) =>
  createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex')

const read = (file: string) => readFile(file, 'utf8').catch(() => null)

export function createDeveloperService(options: {
  storage: Storage
  dialogs: DeveloperDialogs
  fetch?: typeof fetch
  network?: Network
}): DeveloperHandlers {
  const { storage, dialogs } = options
  const { settings, versions, nodes } = storage
  const links = () => settings.get<Record<string, Link>>('gitLinks') ?? {}
  const saveLinks = (all: Record<string, Link>) => settings.set('gitLinks', all)

  const linkOf = (collectionId: string) => {
    const link = links()[collectionId]
    if (!link) throw new StorageError('This collection is not linked to a folder.')
    return link
  }
  const remember = (collectionId: string, link: Link, text: string | null) =>
    saveLinks({
      ...links(),
      [collectionId]: { ...link, seen: text === null ? null : digest(text) },
    })

  /** The collection as it would be written to a file. */
  const current = (collectionId: string) => storage.exportCollection(collectionId).text

  const parse = (text: string): CollectionTree => {
    try {
      const file = JSON.parse(text) as { format?: unknown; collection?: CollectionTree }
      if (file.format === 'flitzer.collection' && file.collection) return file.collection
    } catch {
      // Reported below.
    }
    throw new StorageError('That file is not a Flitzer collection. It may have merge conflicts.')
  }

  /** A kept state without credentials, as the current one is. */
  async function tree(collectionId: string, point: CollectionPoint): Promise<CollectionTree> {
    if (point.type === 'current') return parse(current(collectionId))
    if (point.type === 'commit') {
      const link = linkOf(collectionId)
      const text = await git.show(link.folder, point.hash, link.file)
      if (text === null) throw new StorageError('The collection is not in that commit.')
      return parse(text)
    }
    const version = versions.get(point.id)
    if (version.collectionId !== collectionId) {
      throw new StorageError('That version belongs to another collection.')
    }
    return storage.withoutSecrets(version.tree)
  }

  async function status(collectionId: string): Promise<DeveloperResponse<'gitStatus'>> {
    const link = links()[collectionId]
    if (!link) return null
    const { folder, file } = link
    const repository = await git.isRepository(folder)
    const now = current(collectionId)
    const committed = repository ? await git.show(folder, 'HEAD', file) : null
    const onDisk = await read(path.join(folder, file))
    const changed = committed === null || digest(committed) !== digest(now)
    const incoming =
      onDisk !== null && digest(onDisk) !== link.seen && digest(onDisk) !== digest(now)
    let changes: ReturnType<typeof diffTrees> = []
    if (committed !== null && changed) {
      try {
        changes = diffTrees(parse(committed), parse(now))
      } catch {
        // An unreadable committed file still has its line diff below.
      }
    }
    return {
      folder,
      file,
      repository,
      branch: repository ? await git.branch(folder) : null,
      hasRemote: repository && (await git.hasRemote(folder)),
      changed,
      incoming,
      changes,
      diff:
        committed !== null && changed
          ? diffLines(committed.replaceAll('\r\n', '\n'), now).slice(0, 5_000)
          : [],
      commits: repository ? await git.log(folder, file) : [],
    }
  }

  const ai = (): AiStored =>
    settings.get<AiStored>('ai') ?? { enabled: false, model: 'claude-opus-5-5', apiKey: null }
  const aiView = () => {
    const { enabled, model, apiKey } = ai()
    return { enabled, model, hasKey: apiKey !== null }
  }
  const previews = new Map<string, Prompt>()

  /** Every value marked secret anywhere, so that none of them reaches a prompt. */
  const secretValues = () => {
    const variables = [
      ...(settings.get<{ secret?: boolean; value: string }[]>('globals') ?? []),
      ...storage.environments.list().flatMap((environment) => environment.variables),
      ...nodes
        .list()
        .filter((node) => node.kind === 'collection')
        .flatMap((node) => nodes.content(node.id).variables ?? []),
    ]
    return variables.filter((variable) => variable.secret).map((variable) => variable.value)
  }

  const handlers: DeveloperHandlers = {
    listVersions: async ({ collectionId }) => {
      const list = versions.list(collectionId)
      const latest = list[0]
      const changes = latest
        ? diffTrees(
            await tree(collectionId, { type: 'version', id: latest.id }),
            await tree(collectionId, { type: 'current' }),
          )
        : []
      return {
        versions: list,
        suggested: suggestVersion(latest?.label ?? null, changes),
        changes,
      }
    },
    createVersion: ({ collectionId, label, notes }) => {
      versions.add(collectionId, label, notes, storage.readTree(collectionId))
      return undefined
    },
    deleteVersion: ({ versionId }) => {
      versions.remove(versionId)
      return undefined
    },
    restoreVersion: ({ versionId }) => {
      const version = versions.get(versionId)
      const name = `${version.tree.name} (${version.label})`.slice(0, 200)
      return { collectionId: storage.importTree({ ...version.tree, name }) }
    },
    compareStates: async ({ collectionId, from, to }) => {
      const changes = diffTrees(await tree(collectionId, from), await tree(collectionId, to))
      return { changes, changelog: changelog('Changes', changes) }
    },

    gitStatus: ({ collectionId }) => status(collectionId),
    gitLink: async ({ collectionId }) => {
      const { name } = storage.exportCollection(collectionId)
      const folder = await dialogs.folder()
      if (!folder) return false
      const safe = name
        .replace(/[^\p{L}\p{N}._ -]/gu, '_')
        .slice(0, 80)
        .replace(/^\.+/, '_')
      saveLinks({
        ...links(),
        [collectionId]: { folder, file: `${safe || 'collection'}.flitzer.json`, seen: null },
      })
      return true
    },
    gitUnlink: ({ collectionId }) => {
      const all = links()
      delete all[collectionId]
      saveLinks(all)
      return undefined
    },
    gitInit: async ({ collectionId }) => {
      await git.init(linkOf(collectionId).folder)
      return undefined
    },
    gitCommit: async ({ collectionId, message, overwrite }) => {
      const link = linkOf(collectionId)
      const target = path.join(link.folder, link.file)
      const text = current(collectionId)
      const onDisk = await read(target)
      if (
        !overwrite &&
        onDisk !== null &&
        digest(onDisk) !== link.seen &&
        digest(onDisk) !== digest(text)
      ) {
        throw new StorageError(
          'The file in the folder has changes this collection has not loaded. Load it, or choose to overwrite it.',
        )
      }
      await writeFile(target, text, 'utf8')
      remember(collectionId, link, text)
      await git.commit(link.folder, link.file, message)
      return undefined
    },
    gitPull: async ({ collectionId }) => {
      await git.pull(linkOf(collectionId).folder)
      return undefined
    },
    gitPush: async ({ collectionId }) => {
      await git.push(linkOf(collectionId).folder)
      return undefined
    },
    gitLoad: async ({ collectionId }) => {
      const link = linkOf(collectionId)
      const text = await read(path.join(link.folder, link.file))
      if (text === null) throw new StorageError('The folder has no file for this collection.')
      parse(text)
      const loaded = storage.importCollection(text)
      const all = links()
      delete all[collectionId]
      saveLinks({ ...all, [loaded]: { ...link, seen: digest(text) } })
      return { collectionId: loaded }
    },

    networkSettings: () => options.network!.view(),
    saveNetworkSettings: (input) => options.network!.save(input),
    testProxy: ({ url }) => options.network!.describe(url),

    aiSettings: () => aiView(),
    aiConfigure: ({ enabled, model, apiKey }) => {
      previews.clear()
      settings.set('ai', { enabled, model, apiKey: apiKey === undefined ? ai().apiKey : apiKey })
      return aiView()
    },
    aiPrepare: (input) => {
      const { enabled, model } = ai()
      if (!enabled) throw new StorageError('AI assistance is turned off.')
      let context = ''
      if (input.task === 'tests') {
        context = `Request:\n${input.request}\n\nResponse:\n${input.response}`
      } else if (input.task === 'docs') {
        const collection = parse(current(input.collectionId))
        // Scripts and saved examples are not needed to describe the API.
        context = JSON.stringify(collection, (key, value: unknown) =>
          key === 'examples' || key === 'scripts' || key === 'meta' || key === 'settings'
            ? undefined
            : value,
        )
      }
      const instruction =
        input.instruction.trim() ||
        (input.task === 'tests' ? 'Write tests for this response.' : 'Document this API.')
      const prompt = buildPrompt(input.task, instruction, context, secretValues())
      const previewId = randomUUID()
      previews.clear()
      previews.set(previewId, prompt)
      return {
        previewId,
        text: `${prompt.system}\n\n---\n\n${prompt.user}`,
        model,
        destination: AI_HOST,
      }
    },
    aiSend: async ({ previewId }) => {
      const prompt = previews.get(previewId)
      const { enabled, model, apiKey } = ai()
      if (!prompt || !enabled) throw new StorageError('Review what will be sent first.')
      if (!apiKey) throw new StorageError('Add your Anthropic API key first.')
      // One preview, one send.
      previews.delete(previewId)
      try {
        const answer = await send(prompt, { apiKey, model, fetch: options.fetch })
        return developerContract.aiSend.response.parse({ task: prompt.task, ...answer })
      } catch (error) {
        if (error instanceof Error && error.name === 'AiError') {
          throw new StorageError(error.message)
        }
        throw error
      }
    },

    saveText: async ({ name, extension, content }) => {
      const file = await dialogs.saveAs(name, extension, [
        { name: extension.toUpperCase(), extensions: [extension] },
      ])
      if (!file) return false
      await writeFile(file, content, 'utf8')
      return true
    },
  }
  return handlers
}
