/** What the server asks for, and doing it with the same engine and runner as the desktop. */
import {
  requestDefinitionSchema,
  variableSchema,
  type RequestDefinition,
  type Variable,
} from '@flitzer/contracts'
import { HttpEngine } from '@flitzer/engine'
import { runCollection, type RequestReport, type RunItem } from '@flitzer/runner'
import { runScript } from '@flitzer/sandbox'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { createGuard } from './guard'

const itemSchema = z.object({
  id: z.string(),
  kind: z.enum(['collection', 'folder', 'request']),
  parentId: z.string().nullable(),
  name: z.string(),
  position: z.number(),
  content: z.string(),
})

export const jobSchema = z.object({
  runId: z.string(),
  kind: z.enum(['request', 'collection']),
  limits: z.object({
    requestTimeoutMs: z.number().int().positive(),
    runTimeoutMs: z.number().int().positive(),
    maxRequests: z.number().int().positive(),
    maxResponseBytes: z.number().int().positive(),
  }),
  maxResponseMs: z.number().int().positive().nullable(),
  allowedHosts: z.array(z.string()),
  secrets: z.record(z.string(), z.string()),
  request: z
    .object({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
      url: z.string(),
      headers: z.array(z.object({ name: z.string(), value: z.string() })),
      body: z.string().nullable(),
      expectedStatus: z.number().int().nullable(),
    })
    .nullable(),
  items: z.array(itemSchema),
  rootId: z.string().nullable(),
  environment: z.string().nullable(),
})
export type Job = z.infer<typeof jobSchema>

export interface JobResult {
  outcome: 'passed' | 'failed' | 'error'
  durationMs: number
  /** The average over the requests that got a response. */
  responseMs: number | null
  httpStatus: number | null
  total: number
  failed: number
  error: string | null
  report: { requests: RequestReport[] }
}

export interface RunnerSettings {
  allowRanges: string[]
  blockedPorts?: number[]
}

const MAX_LOGS = 100
const MAX_LOG_LENGTH = 1_000

function singleRequest(request: NonNullable<Job['request']>): RunItem {
  const draft: RequestDefinition = requestDefinitionSchema.parse({
    method: request.method,
    url: request.url,
    params: [],
    headers: request.headers.map((header, index) => ({
      id: `h${index}`,
      enabled: true,
      key: header.name,
      value: header.value,
    })),
    auth: {
      type: 'none',
      token: '',
      username: '',
      password: '',
      keyName: '',
      keyValue: '',
      keyIn: 'header',
    },
    body: { type: request.body ? 'text' : 'none', text: request.body ?? '', fields: [], parts: [] },
    scripts: { preRequest: '', postResponse: '' },
    settings: { timeoutMs: 30_000, followRedirects: true, verifyTls: true },
  })
  return { draft, name: 'Check' }
}

/** The requests of a collection or folder, depth first, in their saved order. */
function collectionItems(job: Job): RunItem[] {
  const found: RunItem[] = []
  const walk = (parentId: string, names: string[]) => {
    const children = job.items
      .filter((item) => item.parentId === parentId)
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
    for (const item of children) {
      if (item.kind !== 'request') walk(item.id, [...names, item.name])
      else {
        const { definition } = JSON.parse(item.content) as { definition: unknown }
        found.push({
          draft: requestDefinitionSchema.parse(definition),
          name: [...names, item.name].join(' / '),
        })
      }
    }
  }
  if (job.rootId) walk(job.rootId, [])
  return found
}

function variables(content: string | null | undefined): Variable[] {
  if (!content) return []
  const parsed = JSON.parse(content) as { variables?: unknown }
  return variableSchema.array().parse(parsed.variables ?? [])
}

/** Monitor secrets are the strongest variables, and are hidden from reports like any secret. */
function withSecrets(environment: Variable[], secrets: Record<string, string>): Variable[] {
  return [
    ...environment.filter((v) => !Object.hasOwn(secrets, v.key.trim())),
    ...Object.entries(secrets).map(([key, value]) => ({
      id: key.slice(0, 100),
      enabled: true,
      key,
      value,
      secret: true,
    })),
  ]
}

