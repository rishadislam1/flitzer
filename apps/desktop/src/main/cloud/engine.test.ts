/**
 * Two computers sharing one workspace, each with its own database. Runs against a stand-in for the
 * server, and also against a real one when FLITZER_CLOUD_URL is set.
 */
import { openStorage, type ServerCopy, type Storage } from '@flitzer/storage'
import type { RequestDefinition } from '@flitzer/contracts'
import { beforeEach, describe, expect, it } from 'vitest'
import { CloudClient, type Session } from './api'
import {
  pending,
  resolve,
  restore,
  share,
  syncWorkspace,
  type Change,
  type SyncApi,
} from './engine'
import { sharedContent } from './shared'

const cipher = {
  encrypt: (t: string) => Buffer.from(t),
  decrypt: (d: Uint8Array) => String(Buffer.from(d)),
}

/** The server's rules, as tested in the backend. */
function fakeServer() {
  const items = new Map<string, ServerCopy & { seq: number }>()
  let seq = 0
  const view = ({ seq: _seq, ...item }: ServerCopy & { seq: number }) => ({ ...item })
  const write = (item: ServerCopy) => {
    items.set(item.id, { ...item, version: item.version + 1, seq: ++seq })
    return view(items.get(item.id)!)
  }
  const api: SyncApi = {
    async pull(_workspace, since) {
      const changed = [...items.values()].filter((i) => i.seq > since).sort((a, b) => a.seq - b.seq)
      const page = changed.slice(0, 2)
      return {
        cursor: page.at(-1)?.seq ?? since,
        hasMore: changed.length > page.length,
        items: page.map(view),
      }
    },
    async push(_workspace, changes: Change[]) {
      return {
        results: changes.map(({ baseVersion, ...change }) => {
          const current = items.get(change.id)
          const answer = (
            status: 'applied' | 'conflict' | 'rejected',
            code: string | null = null,
          ) => ({
            id: change.id,
            status,
            code,
            current: items.has(change.id) ? view(items.get(change.id)!) : null,
          })
          if (current && current.version !== baseVersion) {
            const same = change.deleted
              ? current.deleted
              : !current.deleted &&
                current.parentId === change.parentId &&
                current.name === change.name &&
                current.position === change.position &&
                current.content === change.content
            return answer(same ? 'applied' : 'conflict')
          }
          if (!current && change.deleted) return answer('applied')
          const parent = change.parentId ? items.get(change.parentId) : undefined
          if (!change.deleted && change.parentId && (!parent || parent.deleted)) {
            return answer('rejected', 'parent_missing')
          }
          write({ ...change, version: current?.version ?? 0, content: change.content })
          if (change.deleted) {
            const doomed = [change.id]
            for (let next = 0; next < doomed.length; next++) {
              for (const child of [...items.values()]) {
                if (!child.deleted && child.parentId === doomed[next]) {
                  write({ ...child, deleted: true })
                  doomed.push(child.id)
                }
              }
            }
          }
          return answer('applied')
        }),
      }
    },
  }
  return api
}

const definition = (url: string, extra: Partial<RequestDefinition> = {}): RequestDefinition => ({
  method: 'GET',
  url,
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
  ...extra,
})

interface World {
  workspace: string
  ada: { store: Storage; api: SyncApi }
  ben: { store: Storage; api: SyncApi }
}

function device(api: SyncApi, workspace: string) {
  const store = openStorage(':memory:', cipher)
  store.sync.saveWorkspaces([
    {
      id: workspace,
      name: 'W',
      role: 'editor',
      canEditCollections: true,
      canEditEnvironments: true,
      seatsUsed: 2,
    },
  ])
  return { store, api }
}

async function fakeWorld(): Promise<World> {
  const api = fakeServer()
  const workspace = crypto.randomUUID()
  return { workspace, ada: device(api, workspace), ben: device(api, workspace) }
}

async function realWorld(url: string): Promise<World> {
  const person = async () => {
    let session: Session | null = null
    const client = new CloudClient(null, (s) => (session = s))
    const email = `sync-${crypto.randomUUID()}@example.test`
    const password = 'a long test passphrase'
    await client.register(url, { email, password, displayName: 'Tester' })
    await client.signIn(url, email, password, 'test')
    void session
    const api: SyncApi = {
      pull: (id, since) => client.request('GET', `/workspaces/${id}/sync?since=${since}`),
      push: (id, changes) => client.request('POST', `/workspaces/${id}/sync`, { changes }),
    }
    return { client, email, api }
  }
  const owner = await person()
  const other = await person()
  const { id } = await owner.client.request<{ id: string }>('POST', '/workspaces', { name: 'Sync' })
  const invited = await owner.client.request<{ token: string }>(
    'POST',
    `/workspaces/${id}/invitations`,
    {
      email: other.email,
      role: 'editor',
    },
  )
  await other.client.request('POST', '/invitations/accept', { token: invited.token })
  return { workspace: id, ada: device(owner.api, id), ben: device(other.api, id) }
}

