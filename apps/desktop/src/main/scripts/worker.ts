/** One script, one thread: a script that will not stop is ended with its thread. */
import { runScript, type SandboxInput } from '@flitzer/sandbox'
import { parentPort, workerData } from 'node:worker_threads'

void runScript(workerData as SandboxInput).then((result) => parentPort!.postMessage(result))
