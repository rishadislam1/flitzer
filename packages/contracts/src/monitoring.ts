/** Cloud monitors as the page sees them. The server checks every rule; this checks the shape. */
import { z } from 'zod'

const id = z.uuid()
const inWorkspace = z.strictObject({ workspaceId: id })
const inMonitor = z.strictObject({ workspaceId: id, monitorId: id })
const nothing = z.undefined()

const runStatus = z.enum(['queued', 'running', 'passed', 'failed', 'error'])
const header = z.object({ name: z.string().min(1).max(200), value: z.string().max(4000) })

const run = z.object({
  id,
  status: runStatus,
  trigger: z.enum(['schedule', 'manual']),
  queuedAt: z.string(),
  finishedAt: z.string().nullable(),
  durationMs: z.number().nullable(),
  responseMs: z.number().nullable(),
  httpStatus: z.number().nullable(),
  total: z.number(),
  failed: z.number(),
  error: z.string().nullable(),
})

const fields = {
  name: z.string().trim().min(1).max(100),
  kind: z.enum(['request', 'collection']),
  intervalMinutes: z.number().int().min(1).max(10_080),
  collectionId: id.nullable(),
  environmentId: id.nullable(),
  method: z.string().max(10),
  url: z.string().max(2000),
  headers: z.array(header).max(50),
  body: z.string().max(100_000).nullable(),
  expectedStatus: z.number().int().min(100).max(599).nullable(),
  maxResponseMs: z.number().int().min(1).max(600_000).nullable(),
  failureThreshold: z.number().int().min(1).max(10),
  alertUserIds: z.array(id).max(5),
  allowedHosts: z.array(z.string().max(253)).max(10),
}

/** Null secrets keep what the server holds; an empty object removes it. */
const definition = z.strictObject({
  ...fields,
  secrets: z.record(z.string().max(100), z.string().max(4000)).nullable(),
})

const monitor = z.object({
  ...fields,
  id,
  paused: z.boolean(),
  nextRunAt: z.string(),
  secretNames: z.array(z.string()),
  state: z.enum(['unknown', 'up', 'down']),
  lastRun: run.nullable(),
  uptime24h: z.number().nullable(),
})

const request = z.object({
  iteration: z.number(),
  name: z.string(),
  method: z.string(),
  url: z.string(),
  passed: z.boolean(),
  httpStatus: z.number().nullable(),
  durationMs: z.number().nullable(),
  error: z.string().nullable(),
  tests: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['passed', 'failed', 'skipped']),
      error: z.string().nullish(),
    }),
  ),
  logs: z.array(z.object({ level: z.string(), message: z.string() })),
  responseExcerpt: z.string().nullable(),
})

const limits = z.object({
  minIntervalMinutes: z.number(),
  maxMonitorsPerWorkspace: z.number(),
  maxRequestsPerRun: z.number(),
  requestTimeoutSeconds: z.number(),
  runTimeoutSeconds: z.number(),
  maxResponseBytes: z.number(),
  retentionDays: z.number(),
  alertRepeatMinutes: z.number(),
  secretsAvailable: z.boolean(),
  emailAvailable: z.boolean(),
  workersConfigured: z.boolean(),
  workerLastSeenAt: z.string().nullable(),
})

const stats = z.object({
  days: z.number(),
  runs: z.number(),
  passed: z.number(),
  uptime: z.number().nullable(),
  averageResponseMs: z.number().nullable(),
  p95ResponseMs: z.number().nullable(),
})

const call = <Q extends z.ZodType, S extends z.ZodType>(request: Q, response: S) => ({
  request,
  response,
})

export const monitoringContract = {
  monitorLimits: call(nothing, limits),
  monitors: call(inWorkspace, z.array(monitor)),
  saveMonitor: call(
    z.strictObject({ workspaceId: id, monitorId: id.nullable(), monitor: definition }),
    monitor,
  ),
  deleteMonitor: call(inMonitor, nothing),
  pauseMonitor: call(
    z.strictObject({ workspaceId: id, monitorId: id, paused: z.boolean() }),
    monitor,
  ),
  runMonitor: call(inMonitor, run),
  monitorRuns: call(inMonitor, z.array(run)),
  monitorRun: call(
    z.strictObject({ workspaceId: id, monitorId: id, runId: id }),
    z.object({ run, report: z.object({ requests: z.array(request) }).nullable() }),
  ),
  monitorStats: call(
    z.strictObject({ workspaceId: id, monitorId: id, days: z.number().int().min(1).max(90) }),
    stats,
  ),
  /** What a monitor of this workspace can be pointed at. */
  sharedItems: call(
    inWorkspace,
    z.array(z.strictObject({ id, kind: z.enum(['collection', 'environment']), name: z.string() })),
  ),
} as const

export type Monitor = z.infer<typeof monitor>
export type MonitorDefinition = z.infer<typeof definition>
export type MonitorRun = z.infer<typeof run>
export type MonitorLimits = z.infer<typeof limits>
export type MonitorStats = z.infer<typeof stats>
