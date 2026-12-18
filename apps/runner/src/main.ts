/** The cloud worker. It needs the server's address and the key the server was given. */
import { createLoop, runInThread } from './loop'

const env = process.env
const apiUrl = env.FLITZER_API_URL
const key = env.FLITZER_RUNNER_KEY
if (!apiUrl || !key || key.length < 32) {
  console.error('Set FLITZER_API_URL and FLITZER_RUNNER_KEY (32 characters or more).')
  process.exit(1)
}
const { protocol, hostname } = new URL(apiUrl)
const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
if (protocol !== 'https:' && !local && env.RUNNER_ALLOW_HTTP !== 'true') {
  console.error('FLITZER_API_URL must use https. Set RUNNER_ALLOW_HTTP=true on a private network.')
  process.exit(1)
}

const list = (value: string | undefined) =>
  value
    ?.split(',')
    .map((part) => part.trim())
    .filter(Boolean)

const loop = createLoop({
  apiUrl,
  key,
  concurrency: Number(env.RUNNER_CONCURRENCY) || 4,
  pollMs: Number(env.RUNNER_POLL_MS) || 5_000,
  run: runInThread(new URL('./worker.js', import.meta.url), {
    allowRanges: list(env.RUNNER_ALLOW_RANGES) ?? [],
    blockedPorts: list(env.RUNNER_BLOCKED_PORTS)?.map(Number),
  }),
})
loop.start()
console.log(`Flitzer runner asking ${apiUrl} for work`)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void loop.stop().then(() => process.exit(0)))
}
