/** One run, one thread: a run that will not end is stopped with its thread. */
import { parentPort, workerData } from 'node:worker_threads'
import { executeJob, type Job, type RunnerSettings } from './job'

const { job, settings } = workerData as { job: Job; settings: RunnerSettings }

void executeJob(job, settings).then((result) => parentPort!.postMessage(result))
