import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import path from 'node:path'

let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  // Runs the production build (`npm run build`) with the development Electron binary.
  app = await _electron.launch({ args: [path.resolve(import.meta.dirname, '..')] })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app?.close()
})

test('opens a window and gets information from the main process over IPC', async () => {
  await expect(page).toHaveTitle('APIForge')
  await expect(page.getByLabel('Application information')).toContainText('0.1.0')
  expect(page.url()).toBe('app://renderer/index.html')
})

test('gives the renderer no Node.js access and only the typed bridge', async () => {
  const exposed = await page.evaluate(() => ({
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
    bridge: Object.keys(window.forge),
    functions: Object.keys(window.forge.app).sort(),
  }))
  expect(exposed).toEqual({
    require: 'undefined',
    process: 'undefined',
    bridge: ['app'],
    functions: ['getInfo', 'reportError'],
  })
})

test('uses the hardened window preferences', async () => {
  const preferences = await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents as unknown as {
      getLastWebPreferences(): Record<string, unknown>
    }
    return contents.getLastWebPreferences()
  })
  expect(preferences).toMatchObject({
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
  })
})

test('enforces the content security policy', async () => {
  const inlineRan = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const script = document.createElement('script')
        script.textContent = 'window.__inline = true'
        document.body.append(script)
        setTimeout(() => resolve('__inline' in window), 100)
      }),
  )
  expect(inlineRan).toBe(false)
})

test('rejects invalid IPC payloads', async () => {
  const result = await page.evaluate(() =>
    window.forge.app.reportError({ message: 42 } as unknown as { message: string }),
  )
  expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } })
})

test('blocks new windows and navigation away from the app', async () => {
  await page.evaluate(() => {
    window.open('file:///C:/Windows/win.ini')
    window.location.href = 'file:///C:/Windows/win.ini'
  })
  await page.waitForTimeout(500)
  expect(app.windows()).toHaveLength(1)
  expect(page.url()).toBe('app://renderer/index.html')
})
