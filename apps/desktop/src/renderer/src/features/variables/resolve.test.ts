import { describe, expect, it } from 'vitest'
import type { Variable } from '@flitzer/contracts'
import { buildRequest } from '@/features/request/buildRequest'
import { createDraft } from '@/store/workspace'
import { createResolver } from './resolve'

const vars = (values: Record<string, string>, enabled = true): Variable[] =>
  Object.entries(values).map(([key, value]) => ({ id: key, enabled, key, value, secret: false }))

describe('variable resolution', () => {
  it('lets the environment override the collection, and that the globals', () => {
    const { resolve } = createResolver(
      vars({ a: 'global', b: 'global', c: 'global' }),
      vars({ b: 'collection', c: 'collection' }),
      vars({ c: 'environment' }),
    )
    expect(resolve('{{a}}/{{ b }}/{{c}}')).toBe('global/collection/environment')
  })

  it('expands variables inside values and ignores disabled ones', () => {
    const resolver = createResolver(vars({ host: 'api', url: 'https://{{host}}.test' }))
    expect(resolver.resolve('{{url}}/x {not} {{}}')).toBe('https://api.test/x {not} {{}}')
    const off = createResolver(vars({ host: 'api' }, false))
    off.resolve('{{host}}')
    expect(() => off.assertComplete()).toThrow('Undefined variable: {{host}}')
  })

  it('names every missing variable once', () => {
    const resolver = createResolver()
    resolver.resolve('{{one}} {{two}} {{one}}')
    expect(() => resolver.assertComplete()).toThrow('Undefined variables: {{one}}, {{two}}.')
  })

  it('reports a loop instead of hanging', () => {
    const { resolve } = createResolver(vars({ a: '{{b}}', b: '{{a}}' }))
    expect(() => resolve('{{a}}')).toThrow('{{a}} → {{b}} → {{a}}')
  })

  it('applies to the URL, rows, authorization and body of a request', () => {
    const row = (key: string, value: string) => ({ id: key, enabled: true, key, value })
    const draft = createDraft()
    draft.url = '{{base}}/users'
    draft.params = [row('{{name}}', '{{value}}')]
    draft.headers = [row('X-Id', '{{value}}')]
    draft.auth = { ...draft.auth, type: 'bearer', token: '{{token}}' }
    draft.body = { ...draft.body, type: 'json', text: '{"v":"{{value}}"}' }
    const scope = vars({ base: 'http://a', name: 'q', value: '7', token: 't' })
    expect(buildRequest(draft, crypto.randomUUID(), scope)).toMatchObject({
      url: 'http://a/users',
      query: [{ name: 'q', value: '7' }],
      headers: [
        { name: 'X-Id', value: '7' },
        { name: 'Authorization', value: 'Bearer t' },
      ],
      body: { content: '{"v":"7"}' },
    })
    expect(() => buildRequest(draft, crypto.randomUUID())).toThrow('{{base}}')
  })
})
