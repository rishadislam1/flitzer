import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import path from 'node:path'
import type { LogLevel } from './config'

export type Logger = Record<LogLevel, (message: string, detail?: unknown) => void>

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const MAX_BYTES = 5 * 1024 * 1024

function describe(detail: unknown): string {
  if (detail === undefined) return ''
  if (detail instanceof Error) return ` ${detail.stack ?? detail.message}`
  return ` ${JSON.stringify(detail)}`
}

/** Writes to the console and to `<directory>/main.log`, keeping one rotated copy. */
export function createLogger(directory: string, minimum: LogLevel): Logger {
  const file = path.join(directory, 'main.log')

  const write = (level: LogLevel, message: string, detail?: unknown) => {
    if (RANK[level] < RANK[minimum]) return
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message}${describe(detail)}`
    console[level](line)
    try {
      mkdirSync(directory, { recursive: true })
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0
      if (size > MAX_BYTES) renameSync(file, `${file}.1`)
      appendFileSync(file, `${line}\n`)
    } catch {
      // Logging must never crash the application.
    }
  }

  return {
    debug: (message, detail) => write('debug', message, detail),
    info: (message, detail) => write('info', message, detail),
    warn: (message, detail) => write('warn', message, detail),
    error: (message, detail) => write('error', message, detail),
  }
}
