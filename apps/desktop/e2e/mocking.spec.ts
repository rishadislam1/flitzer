/** Specifications, documentation and the mock server in the real app. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test.describe.configure({ mode: 'serial' })

const SPEC = `
openapi: 3.0.3
info: { title: Shop API, version: '1.0', description: Sells things. }
servers: [{ url: 'https://api.shop.test' }]
paths:
  /orders/{orderId}:
    get:
      summary: Read an order
      description: One order by its number.
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
        - { name: c, in: cookie, schema: { type: string } }
      responses:
        '200':
          description: Found
          content:
            application/json: { example: { id: 7, item: lamp } }
`

let app: ElectronApplication
let page: Page
let profile: string
let mockUrl = ''
/** The one file every stubbed dialog picks. */
const chosen = () => path.join(profile, 'chosen.txt')

test.beforeAll(async () => {
  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, chosen())
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
})

test.afterAll(async () => {
  await app?.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const sidebar = () => page.getByRole('complementary')

async function menu(item: string) {
  await sidebar().getByRole('button', { name: 'Actions for Shop API' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('imports an OpenAPI file and reports what it could not use', async () => {
  writeFileSync(chosen(), SPEC)
  await sidebar().getByRole('button', { name: 'Import' }).click()
  const report = page.getByRole('dialog', { name: 'Imported from OpenAPI 3' })
  await expect(report.getByRole('list', { name: 'Import warnings' })).toContainText(
    'Cookie parameters are not supported',
  )
  await report.getByRole('button', { name: 'OK' }).click()
  await expect(sidebar().getByRole('button', { name: 'Shop API', exact: true })).toBeVisible()
})

test('serves the examples from a mock server on this computer', async () => {
  await menu('Mock server')
  const panel = page.getByRole('region', { name: 'Mock server' })
  await panel.getByRole('button', { name: 'Start server' }).click()
  const address = panel.locator('code')
  await expect(address).toHaveText(/^http:\/\/127\.0\.0\.1:\d+$/)
  mockUrl = await address.innerText()
  await expect(panel.getByRole('list', { name: 'Mock routes' })).toContainText('/orders/{orderId}')
  await expect(sidebar().getByText('MOCK')).toBeVisible()

  const answer = await fetch(`${mockUrl}/orders/7`)
  expect(await answer.json()).toEqual({ id: 7, item: 'lamp' })
  await expect(panel.getByRole('list', { name: 'Mock log' })).toContainText('/orders/7')
})

test('saves a response from the mock as an example', async () => {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill(`${mockUrl}/orders/9`)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const response = page.getByRole('region', { name: 'Response' })
  await response.getByRole('button', { name: 'Save as example' }).click()
  await expect(page.getByRole('tab', { name: 'Docs 1' })).toHaveAttribute('aria-selected', 'true')
  await page.getByText('200 200 OK').click()
  await expect(page.getByLabel('Example 1 body')).toHaveValue(/lamp/)
})

test('shows documentation and writes it to a file', async () => {
  await menu('Documentation')
  const docs = page.getByRole('region', { name: 'Documentation' })
  await expect(docs.getByRole('article')).toContainText('One order by its number.')
  await docs.getByRole('button', { name: 'Edit description' }).click()
  await docs.getByLabel('Description').fill('Orders and more.')
  await docs.getByRole('button', { name: 'Save description' }).click()
  await expect(docs.getByRole('article')).toContainText('Orders and more.')

  await docs.getByRole('button', { name: 'HTML' }).click()
  await expect.poll(() => readFileSync(chosen(), 'utf8')).toContain('<h1>Shop API</h1>')
  expect(readFileSync(chosen(), 'utf8')).toContain('Orders and more.')
  await docs.getByRole('button', { name: 'Close documentation' }).click()
})

test('exports to Postman, and the file imports again', async () => {
  await menu('Export')
  const dialog = page.getByRole('dialog', { name: 'Export “Shop API”' })
  await dialog.getByText('Postman v2.1').click()
  await dialog.getByRole('button', { name: 'Export' }).click()
  await expect.poll(() => readFileSync(chosen(), 'utf8')).toContain('getpostman.com')
  const written = JSON.parse(readFileSync(chosen(), 'utf8'))
  expect(written.item[0].response[0].code).toBe(200)

  await sidebar().getByRole('button', { name: 'Import' }).click()
  const report = page.getByRole('dialog', { name: 'Imported from Postman' })
  await report.getByRole('button', { name: 'OK' }).click()
  // The one being served carries a MOCK badge in its name.
  await expect(sidebar().getByRole('button', { name: /^Shop API/ })).toHaveCount(2)
})

test('stops the server', async () => {
  await sidebar().getByRole('button', { name: 'Actions for Shop API' }).first().click()
  await page.getByRole('menuitem', { name: 'Mock server' }).click()
  await page.getByRole('button', { name: 'Stop server' }).click()
  await expect(page.getByRole('button', { name: 'Start server' })).toBeVisible()
  await expect(fetch(`${mockUrl}/orders/7`)).rejects.toThrow()
})
