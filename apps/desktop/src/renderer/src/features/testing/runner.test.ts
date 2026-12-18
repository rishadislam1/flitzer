import { describe, expect, it } from 'vitest'
import type { ExecutionResult, HttpRequest, VariableChange } from '@flitzer/contracts'
import { runScript } from '@flitzer/sandbox'
import { response as fakeResponse } from '@/test-fixtures'
import { createDraft, type RequestDraft } from '@/store/workspace'
import type { StepDeps } from '@flitzer/runner'
import { formatReport, summarize } from '@flitzer/runner'
import {
  runCollection,
  type RequestReport,
  type RunControl,
  type RunOptions,
} from '@flitzer/runner'
import { fromValues, type VariableSession } from '@flitzer/runner'

type Server = (request: HttpRequest) => { status: number; body: string }

/** The real sandbox, with a fake server in place of the network. */
function world(server: Server = () => ({ status: 200, body: '{"ok":true}' })) {
  const sent: HttpRequest[] = []
  let body = ''
  const deps: StepDeps = {
    execute: async (request): Promise<ExecutionResult> => {
      sent.push(request)
      const reply = server(request)
      body = reply.body
      const response = fakeResponse({ status: reply.status })
      response.body = { ...response.body, preview: reply.body }
      return { status: 'completed', response }
    },
    runScript: ({ phase, script, context }) => {
      const { response, ...rest } = context
      if (!response) return runScript({ ...rest, phase, script, response: null })
      const { code, status, responseTime, size, headers } = response
      const summary = { code, status, responseTime, size, headers }
      return runScript({ ...rest, phase, script, response: { ...summary, body } })
    },
  }
  return { deps, sent }
}

function item(name: string, url: string, postResponse = '', preRequest = '') {
  const draft: RequestDraft = createDraft()
  draft.url = url
  draft.scripts = { preRequest, postResponse }
  return { name, draft }
}

const session = (environment: Record<string, string> = {}): VariableSession => ({
  globals: [],
  collection: [],
  environment: fromValues(environment),
  local: {},
  data: {},
})

async function run(
  deps: StepDeps,
  options: Partial<RunOptions> & Pick<RunOptions, 'items'>,
  variables = session(),
  control: RunControl = { stop: false, cancelled: false, executionId: null },
) {
  const results: RequestReport[] = []
  const persisted: VariableChange[] = []
  const end = await runCollection(
    {
      ...deps,
      onResult: (result) => results.push(result),
      persist: async (changes) => void persisted.push(...changes),
      sleep: async () => {},
    },
    { iterations: 1, delayMs: 0, stopOnFailure: false, data: [], runScripts: true, ...options },
    variables,
    control,
  )
  return { end, results, persisted }
}

