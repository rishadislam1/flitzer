import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dataContract, type RequestDefinition, type Variable } from '@flitzer/contracts'
import { MIGRATIONS, openDatabase } from './database'
import { openStorage, type Cipher, type Storage } from './index'

/** Stands in for the operating system's encryption: unreadable without this function. */
const cipher: Cipher = {
  encrypt: (text) => Buffer.from(text).map((byte) => byte ^ 0x5a),
  decrypt: (bytes) => Buffer.from(bytes.map((byte) => byte ^ 0x5a)).toString(),
}

let directory: string
let file: string
let storage: Storage

const reopen = () => {
  storage.close()
  storage = openStorage(file, cipher)
}

beforeEach(() => {
  directory = mkdtempSync(path.join(os.tmpdir(), 'flitzer-storage-'))
  file = path.join(directory, 'flitzer.db')
  storage = openStorage(file, cipher)
})

afterEach(() => {
  storage.close()
  rmSync(directory, { recursive: true, force: true })
})

function definition(patch: Partial<RequestDefinition> = {}): RequestDefinition {
  return {
    method: 'GET',
    url: 'http://api.test/users',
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
    settings: { timeoutMs: 1000, followRedirects: true, verifyTls: true },
    ...patch,
  }
}

const variable = (key: string, value: string, secret = false): Variable => ({
  id: key,
  enabled: true,
  key,
  value,
  secret,
})

const row = (key: string, value: string) => ({ id: key, enabled: true, key, value })

const collection = (name = 'Shop') =>
  storage.nodes.create({ parentId: null, kind: 'collection', name })
const folder = (parentId: string, name: string) =>
  storage.nodes.create({ parentId, kind: 'folder', name })
const request = (parentId: string, name: string, patch: Partial<RequestDefinition> = {}) =>
  storage.nodes.create({ parentId, kind: 'request', name, definition: definition(patch) })
const names = (parentId: string | null) =>
  storage.nodes
    .list()
    .filter((node) => node.parentId === parentId)
    .map((node) => node.name)

describe('collection tree', () => {
  it('keeps nested folders, order and content across a restart', () => {
    const shop = collection()
    const users = folder(shop, 'Users')
    const deep = folder(users, 'Admins')
    const id = request(deep, 'List', { method: 'POST' })
    reopen()
    expect(storage.nodes.list()).toHaveLength(4)
    expect(storage.nodes.definition(id).method).toBe('POST')
    expect(dataContract.load.response.shape.nodes.safeParse(storage.nodes.list()).success).toBe(
      true,
    )
  })

  it('updates, renames and reorders', () => {
    const shop = collection()
    const [a, b, c] = ['a', 'b', 'c'].map((name) => request(shop, name)) as [string, string, string]
    storage.nodes.move(c, shop, 0)
    storage.nodes.move(a, shop, 2)
    storage.nodes.rename(b, 'B')
    storage.nodes.saveDefinition(b, definition({ method: 'DELETE', url: 'http://new' }))
    reopen()
    expect(names(shop)).toEqual(['c', 'B', 'a'])
    expect(storage.nodes.definition(b).url).toBe('http://new')
    expect(storage.nodes.list().find((node) => node.id === b)!.method).toBe('DELETE')
  })

  it('duplicates a folder with everything in it, right after the original', () => {
    const shop = collection()
    const users = folder(shop, 'Users')
    request(folder(users, 'Inner'), 'Deep')
    request(shop, 'Last')
    const copy = storage.nodes.duplicate(users)
    expect(names(shop)).toEqual(['Users', 'Users copy', 'Last'])
    expect(names(copy)).toEqual(['Inner'])
    expect(storage.nodes.list()).toHaveLength(8)
  })

  it('hides everything inside a deleted folder without destroying it', () => {
    const shop = collection()
    const users = folder(shop, 'Users')
    const id = request(users, 'List')
    storage.nodes.remove(users)
    expect(storage.nodes.list().map((node) => node.id)).toEqual([shop])
    expect(() => storage.nodes.definition(users)).toThrow('no longer exists')
    const raw = new DatabaseSync(file)
    expect(raw.prepare('SELECT COUNT(*) AS n FROM nodes WHERE id = ?').get(id)).toEqual({ n: 1 })
    raw.close()
  })

  it('refuses impossible places', () => {
    const shop = collection()
    const outer = folder(shop, 'Outer')
    const inner = folder(outer, 'Inner')
    const id = request(shop, 'r')
    expect(() => storage.nodes.move(outer, inner, 0)).toThrow('into itself')
    expect(() => storage.nodes.move(id, null, 0)).toThrow('inside a collection')
    expect(() => folder(id, 'x')).toThrow('inside a collection')
    expect(() => storage.nodes.move(shop, outer, 0)).toThrow('cannot be inside')
    expect(() => storage.nodes.saveDefinition(shop, definition())).toThrow()
    expect(names(outer)).toEqual(['Inner'])
  })
})

