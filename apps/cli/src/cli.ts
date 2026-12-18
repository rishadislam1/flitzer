/** `flitzer run` and `flitzer diff`, for terminals and CI. Returns the exit code. */
import {
  collectionTreeSchema,
  type CollectionTree,
  type HttpRequest,
  type Variable,
} from '@flitzer/contracts'
import { HttpEngine } from '@flitzer/engine'
import { detect, importText, parseText } from '@flitzer/interchange'
import {
  formatReport,
  parseDataFile,
  runCollection,
  summarize,
  type RequestReport,
  type RunItem,
} from '@flitzer/runner'
import { runScript } from '@flitzer/sandbox'
import { changelog, diffTrees } from '@flitzer/versioning'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

export const USAGE = `Usage:
  flitzer run <collection file> [options]
  flitzer diff <old file> <new file> [--fail-on-breaking]

Run options:
  --env <file>              Variables: {"name": "value"} or a Postman environment
  --var <name=value>        Set a variable (repeatable)
  --secret <name[=ENV]>     Take a secret from the environment variable ENV (or name)
  --folder <path>           Only this folder, such as "Users / Admin"
  --data <file>             CSV or JSON rows, one iteration each
  --iterations <n>          Repeat the run
  --delay <ms>              Pause between requests
  --timeout <ms>            Per request (default 30000)
  --bail                    Stop at the first failure
  --no-scripts              Do not run the collection's scripts
  --report <format=file>    json, junit or html (repeatable)

Exit codes: 0 passed, 1 failed, 2 could not run.`

/** The command line or a file is wrong: exit 2. */
class UsageError extends Error {}

export interface Io {
  env: Record<string, string | undefined>
  out: (line: string) => void
  err: (line: string) => void
}

async function load(file: string): Promise<CollectionTree> {
  const text = await readFile(file, 'utf8').catch(() => {
    throw new UsageError(`Cannot read ${file}`)
  })
  const parsed = parseText(text)
  if (detect(parsed) === 'flitzer') return collectionTreeSchema.parse(parsed.collection)
  return importText(text).tree
}

const variable = (key: string, value: string, secret = false): Variable => ({
  id: key.slice(0, 100),
  enabled: true,
  key,
  value,
  secret,
})

async function environmentFile(file: string): Promise<Variable[]> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    throw new UsageError(`${file} is not a readable JSON file`)
  }
  const values = (parsed as { values?: unknown }).values
  const list = Array.isArray(values)
    ? (values as { key: unknown; value: unknown; enabled?: boolean; type?: string }[])
        .filter((item) => item.enabled !== false)
        .map((item) => variable(String(item.key), String(item.value ?? ''), item.type === 'secret'))
    : Object.entries(parsed as Record<string, unknown>).map(([key, value]) =>
        variable(key, String(value)),
      )
  return list
}

/** Requests depth first, in their saved order. */
function items(tree: CollectionTree, folder: string | undefined): RunItem[] {
  const found: RunItem[] = []
  const walk = (node: CollectionTree, names: string[]) => {
    for (const child of node.children ?? []) {
      const path = [...names, child.name]
      if (!child.definition) walk(child, path)
      else found.push({ draft: child.definition, name: path.join(' / ') })
    }
  }
  walk(tree, [])
  if (!folder) return found
  return found.filter((item) => item.name.startsWith(`${folder} / `))
}

function integer(value: string | undefined, fallback: number, name: string, max: number) {
  if (value === undefined) return fallback
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0 || number > max) {
    throw new UsageError(`${name} must be a whole number from 0 to ${max}`)
  }
  return number
}