describe('collection runner', () => {
  it('runs in order and passes values from one request to the next', async () => {
    const { deps, sent } = world((request) => ({
      status: 200,
      body: request.url.endsWith('/login') ? '{"token":"abc123"}' : '{}',
    }))
    const login = item(
      'Login',
      'http://a/login',
      `pm.environment.set('token', pm.response.json().token)`,
    )
    const list = item('List', 'http://a/users?t={{token}}', `pm.test('ok', () => {})`)
    const { end, results, persisted } = await run(deps, { items: [login, list] })
    expect(end).toBe('finished')
    expect(sent.map((request) => request.url)).toEqual([
      'http://a/login',
      'http://a/users?t=abc123',
    ])
    expect(results.map((result) => result.passed)).toEqual([true, true])
    expect(persisted).toEqual([{ scope: 'environment', op: 'set', key: 'token', value: 'abc123' }])
  })

  it('applies a pre-request script before variables are resolved', async () => {
    const { deps, sent } = world()
    const request = item(
      'r',
      'http://a/{{id}}',
      '',
      `pm.variables.set('id', 9); pm.request.headers.add({ key: 'X-Id', value: '{{id}}' })`,
    )
    await run(deps, { items: [request] })
    expect(sent[0]!.url).toBe('http://a/9')
    expect(sent[0]!.headers).toContainEqual({ name: 'X-Id', value: '9' })
  })

  it('runs once per data row, with the row as variables', async () => {
    const { deps, sent } = world()
    const request = item(
      'r',
      'http://a/{{user}}',
      `pm.test('row ' + pm.info.iteration + ' ' + pm.iterationData.get('user'), () => {})`,
    )
    const { results } = await run(deps, {
      items: [request],
      iterations: 3,
      data: [{ user: 'ada' }, { user: 'alan' }],
    })
    expect(sent.map((r) => r.url)).toEqual(['http://a/ada', 'http://a/alan', 'http://a/alan'])
    expect(results[1]!.tests[0]!.name).toBe('row 1 alan')
  })

  it('records failed requests with their details and can stop there', async () => {
    const { deps, sent } = world(() => ({ status: 500, body: '{"message":"boom"}' }))
    const bad = item('bad', 'http://a', `pm.test('ok', () => pm.response.to.have.status(200))`)
    const all = await run(deps, { items: [bad, item('next', 'http://a')] })
    expect(all.results[0]).toMatchObject({
      passed: false,
      httpStatus: 500,
      responseExcerpt: '{"message":"boom"}',
    })
    // A status alone is not a failure: only a test can say what is wrong.
    expect(all.results[1]!.passed).toBe(true)

    sent.length = 0
    const stopped = await run(deps, {
      items: [bad, item('next', 'http://a')],
      stopOnFailure: true,
    })
    expect(stopped.end).toBe('stopped')
    expect(sent).toHaveLength(1)
  })

  it('reports script errors and missing variables, and sends neither', async () => {
    const { deps, sent } = world()
    const { results } = await run(deps, {
      items: [item('a', 'http://a', '', 'oops()'), item('b', 'http://{{nowhere}}')],
    })
    expect(results[0]!.error).toContain("'oops' is not defined")
    expect(results[1]!.error).toContain('{{nowhere}}')
    expect(sent).toHaveLength(0)
  })

  it('does not run scripts that are not trusted', async () => {
    const { deps } = world()
    const { results } = await run(deps, {
      items: [item('a', 'http://a', `pm.test('t', () => {})`)],
      runScripts: false,
    })
    expect(results[0]!.tests).toEqual([])
    expect(results[0]!.logs[0]!.message).toContain('not trusted')
  })

  it('stops after the current request, or cancels without recording it', async () => {
    const control: RunControl = { stop: false, cancelled: false, executionId: null }
    const stopping = world(() => {
      control.stop = true
      return { status: 200, body: '' }
    })
    const items = [item('a', 'http://a'), item('b', 'http://a')]
    const stopped = await run(stopping.deps, { items }, session(), control)
    expect([stopped.end, stopped.results.length]).toEqual(['stopped', 1])

    Object.assign(control, { stop: false, cancelled: false })
    const cancelling = world(() => {
      control.cancelled = true
      return { status: 200, body: '' }
    })
    const cancelled = await run(cancelling.deps, { items }, session(), control)
    expect([cancelled.end, cancelled.results.length]).toEqual(['cancelled', 0])
  })

  it('does not wait out the delay once a stop is asked for', async () => {
    const control: RunControl = { stop: false, cancelled: false, executionId: null }
    const { deps } = world(() => {
      control.stop = true
      return { status: 200, body: '' }
    })
    let slept = false
    await runCollection(
      { ...deps, onResult: () => {}, sleep: async () => void (slept = true) },
      {
        items: [item('a', 'http://a'), item('b', 'http://a')],
        iterations: 1,
        delayMs: 60_000,
        stopOnFailure: false,
        data: [],
        runScripts: true,
      },
      session(),
      control,
    )
    expect(slept).toBe(false)
  })

  it('refuses an unreasonably large run', async () => {
    const { deps } = world()
    await expect(run(deps, { items: [item('a', 'x')], iterations: 20_000 })).rejects.toThrow(
      'limited to',
    )
  })
})

describe('reports', () => {
  it('hide secrets, summarize, and escape what servers and scripts wrote', async () => {
    const { deps } = world(() => ({ status: 200, body: 'echo s3cret-value' }))
    const variables = session()
    variables.environment = [
      { id: '1', enabled: true, key: 'key', value: 's3cret-value', secret: true },
    ]
    const request = item(
      '<img src=x>',
      'http://a/{{key}}',
      `console.log(pm.environment.get('key'))
       pm.test('a & "b"', () => pm.expect(pm.response.text()).to.equal(''))
       pm.test.skip('later')`,
    )
    const { results } = await run(deps, { items: [request] }, variables)
    expect(JSON.stringify(results)).not.toContain('s3cret-value')
    expect(summarize(results)).toMatchObject({ failedRequests: 1, failedTests: 1, skippedTests: 1 })

    const report = {
      name: 'Shop',
      startedAt: '2026-01-01T00:00:00Z',
      durationMs: 1500,
      end: 'finished' as const,
      results,
    }
    const html = formatReport(report, 'html')
    expect(html).toContain('&lt;img src=x&gt;')
    expect(html).not.toContain('<img')
    const xml = formatReport(report, 'xml')
    expect(xml).toContain('tests="2" failures="1" errors="0"')
    expect(xml).toContain('name="a &amp; &quot;b&quot;"')
    expect(JSON.parse(formatReport(report, 'json')).summary.requests).toBe(1)
  })
})