/** Why a finished request still counts against the check. */
function judge(job: Job, result: RequestReport): RequestReport {
  const fail = (error: string) => ({ ...result, passed: false, error })
  const expected = job.request?.expectedStatus
  // An expected status decides, so that waiting for a 404 is possible.
  if (expected && result.httpStatus !== null && result.httpStatus !== expected) {
    return fail(`Expected status ${expected}, got ${result.httpStatus}`)
  }
  if (!result.passed) return result
  // A test decides for itself; without one an error status is a failure.
  if (!expected && !result.tests.length && (result.httpStatus ?? 0) >= 400) {
    return fail(`Status ${result.httpStatus}`)
  }
  if (job.maxResponseMs && (result.durationMs ?? 0) > job.maxResponseMs) {
    return fail(`Took ${result.durationMs} ms; the limit is ${job.maxResponseMs} ms`)
  }
  return result
}

const trim = (result: RequestReport): RequestReport => ({
  ...result,
  logs: result.logs
    .slice(0, MAX_LOGS)
    .map((log) => ({ ...log, message: log.message.slice(0, MAX_LOG_LENGTH) })),
})

/** The server takes reports of a limited size; details go before results do. */
function fit(results: RequestReport[]): RequestReport[] {
  if (JSON.stringify(results).length <= 1_500_000) return results
  return results.map((r) => ({ ...r, logs: [], responseExcerpt: null }))
}

export async function executeJob(job: Job, settings: RunnerSettings): Promise<JobResult> {
  const started = Date.now()
  const results: RequestReport[] = []
  const finish = (error: string | null, outcome?: JobResult['outcome']): JobResult => {
    const times = results.flatMap((r) => (r.durationMs === null ? [] : [r.durationMs]))
    const failed = results.filter((r) => !r.passed)
    return {
      outcome: outcome ?? (failed.length ? 'failed' : 'passed'),
      durationMs: Date.now() - started,
      responseMs: times.length ? Math.round(times.reduce((a, b) => a + b) / times.length) : null,
      httpStatus: results.at(-1)?.httpStatus ?? null,
      total: results.length,
      failed: failed.length,
      error: error ?? failed[0]?.error ?? failed[0]?.tests.find((t) => t.error)?.error ?? null,
      report: { requests: fit(results) },
    }
  }

  const directory = await mkdtemp(path.join(os.tmpdir(), 'flitzer-run-'))
  const engine = new HttpEngine({
    bodyDirectory: directory,
    userAgent: 'Flitzer-Monitor',
    maxBodyBytes: job.limits.maxResponseBytes,
    guard: createGuard({
      allowedHosts: job.allowedHosts,
      allowRanges: settings.allowRanges,
      blockedPorts: settings.blockedPorts,
    }),
  })
  try {
    const items = job.request ? [singleRequest(job.request)] : collectionItems(job)
    if (!items.length) return finish('There is no request to run', 'error')
    if (items.length > job.limits.maxRequests) {
      return finish(`A run is limited to ${job.limits.maxRequests} requests`, 'error')
    }
    const root = job.items.find((item) => item.id === job.rootId)
    await runCollection(
      {
        onResult: (result) => results.push(trim(judge(job, result))),
        execute: (request) =>
          engine.execute({
            ...request,
            settings: {
              ...request.settings,
              timeoutMs: Math.min(
                request.settings.timeoutMs || job.limits.requestTimeoutMs,
                job.limits.requestTimeoutMs,
              ),
              verifyTls: true,
              proxyUrl: null,
            },
          }),
        runScript: async ({ phase, script, context }) => {
          const { response, ...rest } = context
          if (!response) return runScript({ ...rest, phase, script, response: null })
          const { bodyId, ...summary } = response
          const { data } = await engine.readBody(bodyId, 0, 5 * 1024 * 1024)
          const body = data.toString('utf8')
          return runScript({ ...rest, phase, script, response: { ...summary, body } })
        },
      },
      { items, iterations: 1, delayMs: 0, stopOnFailure: false, data: [], runScripts: true },
      {
        globals: [],
        collection: variables(root?.content),
        environment: withSecrets(variables(job.environment), job.secrets),
        local: {},
        data: {},
      },
      { stop: false, cancelled: false, executionId: null },
    )
    return finish(null)
  } catch (error) {
    return finish(error instanceof Error ? error.message : String(error), 'error')
  } finally {
    await engine.dispose()
    await rm(directory, { recursive: true, force: true })
  }
}
