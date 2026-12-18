/** Saving, organizing and restoring data through the interface, across real restarts. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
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
let received: { url: string; headers: http.IncomingHttpHeaders } | undefined

const TOKEN = 'e2e-SECRET-token-value'
const exportFile = () => path.join(profile, 'export.json')

async function launch() {
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, exportFile())
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
}

async function restart() {
  await app.close()
  await launch()
}

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    received = { url: request.url!, headers: request.headers }
    response.end('ok')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  await launch()
})

test.afterAll(async () => {
  await app?.close()
  server.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const sidebar = () => page.getByRole('complementary')
const dialog = (name: string | RegExp) => page.getByRole('dialog', { name })
const showView = (name: string) =>
  page.getByRole('navigation').getByRole('button', { name }).click()

/** `row` is how the tree names the item: requests are prefixed with their method. */
async function menu(row: string, item: string) {
  await sidebar().getByRole('button', { name: row, exact: true }).hover()
  await page
    .getByRole('button', { name: `Actions for ${row.replace(/^GET /, '')}`, exact: true })
    .click()
  await page.getByRole('menuitem', { name: item }).click()
}

async function fillVariable(name: string, value: string, secret = false) {
  const form = dialog(/Environment|Variables|variables/)
  await form.getByRole('button', { name: 'Add variable' }).click()
  const index = await form.getByLabel(/^variable \d+ name$/).count()
  await form.getByLabel(`variable ${index} name`).fill(name)
  await form.getByLabel(`variable ${index} value`).fill(value)
  if (secret) await form.getByLabel(`variable ${index} is secret`).check()
}

test('names an undefined variable instead of sending', async () => {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill('{{base}}/users')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Response' }).getByRole('alert')).toContainText(
    'Undefined variable: {{base}}',
  )
  expect(received).toBeUndefined()
})

test('resolves variables from an environment and saves the request', async () => {
  await showView('Environments')
  await sidebar().getByRole('button', { name: 'New environment' }).click()
  await dialog('New environment').getByLabel('Name').fill('Local')
  await dialog('New environment').getByRole('button', { name: 'Create' }).click()
  await fillVariable('base', base)
  await fillVariable('token', TOKEN, true)
  await dialog('Environment').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Environment: Local' })).toBeVisible()

  await page.getByRole('tab', { name: /^Auth/ }).click()
  await page.getByText('Bearer token').click()
  await page.getByRole('textbox', { name: 'Token' }).fill('{{token}}')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => received?.headers.authorization).toBe(`Bearer ${TOKEN}`)
  expect(received!.url).toBe('/users')

  await page.keyboard.press('Control+s')
  const save = dialog('Save request')
  await save.getByLabel('Request name').fill('List users')
  await save.getByLabel('Collection name').fill('Shop')
  await save.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('tab', { name: /List users/ })).not.toContainText('unsaved')
})

test('organizes folders, duplicates, moves and reorders', async () => {
  await showView('Collections')
  await sidebar().getByRole('button', { name: 'Shop', exact: true }).click()
  await menu('Shop', 'New folder')
  await dialog('New folder').getByLabel('Name').fill('Admin')
  await dialog('New folder').getByRole('button', { name: 'Create' }).click()
  await menu('GET List users', 'Duplicate')
  await menu('GET List users copy', 'Move to…')
  await dialog(/^Move/).getByLabel('Destination').selectOption({ label: 'Shop / Admin' })
  await dialog(/^Move/).getByRole('button', { name: 'Move' }).click()
  await menu('Admin', 'Move up')
  await sidebar().getByRole('button', { name: 'Admin', exact: true }).click()
  await expect(sidebar().getByRole('button', { name: 'GET List users copy' })).toBeVisible()
  const rows = sidebar()
    .getByRole('list', { name: 'Collections' })
    .getByRole('button', {
      name: /^(Admin|GET List users)$/,
    })
  await expect(rows.first()).toHaveText('Admin')
})

test('keeps everything, including unsaved edits, across a restart', async () => {
  await page.getByRole('tab', { name: /^Params/ }).click()
  await page.getByLabel('Request URL').fill('{{base}}/users?draft=1')
  await restart()

  await expect(page.getByLabel('Request URL')).toHaveValue('{{base}}/users?draft=1')
  await expect(page.getByRole('tab', { name: /List users.*unsaved/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Environment: Local' })).toBeVisible()
  await expect(sidebar().getByRole('button', { name: 'GET List users copy' })).toBeVisible()

  received = undefined
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => received?.headers.authorization).toBe(`Bearer ${TOKEN}`)
})

test('asks before discarding unsaved changes', async () => {
  await page.keyboard.press('Control+w')
  await dialog('Discard unsaved changes?').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('tab', { name: /List users/ })).toBeVisible()
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('tab', { name: /List users/ })).not.toContainText('unsaved')
  await page.keyboard.press('Control+w')
  await expect(page.getByRole('tab', { name: /List users/ })).toHaveCount(0)
})

test('lists, searches, filters and reopens history', async () => {
  await showView('History')
  const entries = sidebar().getByRole('list', { name: 'History' }).getByRole('listitem')
  await expect(entries).toHaveCount(2)
  await sidebar().getByLabel('Search history').fill('draft=1')
  await expect(entries).toHaveCount(1)
  await sidebar().getByLabel('Method filter').selectOption('POST')
  await expect(sidebar().getByText('Nothing matches.')).toBeVisible()
  await sidebar().getByLabel('Method filter').selectOption('')
  await entries.getByRole('button', { name: /^GET .*draft=1/ }).click()
  await expect(page.getByLabel('Request URL')).toHaveValue('{{base}}/users?draft=1')
})

test('exports without credentials and imports as a new collection', async () => {
  await showView('Collections')
  await menu('Shop', 'Export')
  await dialog('Export “Shop”').getByRole('button', { name: 'Export' }).click()
  await expect
    .poll(() => statSync(exportFile(), { throwIfNoEntry: false })?.size)
    .toBeGreaterThan(0)
  const text = readFileSync(exportFile(), 'utf8')
  expect(text).not.toContain(TOKEN)
  expect(text).toContain('{{token}}')
  await sidebar().getByRole('button', { name: 'Import' }).click()
  await expect(sidebar().getByRole('button', { name: 'Shop', exact: true })).toHaveCount(2)
})

test('confirms a delete', async () => {
  const shops = sidebar().getByRole('button', { name: 'Shop', exact: true })
  await shops.last().hover()
  await page.getByRole('button', { name: 'Actions for Shop' }).last().click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await dialog('Delete collection?').getByRole('button', { name: 'Delete' }).click()
  await expect(shops).toHaveCount(1)
})

test('leaves no secret or typed address readable on disk', async () => {
  await app.close()
  const files = readdirSync(profile).filter((name) => name.startsWith('flitzer.db'))
  expect(files).toContain('flitzer.db')
  const stored = files.map((name) => readFileSync(path.join(profile, name), 'latin1')).join('')
  expect(stored).not.toContain(TOKEN)
  expect(stored).not.toContain('/users?draft=1')
  expect(stored).toContain('List users')
  await launch()
  await expect(page.getByRole('button', { name: 'Environment: Local' })).toBeVisible()
})
