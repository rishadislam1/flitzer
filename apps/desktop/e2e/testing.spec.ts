/** Scripts and the collection runner in the real app: worker, sandbox, files and dialogs. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let page: Page
let profile: string
let server: http.Server
let base: string
let requests: string[] = []
const saved = () => path.join(profile, 'saved.txt')

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    requests.push(request.url!)
    if (request.url!.startsWith('/slow')) return
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ token: 'abc123', path: request.url }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, saved())
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
})

test.afterAll(async () => {
  await app?.close()
  server.closeAllConnections()
  server.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const response = () => page.getByRole('region', { name: 'Response' })
const sidebar = () => page.getByRole('complementary')
const runner = () => page.getByRole('region', { name: 'Collection runner' })
const send = () => page.getByRole('button', { name: 'Send', exact: true }).click()

async function writeScript(which: 'Pre-request' | 'Post-response', code: string) {
  await page.getByRole('tab', { name: /^Scripts/ }).click()
  await page.getByRole('radiogroup', { name: 'Script' }).getByText(which).click()
  const editor = page.locator('.monaco-editor').first()
  await editor.locator('.view-lines').click()
  await page.keyboard.press('Control+a')
  // Inserted as one piece, so the editor does not add its own closing brackets.
  await page.keyboard.insertText(code)
}

async function newRequest(url: string, name: string) {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill(url)
  await page.keyboard.press('Control+s')
  const dialog = page.getByRole('dialog', { name: 'Save request' })
  await dialog.getByLabel('Request name').fill(name)
  const collection = dialog.getByLabel('Collection name')
  if (await collection.isVisible()) await collection.fill('Suite')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
}

test('runs both scripts around a request and shows the tests', async () => {
  await newRequest(`${base}/{{where}}`, 'Login')
  await writeScript('Pre-request', `pm.globals.set('where', 'login')`)
  await writeScript(
    'Post-response',
    `pm.test('status is 200', () => pm.response.to.have.status(200))
pm.test('wrong on purpose', () => pm.expect(pm.response.json().token).to.equal('nope'))
pm.globals.set('token', pm.response.json().token)
console.log('token saved')`,
  )
  await send()
  await response()
    .getByRole('tab', { name: /^Tests \(1\/2\)/ })
    .click()
  await expect(response().getByRole('list', { name: 'Test results' })).toContainText(
    `expected "abc123" to equal "nope"`,
  )
  await expect(response().getByRole('list', { name: 'Script log' })).toContainText('token saved')
  expect(requests).toEqual(['/login'])
  await page.keyboard.press('Control+s')
})

test('cancels a script that never ends, and the app stays responsive', async () => {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill(`${base}/never`)
  await writeScript('Pre-request', 'for (;;) {}')
  await send()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(response().getByText('Request cancelled')).toBeVisible({ timeout: 4_000 })
  expect(requests).not.toContain('/never')
})

test('runs a collection with a data file and saves a report', async () => {
  await newRequest(`${base}/users/{{id}}?t={{token}}`, 'User')
  await writeScript(
    'Post-response',
    // One line: the editor closes brackets itself when a block is typed over several.
    `pm.test('echo ' + pm.iterationData.get('id'), () => pm.expect(pm.response.json().path).to.include(pm.iterationData.get('id')))`,
  )
  await page.keyboard.press('Control+s')
  await sidebar().getByRole('button', { name: 'Suite', exact: true }).hover()
  await page.getByRole('button', { name: 'Actions for Suite' }).click()
  await page.getByRole('menuitem', { name: 'Run' }).click()
  await runner()
    .locator('input[type=file]')
    .setInputFiles({ name: 'ids.csv', mimeType: 'text/csv', buffer: Buffer.from('id\n7\n8\n') })
  await expect(runner().getByLabel('Iterations')).toHaveValue('2')
  requests = []
  await runner().getByRole('button', { name: 'Run', exact: true }).click()
  await expect(runner().getByLabel('Run summary')).toHaveText(
    'Finished: 4 requests, 2 failed · 4 of 6 tests passed',
  )
  expect(requests).toEqual(['/login', '/users/7?t=abc123', '/login', '/users/8?t=abc123'])

  await runner().getByRole('button', { name: 'JUnit XML' }).click()
  await expect.poll(() => statSync(saved(), { throwIfNoEntry: false })?.size).toBeGreaterThan(0)
  expect(readFileSync(saved(), 'utf8')).toContain('<testsuites name="Suite"')
})

test('stops a run, and cancels one that is waiting', async () => {
  await runner().getByLabel('Iterations').fill('50')
  await runner().getByLabel('Delay between requests (ms)').fill('60000')
  await runner().getByRole('button', { name: 'Run', exact: true }).click()
  await runner().getByRole('button', { name: 'Stop' }).click()
  await expect(runner().getByLabel('Run summary')).toContainText('Stopped: 1 requests')
  await runner().getByRole('button', { name: 'Run', exact: true }).click()
  await runner().getByRole('button', { name: 'Cancel' }).click()
  await expect(runner().getByRole('button', { name: 'Run', exact: true })).toBeVisible()
  await runner().getByRole('button', { name: 'Close runner' }).click()
})

test('asks before running scripts from an imported file', async () => {
  writeFileSync(
    saved(),
    JSON.stringify({
      format: 'flitzer.collection',
      version: 1,
      collection: {
        kind: 'collection',
        name: 'Stranger',
        children: [
          {
            kind: 'request',
            name: 'Unknown',
            definition: {
              method: 'GET',
              url: `${base}/imported`,
              params: [],
              headers: [],
              auth: {
                type: 'none',
                token: '',
                username: '',
                password: '',
                keyName: '',
                keyValue: '',
                keyIn: 'header',
              },
              body: { type: 'none', text: '', fields: [], parts: [] },
              scripts: { preRequest: `console.log('imported ran')`, postResponse: '' },
              settings: { timeoutMs: 5000, followRedirects: true, verifyTls: true },
            },
          },
        ],
      },
    }),
  )
  await sidebar().getByRole('button', { name: 'Import' }).click()
  await sidebar().getByRole('button', { name: 'Stranger', exact: true }).click()
  await sidebar().getByRole('button', { name: 'GET Unknown' }).click()
  const consent = page.getByRole('dialog', { name: 'Run scripts from an imported collection?' })
  await send()
  await consent.getByRole('button', { name: 'Cancel' }).click()
  await response()
    .getByRole('tab', { name: /^Tests/ })
    .click()
  await expect(response()).toContainText('scripts are not trusted')

  await send()
  await consent.getByRole('button', { name: 'Trust and run' }).click()
  await response()
    .getByRole('tab', { name: /^Tests/ })
    .click()
  await expect(response().getByRole('list', { name: 'Script log' })).toContainText('imported ran')
})
