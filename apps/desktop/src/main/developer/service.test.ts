// @vitest-environment node
import { openStorage, type Storage } from '@flitzer/storage'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDeveloperService } from './service'

const cipher = {
  encrypt: (text: string) => new TextEncoder().encode(text),
  decrypt: (data: Uint8Array) => new TextDecoder().decode(data),
}

let storage: Storage
let folder: string
let collectionId: string
const fetch = vi.fn()

const service = () =>
  createDeveloperService({
    storage,
    dialogs: { folder: async () => folder, saveAs: async () => undefined },
    fetch,
  })

const definition = (url: string) => ({
  method: 'GET' as const,
  url,
  params: [],
  headers: [{ id: 'a', enabled: true, key: 'Authorization', value: 'Bearer very-secret-token' }],
  auth: {
    type: 'none' as const,
    token: '',
    username: '',
    password: '',
    keyName: '',
    keyValue: '',
    keyIn: 'header' as const,
  },
  body: { type: 'none' as const, text: '', fields: [], parts: [] },
  scripts: { preRequest: '', postResponse: '' },
  settings: { timeoutMs: 0, followRedirects: true, verifyTls: true },
})

beforeEach(() => {
  folder = mkdtempSync(path.join(os.tmpdir(), 'flitzer-git-'))
  storage = openStorage(':memory:', cipher)
  collectionId = storage.importTree({
    kind: 'collection',
    name: 'Shop',
    children: [{ kind: 'request', name: 'List', definition: definition('https://a.test/v1') }],
  })
  fetch.mockReset()
})

afterEach(() => {
  storage.close()
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
})

const changeUrl = (url: string) => {
  const request = storage.nodes.list().find((node) => node.kind === 'request')!
  storage.nodes.saveDefinition(request.id, definition(url))
}

describe('versions', () => {
  it('keeps, compares and restores a version without changing the collection', async () => {
    const api = service()
    await api.createVersion({ collectionId, label: '1.0.0', notes: '' })
    changeUrl('https://a.test/v2')
    const listed = await api.listVersions({ collectionId })
    expect(listed.suggested).toBe('2.0.0')
    expect(listed.changes[0]).toMatchObject({ type: 'changed', breaking: true })
    expect(JSON.stringify(listed)).not.toContain('very-secret-token')

    const restored = await api.restoreVersion({ versionId: listed.versions[0]!.id })
    const tree = storage.readTree(restored.collectionId)
    expect(tree.name).toBe('Shop (1.0.0)')
    expect(tree.children![0]!.definition!.url).toBe('https://a.test/v1')
    expect(() => api.createVersion({ collectionId, label: '1.0.0', notes: '' })).toThrow(/exists/)
  })
})

describe('git', () => {
  const git = (...args: string[]) => execFileSync('git', ['-C', folder, ...args]).toString()

  it('commits the collection without credentials and shows what changed since', async () => {
    const api = service()
    expect(await api.gitStatus({ collectionId })).toBeNull()
    await api.gitLink({ collectionId })
    await api.gitInit({ collectionId })
    git('config', 'user.email', 'test@example.test')
    git('config', 'user.name', 'Test')
    await api.gitCommit({ collectionId, message: 'First', overwrite: false })

    const file = path.join(folder, 'Shop.flitzer.json')
    expect(readFileSync(file, 'utf8')).not.toContain('very-secret-token')
    let status = (await api.gitStatus({ collectionId }))!
    expect(status).toMatchObject({ changed: false, incoming: false })
    expect(status.commits[0]!.subject).toBe('First')

    changeUrl('https://a.test/v2')
    status = (await api.gitStatus({ collectionId }))!
    expect(status.changed).toBe(true)
    expect(status.changes[0]!.details[0]).toContain('v2')
    expect(status.diff.some((line) => line.kind === 'added')).toBe(true)
    const since = await api.compareStates({
      collectionId,
      from: { type: 'commit', hash: status.commits[0]!.hash },
      to: { type: 'current' },
    })
    expect(since.changes).toHaveLength(1)
  })

  it('does not overwrite a file changed by someone else unless asked, and can load it', async () => {
    const api = service()
    await api.gitLink({ collectionId })
    await api.gitInit({ collectionId })
    git('config', 'user.email', 'test@example.test')
    git('config', 'user.name', 'Test')
    await api.gitCommit({ collectionId, message: 'First', overwrite: false })
    const file = path.join(folder, 'Shop.flitzer.json')
    writeFileSync(file, readFileSync(file, 'utf8').replace('/v1', '/theirs'))

    expect((await api.gitStatus({ collectionId }))!.incoming).toBe(true)
    await expect(
      api.gitCommit({ collectionId, message: 'Mine', overwrite: false }),
    ).rejects.toThrow(/not loaded/)
    const loaded = await api.gitLoad({ collectionId })
    expect(storage.readTree(loaded.collectionId).children![0]!.definition!.url).toContain('theirs')
    expect((await api.gitStatus({ collectionId: loaded.collectionId }))!.incoming).toBe(false)
  })
})

