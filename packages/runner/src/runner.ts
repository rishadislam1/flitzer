/** Runs requests one after another, once per iteration, and records what happened. */
import type {
  ScriptLog,
  TestResult,
  Variable,
  VariableChange,
  RequestDefinition,
} from '@flitzer/contracts'
import { executeStep, hasFailed, type StepDeps, type StepOutcome } from './pipeline'
import type { VariableSession } from './variables'

/** A row of a data file. */
export type DataRow = Record<string, string>

export const MAX_RUN_REQUESTS = 10_000
const BODY_EXCERPT = 2_000

export interface RunItem {
  /** The desktop also keeps the id of the saved request here. */
  draft: RequestDefinition & { savedId?: string }
  /** Folder path and request name. */
  name: string
}

export interface RunOptions {
  items: RunItem[]
  iterations: number
  delayMs: number
  stopOnFailure: boolean
  data: DataRow[]
  runScripts: boolean
}

export interface RequestReport {
  iteration: number
  name: string
  method: string
  url: string
  passed: boolean
  httpStatus: number | null
  durationMs: number | null
  /** Why it failed, apart from failed tests. */
  error: string | null
  tests: TestResult[]
  logs: ScriptLog[]
  /** The start of the response, kept for failed requests only. */
  responseExcerpt: string | null
}

export interface RunControl {
  /** Finish the current request, then stop. */
  stop: boolean
  /** Abort the current request too. */
  cancelled: boolean
  /** The request in flight, so it can be aborted. */
  executionId: string | null
}

export type RunEnd = 'finished' | 'stopped' | 'cancelled'

export interface RunnerDeps extends StepDeps {
  onResult: (report: RequestReport) => void
  /** Saves variable changes; omitted when the run should leave them alone. */
  persist?: (changes: VariableChange[]) => Promise<void>
  sleep?: (ms: number) => Promise<void>
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Hides the values of secret variables wherever a server or script echoed them. */
export function redactor(...scopes: Variable[][]) {
  const secrets = scopes
    .flat()
    .filter((variable) => variable.secret && variable.value.length >= 4)
    .map((variable) => variable.value)
    .sort((a, b) => b.length - a.length)
  return (text: string) => secrets.reduce((out, secret) => out.replaceAll(secret, '••••'), text)
}

function report(
  item: RunItem,
  iteration: number,
  outcome: StepOutcome,
  hide: (text: string) => string,
): RequestReport {
  const response = outcome.result?.status === 'completed' ? outcome.result.response : undefined
  const failure = outcome.result?.status === 'failed' ? outcome.result.error : undefined
  const passed = !hasFailed(outcome)
  const error = outcome.invalid ?? failure?.message ?? outcome.scriptError
  return {
    iteration,
    name: item.name,
    method: item.draft.method,
    url: hide(item.draft.url),
    passed,
    httpStatus: response?.status ?? null,
    durationMs: response ? Math.round(response.timings.totalMs) : null,
    error: error ? hide(error) : null,
    tests: outcome.tests.map((test) => ({
      ...test,
      name: hide(test.name),
      error: test.error && hide(test.error),
    })),
    logs: outcome.logs.map((log) => ({ ...log, message: hide(log.message) })),
    responseExcerpt:
      passed || response?.body.encoding !== 'utf8'
        ? null
        : hide(response.body.preview).slice(0, BODY_EXCERPT),
  }
}

export async function runCollection(
  deps: RunnerDeps,
  options: RunOptions,
  session: VariableSession,
  control: RunControl,
): Promise<RunEnd> {
  const { items, iterations, data } = options
  if (items.length * iterations > MAX_RUN_REQUESTS) {
    throw new Error(`A run is limited to ${MAX_RUN_REQUESTS} requests. Use fewer iterations.`)
  }
  const sleep = deps.sleep ?? wait
  let first = true

  for (let iteration = 0; iteration < iterations; iteration++) {
    // With more iterations than rows, the last row is used again.
    session.data = data[iteration] ?? data.at(-1) ?? {}
    session.local = {}
    for (const item of items) {
      // Not started if a stop is already asked for: nothing would cut the delay short.
      const asked = control.stop || control.cancelled
      if (!first && !asked && options.delayMs > 0) await sleep(options.delayMs)
      first = false
      if (control.cancelled) return 'cancelled'
      if (control.stop) return 'stopped'

      const executionId = crypto.randomUUID()
      control.executionId = executionId
      const outcome = await executeStep(deps, {
        draft: item.draft,
        executionId,
        session,
        info: { requestName: item.name, iteration, iterationCount: iterations },
        runScripts: options.runScripts,
        isCancelled: () => control.cancelled,
      })
      control.executionId = null
      if (outcome.changes.length > 0) await deps.persist?.(outcome.changes)
      // An aborted request neither passed nor failed.
      if (control.cancelled) return 'cancelled'

      const hide = redactor(session.globals, session.collection, session.environment)
      const result = report(item, iteration, outcome, hide)
      deps.onResult(result)
      if (!result.passed && options.stopOnFailure) return 'stopped'
    }
  }
  return 'finished'
}