describe('environments, variables and settings', () => {
  it('persists all three variable scopes and settings', () => {
    const shop = collection()
    storage.nodes.saveVariables(shop, [variable('base', 'http://a')])
    const id = storage.environments.save(null, 'Local', [variable('token', 'abc', true)])
    storage.environments.save(id, 'Dev', [variable('token', 'def', true)])
    storage.settings.set('globals', [variable('g', '1')])
    storage.settings.set('ui', 'dark')
    reopen()
    expect(storage.nodes.content(shop).variables).toEqual([variable('base', 'http://a')])
    expect(storage.environments.list()).toMatchObject([
      { id, name: 'Dev', variables: [{ value: 'def' }] },
    ])
    expect(storage.settings.get('globals')).toHaveLength(1)
    expect(storage.settings.get('ui')).toBe('dark')
    storage.settings.set('ui', null)
    expect(storage.settings.get('ui')).toBeNull()
    storage.environments.remove(id)
    expect(storage.environments.list()).toEqual([])
    expect(() => storage.environments.save(id, 'x', [])).toThrow('no longer exists')
  })
})

describe('upload files', () => {
  it('are still known after a restart, without their path on disk in plain text', () => {
    const upload = {
      path: 'C:/private-folder/photo.png',
      ref: {
        id: crypto.randomUUID(),
        name: 'photo.png',
        sizeBytes: 3,
        contentType: 'image/png',
      },
    }
    storage.files.add(upload)
    reopen()
    expect(storage.files.get(upload.ref.id)).toEqual(upload)
    expect(storage.files.get(crypto.randomUUID())).toBeUndefined()
    storage.close()
    expect(readFileSync(file, 'latin1')).not.toContain('private-folder')
    storage = openStorage(file, cipher)
  })
})

describe('history', () => {
  const add = (url: string, status: number | null, method: 'GET' | 'POST' = 'GET') =>
    storage.history.add({
      nodeId: null,
      definition: definition({ url, method }),
      status,
      errorCode: status ? null : 'DNS',
      durationMs: 5,
      sizeBytes: 10,
    })
  const list = (patch: object = {}) =>
    storage.history
      .list({ search: '', method: null, outcome: 'all', ...patch })
      .map((item) => item.url)

  it('lists newest first, searches and filters', () => {
    add('http://a.test/Users', 200)
    add('http://b.test/orders', 500, 'POST')
    add('http://c.invalid', null)
    reopen()
    expect(list()).toEqual(['http://c.invalid', 'http://b.test/orders', 'http://a.test/Users'])
    expect(list({ search: 'users' })).toEqual(['http://a.test/Users'])
    expect(list({ method: 'POST' })).toEqual(['http://b.test/orders'])
    expect(list({ outcome: 'success' })).toEqual(['http://a.test/Users'])
    expect(list({ outcome: 'failure' })).toHaveLength(2)
  })

  it('returns an entry, deletes one or all, and stays within its limit', () => {
    storage.close()
    storage = openStorage(file, cipher, 2)
    for (const url of ['1', '2', '3']) add(url, 200)
    expect(list()).toEqual(['3', '2'])
    const [newest] = storage.history.list({ search: '', method: null, outcome: 'all' })
    expect(storage.history.get(newest!.id).definition.url).toBe('3')
    storage.history.remove(newest!.id)
    expect(list()).toEqual(['2'])
    storage.history.remove(null)
    expect(list()).toEqual([])
  })
})

