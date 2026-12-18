/**
 * The name and icon Windows shows on notifications. The installer's shortcut provides them for
 * an installed app; a development or unpacked run has none, and would be announced as Electron.
 */
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

export const APP_ID = 'com.flitzer.desktop'

/**
 * A development run has its own id. Electron makes a Start menu shortcut named "Electron" for the
 * id it notifies under, which would otherwise rename the installed app.
 */
export const appId = (packaged: boolean) => (packaged ? APP_ID : `${APP_ID}.dev`)

type Run = (file: string, args: string[]) => Promise<unknown>

export async function registerIdentity(
  folder: string,
  icon: string,
  id: string,
  run: Run = promisify(execFile),
): Promise<void> {
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${id}`
  // Windows cannot read inside the app archive, so the icon is copied out of it.
  const copy = path.join(folder, 'notification-icon.png')
  writeFileSync(copy, readFileSync(icon))
  for (const [name, value] of [
    ['DisplayName', 'Flitzer'],
    ['IconUri', copy],
  ] as const) {
    await run('reg.exe', ['add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'])
  }
}