async function run(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      env: { type: 'string' },
      var: { type: 'string', multiple: true },
      secret: { type: 'string', multiple: true },
      folder: { type: 'string' },
      data: { type: 'string' },
      iterations: { type: 'string' },
      delay: { type: 'string' },
      timeout: { type: 'string' },
      bail: { type: 'boolean' },
      'no-scripts': { type: 'boolean' },
      report: { type: 'string', multiple: true },
    },
  })
  const [file] = positionals
  if (!file) throw new UsageError('Name the collection file to run.')

  const reports = (values.report ?? []).map((spec) => {
    const at = spec.indexOf('=')
    const format = spec.slice(0, at)
    const target = spec.slice(at + 1)
    if (at < 0 || !target || !['json', 'junit', 'html'].includes(format)) {
      throw new UsageError(`--report takes json=, junit= or html= and a file, not "${spec}"`)
    }
    return { format: format === 'junit' ? ('xml' as const) : (format as 'json' | 'html'), target }
  })

  const tree = await load(file)
  const environment = values.env ? await environmentFile(values.env) : []
  const set = (entry: Variable) => {
    const at = environment.findIndex((item) => item.key === entry.key)
    if (at >= 0) environment[at] = entry
    else environment.push(entry)
  }
  for (const pair of values.var ?? []) {
    const at = pair.indexOf('=')
    if (at < 1) throw new UsageError(`--var takes name=value, not "${pair}"`)
    set(variable(pair.slice(0, at), pair.slice(at + 1)))
  }
  for (const spec of values.secret ?? []) {
    const [name = '', source = name] = spec.split('=')
    const value = io.env[source]
    if (!value) throw new UsageError(`The environment variable ${source} is not set.`)
    set(variable(name, value, true))
  }
  // A collection's secrets are blank in its file: what is given here fills them.
  const collection = (tree.variables ?? []).filter(
    (item) => !(item.value === '' && environment.some((given) => given.key === item.key)),
  )

  const selected = items(tree, values.folder)
  if (!selected.length) throw new UsageError('There is no request to run.')
  let data: Record<string, string>[] = []
  if (values.data) {
    const text = await readFile(values.data, 'utf8').catch(() => {
      throw new UsageError(`Cannot read ${values.data}`)
    })
    data = parseDataFile(values.data, text)
  }
  const timeout = integer(values.timeout, 30_000, '--timeout', 600_000)

  const directory = await mkdtemp(path.join(os.tmpdir(), 'flitzer-cli-'))
  const engine = new HttpEngine({ bodyDirectory: directory, userAgent: 'Flitzer-CLI' })
  const results: RequestReport[] = []
  const startedAt = new Date().toISOString()
  const began = Date.now()
  try {
    const end = await runCollection(
      {
        onResult: (result) => {
          results.push(result)
          io.out(
            `${result.passed ? '  ok  ' : '  FAIL'} ${result.name}  ${result.httpStatus ?? '-'}  ${Math.round(result.durationMs ?? 0)} ms`,
          )
          if (result.error) io.out(`        ${result.error}`)
          for (const test of result.tests.filter((item) => item.status === 'failed')) {
            io.out(`        ${test.name}: ${test.error}`)
          }
        },
        execute: (request: HttpRequest) =>
          engine.execute({
            ...request,
            settings: { ...request.settings, timeoutMs: request.settings.timeoutMs || timeout },
          }),
        runScript: async ({ phase, script, context }) => {
          const { response, ...rest } = context
          if (!response) return runScript({ ...rest, phase, script, response: null })
          const { bodyId, ...summary } = response
          const { data: bytes } = await engine.readBody(bodyId, 0, 5 * 1024 * 1024)
          return runScript({
            ...rest,
            phase,
            script,
            response: { ...summary, body: bytes.toString('utf8') },
          })
        },
      },
      {
        items: selected,
        iterations: data.length || Math.max(1, integer(values.iterations, 1, '--iterations', 1000)),
        delayMs: integer(values.delay, 0, '--delay', 60_000),
        stopOnFailure: !!values.bail,
        data,
        runScripts: !values['no-scripts'],
      },
      { globals: [], collection, environment, local: {}, data: {} },
      { stop: false, cancelled: false, executionId: null },
    )
    const totals = summarize(results)
    io.out(
      `\n${totals.requests} requests, ${totals.failedRequests} failed; ${totals.tests} tests, ${totals.failedTests} failed`,
    )
    const report = { name: tree.name, startedAt, durationMs: Date.now() - began, end, results }
    for (const { format, target } of reports) {
      await writeFile(target, formatReport(report, format), 'utf8')
      io.out(`Report written to ${target}`)
    }
    return totals.failedRequests ? 1 : 0
  } finally {
    await engine.dispose()
    await rm(directory, { recursive: true, force: true })
  }
}

async function diff(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { 'fail-on-breaking': { type: 'boolean' } },
  })
  const [before, after] = positionals
  if (!before || !after) throw new UsageError('Name the old and the new collection file.')
  const changes = diffTrees(await load(before), await load(after))
  io.out(changelog('Changes', changes))
  return values['fail-on-breaking'] && changes.some((change) => change.breaking) ? 1 : 0
}

export async function main(argv: string[], io: Io): Promise<number> {
  const [command, ...args] = argv
  try {
    if (command === 'run') return await run(args, io)
    if (command === 'diff') return await diff(args, io)
    io.out(USAGE)
    return command === 'help' || command === '--help' ? 0 : 2
  } catch (error) {
    io.err(`flitzer: ${error instanceof Error ? error.message : String(error)}`)
    return 2
  }
}