describe('secrets', () => {
  it('writes no typed content to disk in plain text', () => {
    const secrets = ['tok-SECRET', 'pw-SECRET', 'hdr-SECRET', 'url-SECRET', 'body-SECRET']
    const secretive = definition({
      url: `http://u:${secrets[3]}@api.test/?key=${secrets[3]}`,
      headers: [row('X-Custom', secrets[2]!)],
      auth: { ...definition().auth, type: 'bearer', token: secrets[0]!, password: secrets[1]! },
      body: { type: 'text', text: secrets[4]!, fields: [], parts: [] },
    })
    const shop = collection()
    storage.nodes.create({ parentId: shop, kind: 'request', name: 'r', definition: secretive })
    storage.nodes.saveVariables(shop, [variable('v', secrets[0]!)])
    storage.environments.save(null, 'e', [variable('v', secrets[1]!)])
    storage.settings.set('session', secrets[2])
    storage.history.add({
      nodeId: null,
      definition: secretive,
      status: 200,
      errorCode: null,
      durationMs: 1,
      sizeBytes: 1,
    })
    // While open, recent writes are still in the write-ahead log: check every file.
    const bytes = () =>
      readdirSync(directory)
        .map((name) => readFileSync(path.join(directory, name)).toString('latin1'))
        .join('')
    for (const secret of secrets) expect(bytes()).not.toContain(secret)
    storage.close()
    for (const secret of secrets) expect(bytes()).not.toContain(secret)
    storage = openStorage(file, cipher)
  })

  it('reports data it cannot decrypt instead of replacing it', () => {
    storage.environments.save(null, 'e', [variable('a', 'b')])
    storage.close()
    storage = openStorage(file, { ...cipher, decrypt: () => 'garbage' })
    expect(() => storage.environments.list()).toThrow('could not be decrypted')
  })
})

describe('import and export', () => {
  it('round-trips a collection as a new one, without credentials', () => {
    const shop = collection()
    storage.nodes.saveVariables(shop, [variable('base', 'http://a'), variable('pw', 'x1', true)])
    request(folder(shop, 'Users'), 'Login', {
      url: 'http://me:x2@api.test/?access_token=x3&page=2',
      headers: [row('Authorization', 'Bearer x4'), row('X-Api-Key', '{{key}}'), row('Accept', '*')],
      auth: { ...definition().auth, type: 'bearer', token: 'x5' },
      body: { type: 'urlencoded', text: '', fields: [row('password', 'x6')], parts: [] },
    })
    const out = storage.exportCollection(shop)
    expect(out.removedSecrets).toBe(6)
    expect(out.text).not.toMatch(/x[1-6]/)

    const copy = storage.importCollection(out.text)
    expect(copy).not.toBe(shop)
    expect(names(null)).toEqual(['Shop', 'Shop'])
    const imported = storage.nodes
      .list()
      .filter((node) => node.name === 'Login')
      .map((node) => storage.nodes.definition(node.id))
      .at(-1)!
    expect(imported.url).toBe('http://api.test/?access_token=&page=2')
    expect(imported.headers.map((header) => header.value)).toEqual(['', '{{key}}', '*'])
    expect(storage.nodes.content(copy).variables![0]!.value).toBe('http://a')
  })

  it.each(['nope', '{}', '{"format":"flitzer.collection","version":2}'])(
    'rejects %s and changes nothing',
    (text) => {
      expect(() => storage.importCollection(text)).toThrow('not a Flitzer collection')
      expect(storage.nodes.list()).toEqual([])
    },
  )

  it('holds back imported scripts until they are trusted', () => {
    const shop = collection()
    request(folder(shop, 'f'), 'r', {
      scripts: { preRequest: '', postResponse: 'pm.test("x", () => {})' },
    })
    const copy = storage.importCollection(storage.exportCollection(shop).text)
    expect(storage.nodes.content(shop).untrusted).toBeUndefined()
    expect(storage.nodes.content(copy).untrusted).toBe(true)
    // Neither editing variables nor duplicating removes the hold.
    storage.nodes.saveVariables(copy, [variable('a', 'b')])
    const second = storage.nodes.duplicate(copy)
    reopen()
    expect(storage.nodes.content(copy).untrusted).toBe(true)
    expect(storage.nodes.content(second).untrusted).toBe(true)
    storage.nodes.trust(copy)
    expect(storage.nodes.content(copy)).toEqual({ variables: [variable('a', 'b')] })
  })

  it('keeps descriptions, examples and imported details, without their credentials', () => {
    const shop = collection()
    storage.nodes.saveDescription(shop, 'A shop')
    storage.nodes.saveMockConfig(shop, { port: 0, delayMs: 0, cors: false, accessKey: 'm1' })
    request(shop, 'Login', {
      description: 'Signs in',
      examples: [
        {
          id: 'e1',
          name: 'ok',
          status: 200,
          delayMs: 0,
          requestQuery: 'api_key=s1&page=2',
          requestBody: '{"password":"s2"}',
          headers: [row('Set-Cookie', 's3'), row('X-Ok', 'fine')],
          body: '{"data":[{"accessToken":"s4","name":"n"}]}',
        },
      ],
      meta: {
        postmanAuth: {
          type: 'oauth2',
          oauth2: [
            { key: 'clientSecret', value: 's5' },
            { key: 'grant_type', value: 'code' },
          ],
        },
      },
    })
    const out = storage.exportCollection(shop)
    expect(out.removedSecrets).toBe(5)
    expect(out.text).not.toMatch(/s[1-5]|m1/)
    expect(out.text).toContain('page=2')

    const copy = storage.importCollection(out.text)
    const tree = storage.readTree(copy)
    expect(tree.description).toBe('A shop')
    expect(tree.children![0]!.definition!.description).toBe('Signs in')
    expect(tree.children![0]!.definition!.examples![0]!.headers[1]!.value).toBe('fine')
    expect(storage.nodes.content(copy).mock).toBeUndefined()
  })

  it('leaves examples out of the history', () => {
    const revision = storage.revision()
    storage.history.add({
      nodeId: null,
      definition: definition({ examples: [], meta: { a: 1 }, description: 'd' }),
      status: 200,
      errorCode: null,
      durationMs: 1,
      sizeBytes: 1,
    })
    expect(storage.revision()).toBeGreaterThan(revision)
    const [entry] = storage.history.list({ search: '', method: null, outcome: 'all' })
    expect(Object.keys(storage.history.get(entry!.id).definition)).not.toContain('examples')
  })

  it('imports all of a file or none of it', () => {
    const bad = {
      format: 'flitzer.collection',
      version: 1,
      collection: {
        kind: 'collection',
        name: 'c',
        children: [{ kind: 'request', name: 'no content' }],
      },
    }
    expect(() => storage.importCollection(JSON.stringify(bad))).toThrow()
    expect(storage.nodes.list()).toEqual([])
  })
})

