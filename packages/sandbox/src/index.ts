/**
 * Runs one user script in QuickJS compiled to WebAssembly. The script gets data and a time,
 * memory and stack limit; it has no file system, network, process or module access, because
 * none of those exist inside the interpreter and the host adds no functions to it.
 */
import { scriptResultSchema, type ScriptPhase, type ScriptResult } from '@flitzer/contracts'
import type { ScriptContext } from '@flitzer/contracts'
import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import {
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
  type QuickJSContext,
  type QuickJSHandle,
} from 'quickjs-emscripten-core'
import prelude from './prelude.js?raw'

export interface SandboxInput extends Omit<ScriptContext, 'response'> {
  phase: ScriptPhase
  script: string
  response: (Omit<NonNullable<ScriptContext['response']>, 'bodyId'> & { body: string }) | null
}

export interface SandboxLimits {
  timeoutMs: number
  memoryBytes: number
  stackBytes: number
}

export const DEFAULT_LIMITS: SandboxLimits = {
  timeoutMs: 5_000,
  memoryBytes: 64 * 1024 * 1024,
  stackBytes: 512 * 1024,
}

let module: ReturnType<typeof newQuickJSWASMModuleFromVariant> | undefined

const failure = (error: string): ScriptResult => ({
  tests: [],
  logs: [],
  changes: [],
  headers: null,
  error: error.slice(0, 2_000),
})

/** The message of whatever a script threw, with its line. */
function describe(vm: QuickJSContext, handle: QuickJSHandle, limits: SandboxLimits): string {
  const thrown = vm.dump(handle) as { name?: string; message?: string; stack?: string } | string
  handle.dispose()
  if (typeof thrown !== 'object' || thrown === null) return String(thrown)
  const { name = 'Error', message = '', stack = '' } = thrown
  if (message === 'interrupted') return `The script ran longer than ${limits.timeoutMs} ms`
  if (message === 'out of memory') return 'The script used too much memory'
  // The wrapper function adds one line above the script.
  const line = /script\.js:(\d+)/.exec(stack)?.[1]
  return `${name}: ${message}${line ? ` (line ${Number(line) - 1})` : ''}`
}

export async function runScript(
  input: SandboxInput,
  limits: SandboxLimits = DEFAULT_LIMITS,
): Promise<ScriptResult> {
  const quickjs = await (module ??= newQuickJSWASMModuleFromVariant(variant))
  const runtime = quickjs.newRuntime()
  runtime.setMemoryLimit(limits.memoryBytes)
  runtime.setMaxStackSize(limits.stackBytes)
  const vm = runtime.newContext()
  const handles: QuickJSHandle[] = []
  const keep = (handle: QuickJSHandle) => (handles.push(handle), handle)

  try {
    const { script, ...data } = input
    const setup = keep(vm.unwrapResult(vm.evalCode(prelude, 'prelude.js')))
    const json = keep(vm.newString(JSON.stringify(data)))
    const parse = keep(vm.unwrapResult(vm.evalCode('JSON.parse')))
    const value = keep(vm.unwrapResult(vm.callFunction(parse, vm.undefined, json)))
    const collect = keep(vm.unwrapResult(vm.callFunction(setup, vm.undefined, value)))

    const deadline = () =>
      runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + limits.timeoutMs))
    deadline()
    let error: string | undefined
    const evaluated = vm.evalCode(`;(function () {\n${script}\n})()`, 'script.js')
    if (evaluated.error) error = describe(vm, evaluated.error, limits)
    else {
      evaluated.value.dispose()
      const jobs = runtime.executePendingJobs()
      if (jobs.error) error = describe(vm, jobs.error, limits)
    }

    // Collecting gets its own time, so what ran before a timeout is still reported.
    deadline()
    const argument = keep(error === undefined ? vm.undefined : vm.newString(error))
    const collected = vm.callFunction(collect, vm.undefined, argument)
    if (collected.error) {
      return failure(error ?? describe(vm, collected.error, limits))
    }
    const output = vm.getString(keep(collected.value))
    const parsed = scriptResultSchema.safeParse(JSON.parse(output))
    return parsed.success ? parsed.data : failure(error ?? 'The script produced invalid results')
  } catch (caught) {
    return failure(caught instanceof Error ? caught.message : String(caught))
  } finally {
    // A runtime that hit a limit may refuse to be freed; the worker is discarded anyway.
    try {
      for (const handle of handles.reverse()) if (handle.alive) handle.dispose()
      vm.dispose()
      runtime.dispose()
    } catch {
      module = undefined
    }
  }
}