const server = process.env.FLITZER_CLOUD_URL
const worlds: [string, () => Promise<World>][] = [
  ['stand-in server', fakeWorld],
  ...(server ? [['real server', () => realWorld(server)] as [string, () => Promise<World>]] : []),
]

describe.each(worlds)('synchronization with the %s', (_name, make) => {
  let world: World
  let collection: string
  let folder: string
  let request: string

  const sync = (who: 'ada' | 'ben') =>
    syncWorkspace(world[who].store, world[who].api, world.workspace)
  const nodes = (who: 'ada' | 'ben') => world[who].store.nodes
  const names = (who: 'ada' | 'ben') =>
    nodes(who)
      .list()
      .map((n) => n.name)
      .sort()
  const links = (who: 'ada' | 'ben') => world[who].store.sync.links()
  const conflicts = (who: 'ada' | 'ben') => links(who).filter((l) => l.conflict)
  const url = (who: 'ada' | 'ben') => nodes(who).definition(request).url
  const edit = (who: 'ada' | 'ben', to: string) =>
    nodes(who).saveDefinition(request, definition(to))

  beforeEach(async () => {
    world = await make()
    collection = nodes('ada').create({ parentId: null, kind: 'collection', name: 'Shop' })
    folder = nodes('ada').create({ parentId: collection, kind: 'folder', name: 'Orders' })
    request = nodes('ada').create({
      parentId: folder,
      kind: 'request',
      name: 'List',
      definition: definition('https://a.test'),
    })
    share(world.ada.store, world.workspace, 'collection', collection)
    await sync('ada')
    await sync('ben')
  })

  it('brings shared collections, folders and requests to the other computer', async () => {
    expect(names('ben')).toEqual(['List', 'Orders', 'Shop'])
    expect(url('ben')).toBe('https://a.test')
    expect(pending(world.ada.store, world.workspace)).toEqual([])
    expect(pending(world.ben.store, world.workspace)).toEqual([])
  })

  it('carries changes made offline once the computer syncs again', async () => {
    edit('ben', 'https://b.test')
    nodes('ben').create({ parentId: collection, kind: 'folder', name: 'New' })
    nodes('ben').rename(folder, 'Purchases')

    await sync('ben')
    await sync('ada')

    expect(names('ada')).toEqual(['List', 'New', 'Purchases', 'Shop'])
    expect(url('ada')).toBe('https://b.test')
  })

  it('leaves local collections alone', async () => {
    nodes('ada').create({ parentId: null, kind: 'collection', name: 'Private' })
    await sync('ada')
    await sync('ben')
    expect(names('ben')).not.toContain('Private')
  })

  it('keeps both versions when two people change one request, until someone chooses', async () => {
    edit('ada', 'https://ada.test')
    edit('ben', 'https://ben.test')
    await sync('ada')
    await sync('ben')

    expect(conflicts('ben')).toHaveLength(1)
    expect(url('ben')).toBe('https://ben.test')
    await sync('ben')
    await sync('ada')
    expect(url('ada')).toBe('https://ada.test')

    resolve(world.ben.store, world.workspace, request, 'mine')
    await sync('ben')
    await sync('ada')
    expect(url('ada')).toBe('https://ben.test')
    expect(conflicts('ben')).toHaveLength(0)
  })

  it('takes the other version when asked to', async () => {
    edit('ada', 'https://ada.test')
    edit('ben', 'https://ben.test')
    await sync('ada')
    await sync('ben')
    resolve(world.ben.store, world.workspace, request, 'theirs')
    await sync('ben')
    expect(url('ben')).toBe('https://ada.test')
    expect(pending(world.ben.store, world.workspace)).toEqual([])
  })

  it('sees no conflict when both made the same change', async () => {
    edit('ada', 'https://same.test')
    edit('ben', 'https://same.test')
    await sync('ada')
    await sync('ben')
    expect(conflicts('ben')).toHaveLength(0)
    expect(pending(world.ben.store, world.workspace)).toEqual([])
  })

  it('removes what someone else deleted', async () => {
    nodes('ada').remove(folder)
    await sync('ada')
    await sync('ben')
    expect(names('ben')).toEqual(['Shop'])
    expect(links('ben').map((l) => l.itemId)).toEqual([collection])
  })

  it.each(['mine', 'theirs'] as const)(
    'does not delete a folder holding an unsent change; %s settles it',
    async (choice) => {
      nodes('ada').remove(folder)
      edit('ben', 'https://ben.test')
      await sync('ada')
      await sync('ben')
      expect(names('ben')).toEqual(['List', 'Orders', 'Shop'])
      expect(conflicts('ben').length).toBeGreaterThan(0)

      resolve(world.ben.store, world.workspace, folder, choice)
      await sync('ben')
      await sync('ada')

      const expected = choice === 'mine' ? ['List', 'Orders', 'Shop'] : ['Shop']
      expect(names('ben')).toEqual(expected)
      expect(names('ada')).toEqual(expected)
      expect(conflicts('ben')).toHaveLength(0)
    },
  )

  it.each(['mine', 'theirs'] as const)(
    'does not delete over another change without asking; %s settles it',
    async (choice) => {
      edit('ada', 'https://ada.test')
      nodes('ben').remove(folder)
      await sync('ada')
      await sync('ben')
      await sync('ada')
      expect(url('ada')).toBe('https://ada.test')

      resolve(world.ben.store, world.workspace, request, choice)
      await sync('ben')
      await sync('ada')

      const expected = choice === 'mine' ? ['Shop'] : ['List', 'Orders', 'Shop']
      expect(names('ben')).toEqual(expected)
      expect(names('ada')).toEqual(expected)
    },
  )

  it('never uploads secrets, and does not erase them when changes come back', async () => {
    const secret = definition('https://user:pw@a.test/?api_key=k-123&page=2', {
      headers: [
        { id: '1', enabled: true, key: 'Authorization', value: 'Bearer ghp_real' },
        { id: '2', enabled: true, key: 'X-Trace', value: 'visible' },
        { id: '3', enabled: true, key: 'Cookie', value: '{{cookie}}' },
      ],
      auth: {
        type: 'bearer',
        token: 'tok-secret',
        username: '',
        password: '',
        keyName: '',
        keyValue: '',
        keyIn: 'header',
      },
      settings: { timeoutMs: 1, followRedirects: true, verifyTls: false },
    })
    nodes('ada').saveDefinition(request, secret)
    nodes('ada').saveVariables(collection, [
      { id: 'v', enabled: true, key: 'host', value: 'h', secret: false },
      { id: 's', enabled: true, key: 'signing', value: 'very-hidden', secret: true },
    ])
    await sync('ada')
    await sync('ben')

    const sent = JSON.stringify([
      nodes('ben').definition(request),
      nodes('ben').content(collection),
    ])
    for (const value of ['pw@', 'k-123', 'ghp_real', 'tok-secret', 'very-hidden']) {
      expect(sent).not.toContain(value)
    }
    expect(sent).toContain('visible')
    expect(sent).toContain('{{cookie}}')
    expect(nodes('ben').definition(request).settings.verifyTls).toBe(true)

    // Ben changes something else and sends it back: Ada keeps her secrets.
    const theirs = nodes('ben').definition(request)
    nodes('ben').saveDefinition(request, { ...theirs, method: 'POST' })
    await sync('ben')
    await sync('ada')
    expect(nodes('ada').definition(request)).toEqual({ ...secret, method: 'POST' })
    expect(nodes('ada').content(collection).variables?.[1]?.value).toBe('very-hidden')
  })

  it('does not run a teammate’s new script until it is trusted', async () => {
    nodes('ada').saveDefinition(
      request,
      definition('https://a.test', { scripts: { preRequest: 'console.log(1)', postResponse: '' } }),
    )
    await sync('ada')
    await sync('ben')
    expect(nodes('ben').content(collection).untrusted).toBe(true)
    expect(nodes('ada').content(collection).untrusted).toBeUndefined()
  })

  it('shares environments without their secret values', async () => {
    const id = world.ada.store.environments.save(null, 'Staging', [
      { id: '1', enabled: true, key: 'base', value: 'https://s.test', secret: false },
      { id: '2', enabled: true, key: 'apiToken', value: 'abc', secret: true },
    ])
    share(world.ada.store, world.workspace, 'environment', id)
    await sync('ada')
    await sync('ben')
    const [environment] = world.ben.store.environments.list()
    expect(environment?.variables.map((v) => v.value)).toEqual(['https://s.test', ''])
  })

  it('puts an earlier version back as a new change', async () => {
    edit('ada', 'https://second.test')
    await sync('ada')
    restore(world.ada.store, world.workspace, request, {
      name: 'List',
      content: sharedContent('request', { definition: definition('https://a.test') }),
    })
    await sync('ada')
    await sync('ben')
    expect(url('ben')).toBe('https://a.test')
  })
})
