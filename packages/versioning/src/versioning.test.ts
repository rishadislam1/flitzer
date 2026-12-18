import type { CollectionTree, RequestDefinition } from '@flitzer/contracts'
import { describe, expect, it } from 'vitest'
import {
  changelog,
  compareResponses,
  comparableBody,
  diffLines,
  diffTrees,
  suggestVersion,
} from '.'

const definition = (patch: Partial<RequestDefinition> = {}): RequestDefinition => ({
  method: 'GET',
  url: 'https://api.test/users',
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
  settings: { timeoutMs: 0, followRedirects: true, verifyTls: true },
  ...patch,
})

const collection = (...children: CollectionTree[]): CollectionTree => ({
  kind: 'collection',
  name: 'API',
  variables: [],
  children,
})
const request = (name: string, patch?: Partial<RequestDefinition>): CollectionTree => ({
  kind: 'request',
  name,
  definition: definition(patch),
})

describe('collection changes', () => {
  it('finds added, removed, changed and renamed requests', () => {
    const before = collection(
      request('List'),
      request('Old', { url: 'https://api.test/old' }),
      request('Ping', { url: 'https://api.test/ping' }),
    )
    const after = collection(
      request('List', { method: 'POST' }),
      request('Health', { url: 'https://api.test/ping' }),
      request('New', { url: 'https://api.test/new' }),
    )
    const changes = diffTrees(before, after)
    expect(changes.map((c) => [c.type, c.path, c.breaking])).toEqual([
      ['changed', 'List', true],
      ['renamed', 'Health', false],
      ['added', 'New', false],
      ['removed', 'Old', true],
    ])
    expect(changelog('2.0.0', changes)).toContain('### Breaking')
  })

  it('does not call a query value or a new header breaking', () => {
    const before = collection(request('List', { url: 'https://api.test/u?page=1' }))
    const after = collection(
      request('List', {
        url: 'https://api.test/u?page=2',
        headers: [{ id: 'h', enabled: true, key: 'Accept', value: 'application/json' }],
      }),
    )
    const [change] = diffTrees(before, after)
    expect(change!.breaking).toBe(false)
    expect(change!.details).toContain('Header Accept added: application/json')
    expect(diffTrees(before, before)).toEqual([])
  })

  it('suggests the next version from what changed', () => {
    const base = collection(request('List'))
    expect(suggestVersion(null, [])).toBe('1.0.0')
    expect(suggestVersion('1.2.3', [])).toBe('1.2.4')
    expect(
      suggestVersion(
        '1.2.3',
        diffTrees(base, collection(...base.children!, request('B', { method: 'PUT' }))),
      ),
    ).toBe('1.3.0')
    expect(suggestVersion('v1.2.3', diffTrees(base, collection()))).toBe('2.0.0')
  })
})

describe('comparisons', () => {
  it('marks only the lines that differ', () => {
    expect(diffLines('a\nb\nc', 'a\nx\nc')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'x' },
      { kind: 'same', text: 'c' },
    ])
  })

  it('ignores JSON key order and volatile headers', () => {
    expect(comparableBody('{"b":1,"a":2}')).toBe(comparableBody('{"a":2,"b":1}'))
    const snapshot = {
      status: 200,
      timeMs: 10,
      sizeBytes: 5,
      headers: [['Date', 'today']] as [string, string][],
      body: '{"a":1,"b":2}',
    }
    const result = compareResponses(snapshot, {
      ...snapshot,
      status: 500,
      headers: [
        ['date', 'later'],
        ['X-New', '1'],
      ],
      body: '{"b":2,"a":1}',
    })
    expect(result.statusChanged).toBe(true)
    expect(result.sameBody).toBe(true)
    expect(result.headers).toEqual([{ name: 'x-new', before: null, after: '1' }])
  })
})
