/** Building, sending and reading requests through the interface, against a local server. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

let app: ElectronApplication
let page: Page
let profile: string
let server: http.Server
let base: string
const problems: string[] = []

// A 1x1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpVngAAAABJRU5ErkJggg==',
  'base64',
)

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      if (request.url === '/stall') return
      if (request.url === '/image') {
        response.writeHead(200, { 'content-type': 'image/png' })
        return response.end(PNG)
      }
      if (request.url === '/page') {
        response.writeHead(200, { 'content-type': 'text/html' })
        return response.end(
          '<h1 style="color:red">Hello preview</h1><script>document.body.innerHTML="ran"</script>',
        )
      }
      response.writeHead(201, {
        'content-type': 'application/json',
        'set-cookie': 'session=abc; Path=/',
      })
      response.end(
        JSON.stringify({
          method: request.method,
          url: request.url,
          headers: request.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  writeFileSync(path.join(profile, 'upload.txt'), 'from a real file')
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  // Stand in for the person choosing a file: a native dialog cannot be driven.
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    },
    path.join(profile, 'upload.txt'),
  )
  page = await app.firstWindow()
  // Shortcuts work only once the page has mounted, which takes longer on a slow machine.
  await expect(page.getByText('Send your first request')).toBeVisible({ timeout: 20_000 })
  page.on('console', (message) => {
    // The sandboxed preview reports each script it blocks; that is the point of it.
    if (message.type() === 'error' && !message.text().includes('sandboxed')) {
      problems.push(message.text())
    }
  })
  page.on('pageerror', (error) => problems.push(error.message))
  await page.evaluate(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      console.error(`CSP ${event.violatedDirective} ${event.blockedURI}`),
    )
  })
})

test.afterAll(async () => {
  await app?.close()
  server.closeAllConnections()
  server.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const response = () => page.getByRole('region', { name: 'Response' })
const section = (name: RegExp) => page.getByRole('tab', { name }).click()
const bodyType = (name: string) =>
  page.getByRole('radiogroup', { name: 'Body type' }).getByText(name, { exact: true }).click()
const view = (name: string) =>
  response().getByRole('radiogroup', { name: 'Body view' }).getByText(name).click()

async function newRequest(url: string, method = 'GET') {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill(url)
  if (method !== 'GET') {
    await page.getByRole('button', { name: /^Method:/ }).click()
    await page.getByRole('menuitemradio', { name: method, exact: true }).click()
  }
}

async function send() {
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

/** A new response opens in the Pretty view, so the old Raw text going away means it arrived. */
async function sendAgain() {
  await send()
  await expect(response().locator('pre')).toHaveCount(0)
}

/** The echoed request, read from the Raw view. */
async function echoed() {
  await expect(response().getByText('201 Created')).toBeVisible()
  await view('Raw')
  return JSON.parse(await response().locator('pre').innerText())
}

test('sends params, headers, authorization and a JSON body typed in Monaco', async () => {
  await newRequest(`${base}/items`, 'POST')
  await section(/Params/)
  await page.getByRole('button', { name: 'Add parameter' }).click()
  await page.getByLabel('parameter 1 name').fill('q')
  await page.getByLabel('parameter 1 value').fill('a b')
  await section(/Headers/)
  await page.getByRole('button', { name: 'Add header' }).click()
  await page.getByLabel('header 1 name').fill('X-Trace')
  await page.getByLabel('header 1 value').fill('42')
  await section(/Auth/)
  await page.getByText('Bearer token').click()
  await page.getByRole('textbox', { name: 'Token' }).fill('secret')
  await section(/Body/)
  await bodyType('JSON')
  await page.locator('.monaco-editor .view-lines').first().click()
  await page.keyboard.insertText('{"name":"Ada"}')
  await page.getByRole('button', { name: 'Format' }).click()
  await expect(page.locator('.monaco-editor .view-line')).toHaveCount(3)
  // Ctrl+Enter must send even while the editor has focus.
  await page.locator('.monaco-editor .view-lines').first().click()
  await page.keyboard.press('Control+Enter')

  await expect(response().getByText('201 Created')).toBeVisible()
  await expect(response().locator('.monaco-editor')).toContainText('"method": "POST"')
  await view('Tree')
  await expect(response().getByText('"/items?q=a%20b"')).toBeVisible()
  const sent = await echoed()
  expect(sent.headers).toMatchObject({
    'x-trace': '42',
    authorization: 'Bearer secret',
    'content-type': 'application/json',
  })
  expect(JSON.parse(sent.body)).toEqual({ name: 'Ada' })

  await section(/^Headers \(/)
  await expect(response().getByRole('cell', { name: 'set-cookie' })).toBeVisible()
  await section(/^Cookies/)
  await expect(response().getByRole('cell', { name: 'session' }).first()).toBeVisible()
  await response().getByRole('button', { name: 'Clear cookies' }).click()
  await expect(response().getByText('The jar is empty.')).toBeVisible()
})

test('uploads a file as form-data and as a binary body', async () => {
  await newRequest(`${base}/upload`, 'PUT')
  await section(/Body/)
  await bodyType('Form-data')
  await page.getByRole('button', { name: 'Add field' }).click()
  await page.getByLabel('field 1 name').fill('doc')
  await page.getByLabel('field 1 type').selectOption('file')
  await page.getByRole('button', { name: 'Choose file for field 1' }).click()
  await expect(page.getByText(/upload\.txt · 16 B/)).toBeVisible()
  await send()
  const form = await echoed()
  expect(form.headers['content-type']).toContain('multipart/form-data; boundary=')
  expect(form.body).toContain('name="doc"; filename="upload.txt"')
  expect(form.body).toContain('from a real file')

  await bodyType('Binary')
  await page.getByRole('button', { name: 'Choose body file' }).click()
  await sendAgain()
  expect((await echoed()).body).toBe('from a real file')
})

test('sends URL-encoded and XML bodies', async () => {
  await newRequest(`${base}/form`, 'PATCH')
  await section(/Body/)
  await bodyType('URL-encoded')
  await page.getByRole('button', { name: 'Add field' }).click()
  await page.getByLabel('field 1 name').fill('a')
  await page.getByLabel('field 1 value').fill('1&2')
  await send()
  expect((await echoed()).body).toBe('a=1%262')

  await bodyType('XML')
  await page.locator('.monaco-editor .view-lines').first().click()
  await page.keyboard.insertText('<a/>')
  await sendAgain()
  const xml = await echoed()
  expect(xml.headers['content-type']).toBe('application/xml')
  expect(xml.body).toContain('<a')
})

test('cancels a request, and keeps each tab’s response separate', async () => {
  await newRequest(`${base}/stall`)
  await send()
  await expect(response().getByRole('status')).toContainText('Waiting')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(response().getByText('Request cancelled')).toBeVisible()

  await newRequest('')
  await send()
  await expect(response().getByRole('alert')).toContainText('Enter a URL')
  await page.keyboard.press('Control+Shift+Tab')
  await expect(response().getByText('Request cancelled')).toBeVisible()
})

test('previews images and HTML without running their scripts', async () => {
  await newRequest(`${base}/image`)
  await send()
  const image = response().getByRole('img', { name: 'Response' })
  await expect(image).toBeVisible()
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(1)

  await newRequest(`${base}/page`)
  await send()
  await view('Preview')
  const frame = response().frameLocator('iframe')
  await expect(frame.getByRole('heading', { name: 'Hello preview' })).toBeVisible()
  await expect(frame.getByText('ran', { exact: true })).toHaveCount(0)
})

test('ran without console errors or policy violations', () => {
  expect(problems).toEqual([])
})
