import { describe, expect, it } from 'vitest'
import { parseDataFile } from './dataFile'
import { applyChanges } from '@flitzer/runner'

describe('data files', () => {
  it('reads CSV with quotes, commas, line breaks and a byte order mark', () => {
    const csv = '\uFEFFname,note\r\nAda,"a, ""b""\nc"\r\n\r\nAlan,\n'
    expect(parseDataFile('d.csv', csv)).toEqual([
      { name: 'Ada', note: 'a, "b"\nc' },
      { name: 'Alan', note: '' },
    ])
  })

  it('reads a JSON array of objects, keeping other values as JSON', () => {
    expect(parseDataFile('d.JSON', '[{"id":1,"tags":["a"],"n":"x"}]')).toEqual([
      { id: '1', tags: '["a"]', n: 'x' },
    ])
  })

  it.each([
    ['d.json', '{"a":1}', 'array of objects'],
    ['d.json', '[1]', 'array of objects'],
    ['d.json', 'nope', 'not valid JSON'],
    ['d.csv', 'a\n"open', 'never ends'],
    ['d.csv', 'a,b\n', 'no rows'],
  ])('explains what is wrong with %s %s', (name, text, message) => {
    expect(() => parseDataFile(name, text)).toThrow(message)
  })
})

describe('variable updates', () => {
  it('keeps secrets secret, adds new names and removes unset ones', () => {
    const before = [
      { id: '1', enabled: false, key: 'token', value: 'old', secret: true },
      { id: '2', enabled: true, key: 'gone', value: 'x', secret: false },
    ]
    const after = applyChanges(
      before,
      [
        { scope: 'environment', op: 'set', key: 'token', value: 'new' },
        { scope: 'environment', op: 'unset', key: 'gone', value: '' },
        { scope: 'environment', op: 'set', key: 'added', value: '1' },
        { scope: 'globals', op: 'set', key: 'elsewhere', value: '1' },
      ],
      'environment',
    )
    expect(after).toMatchObject([
      { key: 'token', value: 'new', secret: true, enabled: true },
      { key: 'added', value: '1', secret: false },
    ])
    expect(after).toHaveLength(2)
  })
})
