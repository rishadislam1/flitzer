/** Asks the server for work, does it, and reports back. The server is never asked to push. */
import os from 'node:os'
import { Worker } from 'node:worker_threads'
import { jobSchema, type Job, type JobResult, type RunnerSettings } from './job'

export interface LoopOptions {
  apiUrl: string
  key: string
  concurrency: number
  pollMs: number
  /** Runs a job; `runInThread` gives each its own thread. */
  run: (job: Job) => Promise<JobResult>
  log?: (message: string) => void
}

const failure = (error: string): JobResult => ({
  outcome: 'error',
  durationMs: 0,
  responseMs: null,
  httpStatus: null,
  total: 0,
  failed: 0,
  error,
  report: { requests: [] },
})

export function runInThread(workerUrl: URL, settings: RunnerSettings) {
  return (job: Job) =>
    new Promise<JobResult>((resolve) => {
      // Nothing from this process's environment, the runner key included, reaches the run:
      // only where temporary files go.
      const temporary = os.tmpdir()
      const worker = new Worker(workerUrl, {
        workerData: { job, settings },
        env: { TMPDIR: temporary, TEMP: temporary, TMP: temporary },
        resourceLimits: { maxOldGenerationSizeMb: 256 },
      })
      let settled = false
      const finish = (result: JobResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        void worker.terminate()
        resolve(result)
      }
      const timer = setTimeout(
        () => finish(failure(`The run took longer than ${job.limits.runTimeoutMs} ms`)),
        job.limits.runTimeoutMs,
      )
      worker.on('message', finish)
      worker.on('error', (error) => finish(failure(`The run failed: ${error.message}`)))
      worker.on('exit', () => finish(failure('The run stopped unexpectedly')))
    })
}

export function createLoop(options: LoopOptions) {
  const log = options.log ?? console.log
  const running = new Set<Promise<void>>()
  let stopped = false
  let timer: NodeJS.Timeout | undefined

  const post = (path: string, body: unknown) =>
    fetch(`${options.apiUrl.replace(/\/$/, '')}/internal/runner/${path}`, {
      method: 'POST',
      headers: { 'x-runner-key': options.key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })

  /** Takes one job if there is one. Resolves to false when the queue is empty. */
  async function claim(): Promise<boolean> {
    const response = await post('claim', {})
    if (response.status === 204) return false
    if (!response.ok) throw new Error(`The server answered ${response.status}`)
    const job = jobSchema.parse(await response.json())
    const task: Promise<void> = (async () => {
      const result = await options.run(job)
      const sent = await post(`runs/${job.runId}/result`, result)
      log(`run ${job.runId}: ${result.outcome}${sent.ok ? '' : ` (not accepted: ${sent.status})`}`)
    })()
      .catch((error: unknown) => log(`run ${job.runId} was not reported: ${String(error)}`))
      .finally(() => running.delete(task))
    running.add(task)
    return true
  }

  async function tick() {
    try {
      while (!stopped && running.size < options.concurrency && (await claim()));
    } catch (error) {
      log(`Could not reach the server: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!stopped) timer = setTimeout(() => void tick(), options.pollMs)
  }

  return {
    claim,
    start: () => void tick(),
    async stop() {
      stopped = true
      clearTimeout(timer)
      await Promise.all(running)
    },
    idle: () => Promise.all(running),
  }
}
