// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { APP_ID, appId, registerIdentity } from './identity'

describe('notification identity', () => {
  it('keeps a development run apart from the installed app', () => {
    expect(appId(true)).toBe(APP_ID)
    expect(appId(false)).not.toBe(APP_ID)
  })

  it('gives Windows the name and a readable copy of the icon', async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'flitzer-id-'))
    try {
      const icon = path.join(folder, 'source.png')
      writeFileSync(icon, 'png')
      const run = vi.fn(async () => {})
      await registerIdentity(folder, icon, APP_ID, run)

      const copy = path.join(folder, 'notification-icon.png')
      expect(readFileSync(copy, 'utf8')).toBe('png')
      const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_ID}`
      expect(run.mock.calls).toEqual([
        ['reg.exe', ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', 'Flitzer', '/f']],
        ['reg.exe', ['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', copy, '/f']],
      ])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
