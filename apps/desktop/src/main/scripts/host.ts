/** Starts a worker per script run, and ends it on cancel or when it outstays its limit. */
import type { ScriptResult, ScriptRun } from '@flitzer/contracts'
import type { HttpEngine } from '@flitzer/engine'
import type { SandboxInput } from '@flitzer/sandbox'
import { Worker } from 'node:worker_threads'
import workerPath from './worker?modulePath'

/** The sandbox stops a script itself after 5 s; this is for when it cannot. */
const KILL_AFTER_MS = 12_000
/** How much of a response body a script can read. */
const MAX_SCRIPT_BODY = 5 * 1024 * 1024

const failed = (error: string): ScriptResult => ({
  tests: [],
  logs: [],
  changes: [],
  headers: null,
  error,
})

export function createScriptHost(engine: HttpEngine) {
  const running = new Map<string, () => void>()
  const cancelled = new Set<string>()

  return {
    async run({ executionId, phase, script, context }: ScriptRun): Promise<ScriptResult> {
      cancelled.delete(executionId)
      const { response, ...rest } = context
      let input: SandboxInput = { ...rest, phase, script, response: null }
      let truncated = false
      if (response) {
        const { bodyId, ...summary } = response
        const { data, totalBytes } = await engine.readBody(bodyId, 0, MAX_SCRIPT_BODY)
        truncated = totalBytes > data.length
        input = { ...input, response: { ...summary, body: data.toString('utf8') } }
      }
      if (cancelled.delete(executionId)) return failed('Cancelled')

      return new Promise((resolve) => {
        // Nothing from this process's environment is handed to the thread.
        const worker = new Worker(workerPath, {
          workerData: input,
          env: {},
          resourceLimits: { maxOldGenerationSizeMb: 256 },
        })
        let settled = false
        const finish = (result: ScriptResult) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          running.delete(executionId)
          void worker.terminate()
          if (truncated) {
            result.logs.unshift({
              level: 'warn',
              message: 'Only the first 5 MB of the response body is available to scripts',
            })
          }
          resolve(result)
        }
        const timer = setTimeout(() => finish(failed('The script ran too long')), KILL_AFTER_MS)
        running.set(executionId, () => finish(failed('Cancelled')))
        worker.on('message', finish)
        worker.on('error', (error) => finish(failed(`The script could not run: ${error.message}`)))
        worker.on('exit', () => finish(failed('The script stopped unexpectedly')))
      })
    },
    cancel(executionId: string): void {
      const stop = running.get(executionId)
      if (stop) stop()
      // It may still be reading the response body.
      else cancelled.add(executionId)
    },
  }
}

export type ScriptHost = ReturnType<typeof createScriptHost>
