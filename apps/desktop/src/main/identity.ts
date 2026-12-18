/**
 * The name and icon Windows shows on notifications. The installer's shortcut provides them for
 * an installed app; a development or unpacked run has none, and would be announced as Electron.
 */
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

export const APP_ID = 'com.flitzer.desktop'
const KEY = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_ID}`

type Run = (file: string, args: string[]) => Promise<unknown>

export async function registerIdentity(
  folder: string,
  icon: string,
  run: Run = promisify(execFile),
): Promise<void> {
  // Windows cannot read inside the app archive, so the icon is copied out of it.
  const copy = path.join(folder, 'notification-icon.png')
  writeFileSync(copy, readFileSync(icon))
  for (const [name, value] of [
    ['DisplayName', 'Flitzer'],
    ['IconUri', copy],
  ] as const) {
    await run('reg.exe', ['add', KEY, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'])
  }
}
