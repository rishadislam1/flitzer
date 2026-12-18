export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface AppConfig {
  environment: 'development' | 'production'
  logLevel: LogLevel
  /** Set only while running under the Vite dev server. */
  devServerUrl?: string
}

const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error']

export function loadConfig(input: {
  isPackaged: boolean
  logLevel?: string
  devServerUrl?: string
}): AppConfig {
  const environment = input.isPackaged ? 'production' : 'development'
  const fallback: LogLevel = input.isPackaged ? 'info' : 'debug'
  return {
    environment,
    logLevel: LOG_LEVELS.find((level) => level === input.logLevel) ?? fallback,
    // A packaged build must never load a remote page, whatever the environment says.
    devServerUrl: input.isPackaged ? undefined : input.devServerUrl || undefined,
  }
}