describe('migrations', () => {
  it('backs up existing data before changing the schema', () => {
    collection()
    storage.close()
    openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (a)']).close()
    expect(existsSync(`${file}.backup-v${MIGRATIONS.length}`)).toBe(true)
    // The newer file is refused by this version, and left alone.
    expect(() => openStorage(file, cipher)).toThrow('newer version')
    openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (a)']).close()
    rmSync(file)
    storage = openStorage(file, cipher)
  })

  it('rolls back a failed migration', () => {
    collection()
    storage.close()
    expect(() => openDatabase(file, [...MIGRATIONS, 'CREATE TABLE t (a); nonsense'])).toThrow()
    storage = openStorage(file, cipher)
    expect(storage.nodes.list()).toHaveLength(1)
  })

  it('leaves a damaged file untouched', () => {
    storage.close()
    const damaged = path.join(directory, 'damaged.db')
    writeFileSync(damaged, 'this is not a database'.repeat(100))
    expect(() => openStorage(damaged, cipher)).toThrow()
    expect(readFileSync(damaged, 'utf8')).toContain('this is not a database')
    storage = openStorage(file, cipher)
  })
})

describe('connection history', () => {
  const content = () => ({
    definition: {
      method: 'GET' as const,
      url: 'wss://api.test/live',
      params: [],
      headers: [],
      auth: {
        type: 'bearer' as const,
        token: 'very-secret-token',
        username: '',
        password: '',
        keyName: '',
        keyValue: '',
        keyIn: 'header' as const,
      },
      body: { type: 'none' as const, text: '', fields: [], parts: [] },
      scripts: { preRequest: '', postResponse: '' },
      settings: { timeoutMs: 1000, followRedirects: true, verifyTls: true },
    },
    protocol: {
      kind: 'websocket' as const,
      message: '',
      event: '',
      ack: false,
      authPayload: '',
      socketPath: '',
      subprotocols: '',
      reconnect: false,
      service: '',
      method: '',
    },
  })

  it('keeps what was typed, encrypted, with how the connection ended', () => {
    const id = storage.connections.add(content())
    storage.connections.finish({ id, outcome: 'Closed', durationMs: 12, sent: 1, received: 2 })
    reopen()
    expect(storage.connections.list({ search: 'WEBSOCKET' })).toMatchObject([
      { id, url: 'wss://api.test/live', outcome: 'Closed', sent: 1, received: 2 },
    ])
    expect(storage.connections.list({ search: 'nothing' })).toEqual([])
    expect(storage.connections.get(id).definition.auth.token).toBe('very-secret-token')
    expect(readFileSync(file).includes('very-secret-token')).toBe(false)

    storage.connections.remove(id)
    expect(() => storage.connections.get(id)).toThrow('no longer exists')
  })
})
