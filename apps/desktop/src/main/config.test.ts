import { describe, expect, it } from 'vitest'
import { loadConfig } from './config'

describe('loadConfig', () => {
  it('ignores a dev server URL in a packaged build', () => {
    const config = loadConfig({ isPackaged: true, devServerUrl: 'http://evil.test' })
    expect(config).toEqual({ environment: 'production', logLevel: 'info', devServerUrl: undefined })
  })

  it('uses a valid log level and falls back on an unknown one', () => {
    expect(loadConfig({ isPackaged: false, logLevel: 'warn' }).logLevel).toBe('warn')
    expect(loadConfig({ isPackaged: false, logLevel: 'loud' }).logLevel).toBe('debug')
  })
})
