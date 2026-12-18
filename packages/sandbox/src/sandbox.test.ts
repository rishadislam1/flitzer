import { describe, expect, it } from 'vitest'
import { DEFAULT_LIMITS, runScript, type SandboxInput } from './index'

const input = (script: string, patch: Partial<SandboxInput> = {}): SandboxInput => ({
  phase: 'test',
  script,
  request: {
    method: 'GET',
    url: 'http://api.test/users',
    headers: [{ name: 'Accept', value: '*/*' }],
    body: '',
  },
  response: {
    code: 201,
    status: 'Created',
    responseTime: 42,
    size: 20,
    headers: [['Content-Type', 'application/json']],
    body: '{"user":{"id":7,"tags":["a","b"]}}',
  },
  variables: {
    globals: { g: 'global', shared: 'global' },
    collection: {},
    environment: { shared: 'environment' },
    data: { row: '1' },
    local: {},
  },
  info: { requestName: 'List', iteration: 0, iterationCount: 1 },
  ...patch,
})

const run = (script: string, patch?: Partial<SandboxInput>) => runScript(input(script, patch))
const statuses = async (script: string) =>
  (await run(script)).tests.map((test) => `${test.name}:${test.status}`)

describe('assertions', () => {
  it('validates status, time, headers and the JSON body', async () => {
    const result = await run(`
      pm.test('status', () => pm.response.to.have.status(201))
      pm.test('text status', () => pm.response.to.have.status('Created'))
      pm.test('success', () => pm.response.to.be.success)
      pm.test('time', () => pm.expect(pm.response.responseTime).to.be.below(100))
      pm.test('header', () => pm.response.to.have.header('content-type', 'application/json'))
      pm.test('path', () => pm.response.to.have.jsonBody('user.tags[1]', 'b'))
      flitzer.test('chai', () => {
        const body = pm.response.json()
        pm.expect(body.user).to.have.property('id', 7)
        pm.expect(body.user.tags).to.be.an('array').that.includes('a')
        pm.expect(body).to.deep.equal({ user: { id: 7, tags: ['a', 'b'] } })
        pm.expect(body.user.tags).to.have.lengthOf(2)
        pm.expect(body.user.id).to.not.equal(8)
        pm.expect([]).to.be.empty
      })
    `)
    expect(result.error).toBeNull()
    expect(result.tests.filter((test) => test.status !== 'passed')).toEqual([])
    expect(result.tests).toHaveLength(7)
  })

  it('explains each failure and keeps running', async () => {
    const result = await run(`
      pm.test('a', () => pm.response.to.have.status(200))
      pm.test('b', () => pm.expect(pm.response.json().user.id).to.equal(8, ''))
      pm.test('c', () => pm.response.to.have.header('X-Missing'))
      pm.test('d', () => pm.response.to.not.have.status(201))
      pm.test.skip('e', () => {})
      pm.test('f', () => {})
    `)
    expect(result.tests.map((test) => test.status)).toEqual([
      'failed',
      'failed',
      'failed',
      'failed',
      'skipped',
      'passed',
    ])
    expect(result.tests[0]!.error).toContain('to have status 200, but it was 201')
    expect(result.tests[1]!.error).toBe('expected 7 to equal 8')
  })

  it('waits for promises and fails a test that never finishes', async () => {
    expect(
      await statuses(`
        pm.test('async', async () => { await null; pm.expect(1).to.equal(2) })
        pm.test('done', (done) => done())
        pm.test('never', (done) => {})
      `),
    ).toEqual(['async:failed', 'done:passed', 'never:failed'])
  })
})

describe('scripts', () => {
  it('reads variables by precedence and reports changes', async () => {
    const result = await run(`
      console.log(pm.variables.get('shared'), pm.globals.get('g'), pm.iterationData.get('row'))
      pm.environment.set('token', { a: 1 })
      pm.globals.unset('g')
      pm.collectionVariables.set('c', 5)
      pm.variables.set('shared', 'local')
      console.warn(pm.variables.get('shared'), pm.variables.replaceIn('{{token}}-{{none}}'))
    `)
    expect(result.logs).toEqual([
      { level: 'log', message: 'environment global 1' },
      { level: 'warn', message: 'local {"a":1}-{{none}}' },
    ])
    expect(result.changes).toEqual([
      { scope: 'environment', op: 'set', key: 'token', value: '{"a":1}' },
      { scope: 'globals', op: 'unset', key: 'g', value: '' },
      { scope: 'collection', op: 'set', key: 'c', value: '5' },
      { scope: 'local', op: 'set', key: 'shared', value: 'local' },
    ])
  })

  it('changes request headers before sending', async () => {
    const result = await run(
      `pm.request.headers.upsert({ key: 'accept', value: 'text/plain' })
       pm.request.headers.add({ key: 'X-Auth', value: btoa('a:b') })`,
      { phase: 'prerequest', response: null },
    )
    expect(result.headers).toEqual([
      { name: 'accept', value: 'text/plain' },
      { name: 'X-Auth', value: 'YTpi' },
    ])
    expect((await run('atob(btoa("x"))')).headers).toBeNull()
  })

  it('reports syntax errors and exceptions with their line', async () => {
    expect((await run('const = 1')).error).toContain('SyntaxError')
    const thrown = await run(`console.log('before')\nmissing()`)
    expect(thrown.error).toBe("ReferenceError: 'missing' is not defined (line 2)")
    expect(thrown.logs).toHaveLength(1)
  })
})

describe('sandbox limits', () => {
  const tight = { ...DEFAULT_LIMITS, timeoutMs: 200, memoryBytes: 8 * 1024 * 1024 }

  it('stops an endless loop, even one that catches everything', async () => {
    const result = await runScript(
      input(`pm.test('ran', () => {}); for (;;) { try { for (;;) {} } catch {} }`),
      tight,
    )
    expect(result.error).toBe('The script ran longer than 200 ms')
    expect(result.tests).toHaveLength(1)
  })

  it('stops runaway memory and recursion, and recovers afterwards', async () => {
    const memory = await runScript(
      input(`const a = []; for (;;) a.push('x'.repeat(100000))`),
      tight,
    )
    expect(memory.error).not.toBeNull()
    expect((await run('(function f() { f() })()')).error).toContain('stack')
    expect((await run('pm.test("ok", () => {})')).tests[0]!.status).toBe('passed')
  })

  it('offers nothing of the host', async () => {
    const result = await run(`
      console.log([typeof process, typeof require, typeof fetch, typeof XMLHttpRequest,
        typeof window, typeof setTimeout, typeof module].join())
      console.log(typeof this.constructor.constructor('return this')().process)
    `)
    expect(result.logs.map((log) => log.message)).toEqual([
      'undefined,undefined,undefined,undefined,undefined,undefined,undefined',
      'undefined',
    ])
    expect((await run(`import('node:fs')`)).logs).toEqual([])
    expect((await run('pm.sendRequest()')).error).toContain('cannot use the network')
  })

  it('bounds what a script can send back', async () => {
    const result = await run(`for (let i = 0; i < 1000; i++) console.log('x'.repeat(10000))`)
    expect(result.logs).toHaveLength(200)
    expect(result.logs[0]!.message).toHaveLength(4000)
  })
})