describe('git remote', () => {
  it('pushes to a remote and pulls what someone else committed', async () => {
    const remote = mkdtempSync(path.join(os.tmpdir(), 'flitzer-remote-'))
    const other = mkdtempSync(path.join(os.tmpdir(), 'flitzer-other-'))
    const at = (directory: string, ...args: string[]) =>
      execFileSync('git', ['-C', directory, ...args], { stdio: 'pipe' }).toString()
    const identify = (directory: string) => {
      at(directory, 'config', 'user.email', 'test@example.test')
      at(directory, 'config', 'user.name', 'Test')
    }
    try {
      at(remote, 'init', '--bare')
      const api = service()
      await api.gitLink({ collectionId })
      await api.gitInit({ collectionId })
      identify(folder)
      at(folder, 'remote', 'add', 'origin', remote)
      await api.gitCommit({ collectionId, message: 'First', overwrite: false })
      await api.gitPush({ collectionId })

      const branch = at(folder, 'branch', '--show-current').trim()
      at(other, 'clone', '--branch', branch, remote, '.')
      identify(other)
      const file = path.join(other, 'Shop.flitzer.json')
      writeFileSync(file, readFileSync(file, 'utf8').replace('/v1', '/theirs'))
      at(other, 'commit', '-am', 'Theirs')
      at(other, 'push')

      await api.gitPull({ collectionId })
      const status = (await api.gitStatus({ collectionId }))!
      expect(status).toMatchObject({ hasRemote: true, incoming: true })
      expect(status.commits.map((commit) => commit.subject)).toEqual(['Theirs', 'First'])
    } finally {
      for (const directory of [remote, other]) {
        rmSync(directory, { recursive: true, force: true, maxRetries: 5 })
      }
    }
  })
})

describe('AI consent', () => {
  it('sends nothing until a preview is confirmed, and never returns the key', async () => {
    const api = service()
    expect(() => api.aiPrepare({ task: 'request', instruction: 'x' })).toThrow(/turned off/)
    const settings = await api.aiConfigure({
      enabled: true,
      model: 'claude-opus-5-5',
      apiKey: 'sk-ant-api-test-0123456789',
    })
    expect(settings).toEqual({ enabled: true, hasKey: true, model: 'claude-opus-5-5' })
    storage.environments.save(null, 'Prod', [
      { id: 's', enabled: true, key: 'k', value: 'vault-value-99', secret: true },
    ])
    const preview = await api.aiPrepare({
      task: 'docs',
      instruction: 'mention vault-value-99',
      collectionId,
    })
    expect(preview.text).toContain('a.test/v1')
    expect(preview.text).not.toContain('very-secret-token')
    expect(preview.text).not.toContain('vault-value-99')
    expect(fetch).not.toHaveBeenCalled()

    await expect(api.aiSend({ previewId: crypto.randomUUID() })).rejects.toThrow(/Review/)
    fetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'm',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [{ type: 'text', text: '{"markdown":"## Shop"}' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    )
    expect(await api.aiSend({ previewId: preview.previewId })).toEqual({
      task: 'docs',
      markdown: '## Shop',
    })
    // One preview, one send.
    await expect(api.aiSend({ previewId: preview.previewId })).rejects.toThrow(/Review/)
    expect(fetch).toHaveBeenCalledTimes(1)
    // About a dozen git processes: slow on a busy Windows machine.
  }, 30_000)
})
