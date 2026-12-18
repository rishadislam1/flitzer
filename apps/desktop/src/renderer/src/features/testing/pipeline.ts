/** One request from start to end: pre-request script, send, post-response script. */
import type {
  ExecutionResult,
  HttpRequest,
  ScriptContext,
  ScriptLog,
  ScriptPhase,
  ScriptResult,
  ScriptRun,
  TestResult,
  VariableChange,
} from '@flitzer/contracts'
import { buildRequest } from '@/features/request/buildRequest'
import type { RequestDraft } from '@/store/workspace'
import { fromValues, toValues, updateSession, type VariableSession } from './variables'

export interface StepDeps {
  runScript: (run: ScriptRun) => Promise<ScriptResult>
  execute: (request: HttpRequest) => Promise<ExecutionResult>
}

export interface StepInput {
  draft: RequestDraft
  executionId: string
  /** Changed by the scripts as they run. */
  session: VariableSession
  info: ScriptContext['info']
  /** False for scripts the user has not trusted. */
  runScripts: boolean
  isCancelled: () => boolean
}

export interface StepOutcome {
  result?: ExecutionResult
  /** Why nothing was sent. */
  invalid?: string
  tests: TestResult[]
  logs: ScriptLog[]
  scriptError: string | null
  /** Changes to stored variables, for saving. */
  changes: VariableChange[]
}

const CANCELLED: ExecutionResult = {
  status: 'failed',
  error: { code: 'CANCELLED', message: 'Cancelled', phase: null, cause: null },
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function executeStep(deps: StepDeps, input: StepInput): Promise<StepOutcome> {
  const { executionId, session, info, isCancelled } = input
  let { draft } = input
  const outcome: StepOutcome = { tests: [], logs: [], scriptError: null, changes: [] }

  const script = async (phase: ScriptPhase, response: ScriptContext['response']) => {
    const source = phase === 'prerequest' ? draft.scripts.preRequest : draft.scripts.postResponse
    if (!source.trim()) return null
    const name = phase === 'prerequest' ? 'Pre-request script' : 'Post-response script'
    if (!input.runScripts) {
      outcome.logs.push({ level: 'warn', message: `${name} skipped: scripts are not trusted` })
      return null
    }
    const result = await deps.runScript({
      executionId,
      phase,
      script: source,
      context: {
        request: {
          method: draft.method,
          url: draft.url,
          headers: draft.headers
            .filter((row) => row.enabled && row.key.trim())
            .map((row) => ({ name: row.key.trim(), value: row.value })),
          body: draft.body.text,
        },
        response,
        variables: {
          globals: toValues(session.globals),
          collection: toValues(session.collection),
          environment: toValues(session.environment),
          data: session.data,
          local: session.local,
        },
        info,
      },
    })
    outcome.tests.push(...result.tests)
    outcome.logs.push(...result.logs)
    if (result.error) outcome.scriptError = `${name}: ${result.error}`
    outcome.changes.push(...result.changes.filter((change) => change.scope !== 'local'))
    updateSession(session, result.changes)
    return result
  }

  try {
    const before = await script('prerequest', null)
    if (isCancelled()) return { ...outcome, result: CANCELLED }
    if (before?.error) {
      return { ...outcome, invalid: `${outcome.scriptError}. The request was not sent.` }
    }
    if (before?.headers) {
      const headers = before.headers.map((header, index) => ({
        id: `script-${index}`,
        enabled: true,
        key: header.name,
        value: header.value,
      }))
      draft = { ...draft, headers }
    }

    const request = buildRequest(
      draft,
      executionId,
      session.globals,
      session.collection,
      session.environment,
      fromValues(session.data),
      fromValues(session.local),
    )
    outcome.result = await deps.execute(request)
    if (outcome.result.status !== 'completed' || isCancelled()) return outcome

    const { response } = outcome.result
    await script('test', {
      code: response.status,
      status: response.statusText,
      responseTime: Math.round(response.timings.totalMs),
      size: response.body.sizeBytes,
      headers: response.headers,
      bodyId: response.body.id,
    })
  } catch (error) {
    if (isCancelled()) return { ...outcome, result: outcome.result ?? CANCELLED }
    // After a response, a failure belongs to the script, not the request.
    if (outcome.result) outcome.scriptError = `Post-response script: ${message(error)}`
    else outcome.invalid = message(error)
  }
  return outcome
}

export function hasFailed(outcome: StepOutcome): boolean {
  return Boolean(
    outcome.invalid ||
    outcome.scriptError ||
    outcome.result?.status === 'failed' ||
    outcome.tests.some((test) => test.status === 'failed'),
  )
}
