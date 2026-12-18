/** Settings, proxy, team entry points, network failures and large responses, in the running app. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

test.describe.configure({ mode: 'serial' })

const shots = path.resolve(import.meta.dirname, '../../../screenshot/phase-13-release')
const BIG = Buffer.from(JSON.stringify({ items: Array(200_000).fill('x'.repeat(100)) }))

let app: ElectronApplication
let page: Page
let profile: string
let api: http.Server
let proxy: http.Server
let base = ''
let proxyAddress = ''
/** What went through the proxy. */
const proxied: string[] = []

const listen = async (server: http.Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

test.beforeAll(async () => {
  api = http.createServer((request, response) => {
    if (request.url === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      return response.write('data: through the proxy\n\n')
    }
    if (request.url === '/reset') return request.socket.destroy()
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(request.url === '/big' ? BIG : '{"ok":true}')
  })
  const port = await listen(api)
  base = `http://127.0.0.1:${port}`

  // Answers every host with the local server: a name that resolves nowhere proves the route.
  proxy = http.createServer((request, response) => {
    const url = new URL(request.url!)
    proxied.push(url.host)
    http.get(`${base}${url.pathname}`, (answer) => {
      response.writeHead(answer.statusCode!, answer.headers)
      answer.pipe(response)
    })
  })
  proxy.on('connect', (request, client, head) => {
    proxied.push(`CONNECT ${request.url}`)
    const upstream = net.connect(port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      upstream.write(head)
      upstream.pipe(client).pipe(upstream)
    })
    upstream.on('error', () => client.destroy())
    client.on('error', () => upstream.destroy())
  })
  proxyAddress = `127.0.0.1:${await listen(proxy)}`

  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  page = await app.firstWindow()
  await expect(page.getByText('Send your first request')).toBeVisible({ timeout: 20_000 })
})

test.afterAll(async () => {
  await app?.close()
  for (const server of [api, proxy]) {
    server?.closeAllConnections()
    server?.close()
  }
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const response = () => page.getByRole('region', { name: 'Response' })
const settings = () => page.getByRole('dialog', { name: 'Settings' })
const openSettings = async (tab: string) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await settings().getByRole('tab', { name: tab }).click()
}
const close = () => page.keyboard.press('Escape')
async function sendTo(url: string) {
  await page.keyboard.press('Control+t')
  await page.getByLabel('Request URL').fill(url)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

test('settings apply to new requests and list every area', async () => {
  await openSettings('General')
  await settings()
    .getByLabel(/Timeout/)
    .fill('1500')
  await page.screenshot({ path: path.join(shots, '1-settings-general.png') })
  for (const tab of ['Notifications', 'AI', 'Shortcuts', 'About']) {
    await settings().getByRole('tab', { name: tab }).click()
  }
  await expect(settings()).toContainText('Electron')
  await settings().getByRole('tab', { name: 'Account' }).click()
  await expect(settings().getByRole('button', { name: 'Sign in with Google' })).toBeVisible()
  await page.screenshot({ path: path.join(shots, '2-settings-account.png') })
  await close()

  await page.keyboard.press('Control+t')
  await page.getByRole('tab', { name: /Settings/ }).click()
  await expect(page.getByLabel(/Timeout/)).toHaveValue('1500')
})

test('requests and live connections go through the chosen proxy', async () => {
  await openSettings('Proxy')
  await settings().getByRole('combobox', { name: 'Proxy' }).selectOption('manual')
  await settings().getByLabel('Proxy address').fill(proxyAddress)
  await settings().getByRole('button', { name: 'Save proxy' }).click()
  await expect(settings().getByRole('status')).toHaveText('Saved.')
  await settings().getByRole('button', { name: 'Check route' }).click()
  await expect(settings().getByRole('status')).toHaveText(`Through the proxy ${proxyAddress}`)
  await page.screenshot({ path: path.join(shots, '3-settings-proxy.png') })
  await close()

  await sendTo('http://api.flitzer.test/items')
  await expect(response().getByText('200 OK')).toBeVisible()
  expect(proxied).toContain('api.flitzer.test')

  await page.getByRole('button', { name: 'New connection' }).click()
  await page.getByRole('menuitem', { name: 'Server-Sent Events' }).click()
  await page.getByLabel('Connection URL').fill('http://live.flitzer.test/events')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('main')).toContainText('through the proxy')
  expect(proxied).toContain('CONNECT live.flitzer.test:80')
  await page.getByRole('button', { name: 'Disconnect' }).click()

  await openSettings('Proxy')
  await settings().getByRole('combobox', { name: 'Proxy' }).selectOption('system')
  await settings().getByRole('button', { name: 'Save proxy' }).click()
  await expect(settings().getByRole('status')).toHaveText('Saved.')
  await close()
})

test('invite and notifications are in the header', async () => {
  await page.getByRole('button', { name: 'Invite to team' }).click()
  await expect(page.getByRole('dialog', { name: 'Sign in first' })).toBeVisible()
  await close()
  await page.getByRole('button', { name: 'Notifications' }).click()
  await expect(page.getByText('Nothing from your team yet.')).toBeVisible()
  await page.screenshot({ path: path.join(shots, '4-header-notifications.png') })
  await close()
})

test('works offline and explains network failures', async () => {
  // Signing in is what needs a network; it says so and the client carries on.
  const form = page.getByRole('complementary')
  await form.getByLabel(/Server/).fill('http://localhost:1')
  await form.getByRole('button', { name: 'Sign in with Google' }).click()
  await expect(form.getByRole('status')).toContainText(/reach|connect/i)

  const failures = [
    [`http://127.0.0.1:1/`, /refused/i],
    ['http://no-such-host.invalid/', /resolve|not found|host/i],
    [`${base}/reset`, /closed|reset|hang up/i],
  ] as const
  for (const [url, message] of failures) {
    await sendTo(url)
    await expect(response().getByRole('alert')).toContainText(message)
  }
  await page.screenshot({ path: path.join(shots, '5-network-failure.png') })
  await sendTo(`${base}/ok`)
  await expect(response().getByText('200 OK')).toBeVisible()
})

test('a 20 MB response stays responsive', async () => {
  const started = Date.now()
  await sendTo(`${base}/big`)
  await expect(response().getByText('200 OK')).toBeVisible({ timeout: 30_000 })
  console.log(`20 MB response shown in ${Date.now() - started} ms`)
  await page.screenshot({ path: path.join(shots, '6-large-response.png') })
  const reply = Date.now()
  await openSettings('About')
  await close()
  expect(Date.now() - reply).toBeLessThan(3_000)
})
