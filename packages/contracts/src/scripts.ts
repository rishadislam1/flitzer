/** What goes into the script sandbox and what comes out. Only plain data crosses the boundary. */
import { z } from 'zod'
import { HTTP_REQUEST_METHODS, MAX_REQUEST_BODY } from './http'

export const SCRIPT_PHASES = ['prerequest', 'test'] as const
export const SCRIPT_SCOPES = ['environment', 'globals', 'collection', 'local'] as const
export const MAX_SCRIPT_LENGTH = 1_000_000
export const MAX_REPORT_LENGTH = 20 * 1024 * 1024

const header = z.strictObject({ name: z.string().max(1_000), value: z.string().max(64_000) })
const values = z.record(z.string().max(200), z.string().max(64_000))

export const scriptContextSchema = z.strictObject({
  request: z.strictObject({
    method: z.enum(HTTP_REQUEST_METHODS),
    url: z.string().max(16_000),
    headers: z.array(header).max(1_000),
    body: z.string().max(MAX_REQUEST_BODY),
  }),
  /** Absent for a pre-request script. The body is read by the main process from `bodyId`. */
  response: z
    .strictObject({
      code: z.int(),
      status: z.string(),
      responseTime: z.number(),
      size: z.int(),
      headers: z.array(z.tuple([z.string(), z.string()])),
      bodyId: z.uuid(),
    })
    .nullable(),
  variables: z.strictObject({
    globals: values,
    collection: values,
    environment: values,
    data: values,
    local: values,
  }),
  info: z.strictObject({
    requestName: z.string().max(16_000),
    iteration: z.int().min(0),
    iterationCount: z.int().min(1),
  }),
})

export const scriptRunSchema = z.strictObject({
  executionId: z.uuid(),
  phase: z.enum(SCRIPT_PHASES),
  script: z.string().max(MAX_SCRIPT_LENGTH),
  context: scriptContextSchema,
})

export const testResultSchema = z.strictObject({
  name: z.string().max(500),
  status: z.enum(['passed', 'failed', 'skipped']),
  error: z.string().max(2_000).nullable(),
})

export const scriptLogSchema = z.strictObject({
  level: z.enum(['log', 'info', 'warn', 'error']),
  message: z.string().max(4_000),
})

export const variableChangeSchema = z.strictObject({
  scope: z.enum(SCRIPT_SCOPES),
  op: z.enum(['set', 'unset']),
  key: z.string().min(1).max(200),
  value: z.string().max(64_000),
})

export const scriptResultSchema = z.strictObject({
  tests: z.array(testResultSchema).max(500),
  logs: z.array(scriptLogSchema).max(300),
  /** The script itself failed: a syntax error, an exception or a limit. */
  error: z.string().max(2_000).nullable(),
  changes: z.array(variableChangeSchema).max(1_000),
  /** The request headers after a pre-request script changed them, otherwise null. */
  headers: z.array(header).max(500).nullable(),
})

export const scriptCancelSchema = z.strictObject({ executionId: z.uuid() })

export const REPORT_FORMATS = ['html', 'json', 'xml', 'md'] as const
export const reportSchema = z.strictObject({
  format: z.enum(REPORT_FORMATS),
  name: z.string().max(200),
  content: z.string().max(MAX_REPORT_LENGTH),
})

export type ScriptScope = (typeof SCRIPT_SCOPES)[number]
export type ScriptPhase = (typeof SCRIPT_PHASES)[number]
export type ScriptContext = z.infer<typeof scriptContextSchema>
export type ScriptRun = z.infer<typeof scriptRunSchema>
export type ScriptResult = z.infer<typeof scriptResultSchema>
export type TestResult = z.infer<typeof testResultSchema>
export type ScriptLog = z.infer<typeof scriptLogSchema>
export type VariableChange = z.infer<typeof variableChangeSchema>
export type ReportFormat = (typeof REPORT_FORMATS)[number]
export type Report = z.infer<typeof reportSchema>
