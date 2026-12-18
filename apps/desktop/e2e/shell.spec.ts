import {
  CLOUD_OPERATIONS,
  DEVELOPER_OPERATIONS,
  DATA_OPERATIONS,
} from '../../../packages/contracts/src/channels'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let app: ElectronApplication
let page: Page
let profile: string

test.beforeAll(async () => {
  // Runs the production build (`npm run build`) with the development Electron binary.
  // A throwaway profile: saved preferences must not leak between runs or touch the real one.
  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app?.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

test('opens a window and gets information from the main process over IPC', async () => {
  await expect(page).toHaveTitle('Flitzer')
  await expect(page.getByLabel('Application information')).toContainText('0.1.0')
  expect(page.url()).toBe('app://renderer/index.html')
})

test('gives the renderer no Node.js access and only the typed bridge', async () => {
  const exposed = await page.evaluate(
    (dataOperations) => ({
      require: typeof (window as unknown as { require?: unknown }).require,
      process: typeof (window as unknown as { process?: unknown }).process,
      bridge: Object.keys(window.flitzer),
      functions: Object.entries(window.flitzer)
        .filter(([group]) => group !== 'cloud' && group !== 'developer')
        .flatMap(([, group]) => Object.keys(group))
        // Storage has one function per operation, compared separately.
        .filter((name) => !dataOperations.includes(name))
        .sort(),
      data: Object.keys(window.flitzer.data),
      cloud: Object.keys(window.flitzer.cloud),
      developer: Object.keys(window.flitzer.developer),
    }),
    [...DATA_OPERATIONS] as string[],
  )
  expect(exposed).toEqual({
    require: 'undefined',
    process: 'undefined',
    bridge: [
      'app',
      'http',
      'files',
      'scripts',
      'reports',
      'mocks',
      'connections',
      'data',
      'cloud',
      'developer',
      'cookies',
    ],
    functions: [
      'cancel',
      'cancel',
      'clear',
      'close',
      'describeGrpc',
      'end',
      'execute',
      'getInfo',
      'list',
      'list',
      'onEvents',
      'onProgress',
      'open',
      'pick',
      'readBody',
      'reportError',
      'run',
      'save',
      'send',
      'start',
      'stop',
    ],
    data: [...DATA_OPERATIONS],
    cloud: [...CLOUD_OPERATIONS, 'onState'],
    developer: [...DEVELOPER_OPERATIONS],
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
    window.flitzer.app.reportError({ message: 42 } as unknown as { message: string }),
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

test('builds a request with the keyboard and sends it', async () => {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill('https://example.test/users')
  await page.getByRole('button', { name: 'Method: GET' }).click()
  await page.getByRole('menuitemradio', { name: 'POST' }).click()
  await expect(page.getByRole('tab', { name: /POST.*example/ })).toBeVisible()
  await page.keyboard.press('Control+Enter')
  // .test never resolves, so this needs no network.
  await expect(page.getByRole('alert')).toContainText('Could not find the server')
})

test('resizes panels, switches theme and uses the palette without CSP violations', async () => {
  await page.evaluate(() => {
    const store = window as unknown as { violations: string[] }
    store.violations = []
    document.addEventListener('securitypolicyviolation', (event) =>
      store.violations.push(`${event.violatedDirective} ${event.sample}`),
    )
  })

  const sidebar = page.getByRole('complementary')
  const before = (await sidebar.boundingBox())!.width
  const handle = (await page.getByRole('separator', { name: 'Resize sidebar' }).boundingBox())!
  await page.mouse.move(handle.x, handle.y + 200)
  await page.mouse.down()
  await page.mouse.move(handle.x + 120, handle.y + 200, { steps: 5 })
  await page.mouse.up()
  expect((await sidebar.boundingBox())!.width).toBeGreaterThan(before + 60)

  await page.getByRole('button', { name: /^Theme:/ }).click()
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.getByRole('button', { name: /^Environment:/ }).click()
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Type a command…').fill('toggle response')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Response beside')).toBeVisible()

  await page.keyboard.press('Control+w')
  // The tab has a typed URL, so closing it asks first.
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByText('Send your first request')).toBeVisible()
  expect(app.windows()).toHaveLength(1)

  const violations = await page.evaluate(
    () => (window as unknown as { violations: string[] }).violations,
  )
  expect(violations).toEqual([])
})
