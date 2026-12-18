/**
 * The app, the server and a real worker. Needs a running Flitzer server with a runner key and a
 * secret key: set FLITZER_CLOUD_URL and FLITZER_RUNNER_KEY, and build the worker first.
 */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

const server = process.env.FLITZER_CLOUD_URL
const key = process.env.FLITZER_RUNNER_KEY
test.skip(!server || !key, 'FLITZER_CLOUD_URL and FLITZER_RUNNER_KEY are not set')
test.describe.configure({ mode: 'serial', timeout: 90_000 })

const root = path.resolve(import.meta.dirname, '../../..')
const shots = path.join(root, 'screenshot/phase-11-monitoring')

let app: ElectronApplication
let page: Page
let profile: string
let api: http.Server
let worker: ChildProcess
let target = ''
let healthy = true

test.beforeAll(async () => {
  api = http.createServer((request, response) => {
    const known = request.headers.authorization === 'Bearer sesame-open'
    response.writeHead(healthy ? (known ? 200 : 401) : 503)
    response.end('{}')
  })
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  target = `http://127.0.0.1:${(api.address() as AddressInfo).port}/health`

  // The address being watched is on this computer, which the operator has to open on purpose.
  worker = spawn(process.execPath, [path.join(root, 'apps/runner/dist/main.js')], {
    env: {
      FLITZER_API_URL: server,
      FLITZER_RUNNER_KEY: key,
      RUNNER_ALLOW_RANGES: '127.0.0.0/8',
      RUNNER_POLL_MS: '500',
    },
    stdio: 'inherit',
  })

  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  app = await _electron.launch({
    args: [path.join(root, 'apps/desktop'), `--user-data-dir=${profile}`],
  })
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
})

test.afterAll(async () => {
  worker?.kill()
  await app?.close()
  api?.closeAllConnections()
  api?.close()
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
})

const dialog = () => page.getByRole('dialog', { name: 'Monitors of Operations' })
const card = () => dialog().getByRole('listitem', { name: 'Health check' })
const report = () => dialog().getByRole('group', { name: 'Report' })

/** Runs the monitor and opens the report of that run. */
async function runAndOpen(outcome: 'passed' | 'failed', count: number) {
  await dialog().getByRole('button', { name: 'Run Health check now' }).click()
  const runs = dialog().getByRole('list', { name: 'Runs' }).getByRole('listitem')
  await expect(runs).toHaveCount(count, { timeout: 15_000 })
  await expect(runs.first()).toContainText(outcome, { timeout: 30_000 })
  await runs.first().getByRole('button').click()
  await expect(report()).toContainText(outcome)
}

test('a monitor is made, run by the worker and reported', async () => {
  await page.getByRole('navigation').getByRole('button', { name: 'Team' }).click()
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Server address').fill(server!)
  await page.getByLabel('Your name').fill('Ada')
  await page.getByLabel('Email').fill(`ops-${Date.now()}@example.test`)
  await page.getByLabel('Password').fill('a long test passphrase')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page.getByRole('button', { name: 'New workspace' }).click()
  const named = page.getByRole('dialog', { name: 'New workspace' })
  await named.getByLabel('Name').fill('Operations')
  await named.getByRole('button', { name: 'Create' }).click()

  await page.getByRole('button', { name: 'Monitors of Operations' }).click()
  await dialog().getByRole('button', { name: 'New monitor' }).click()
  await dialog().getByLabel('Name', { exact: true }).fill('Health check')
  await dialog().getByLabel('Address').fill(target)
  await dialog()
    .getByLabel(/^Headers/)
    .fill('Authorization: Bearer {{token}}')
  await dialog().getByLabel('Down after (failures)').fill('1')
  await dialog().getByLabel('Ada').check()
  await dialog()
    .getByLabel(/^Secrets/)
    .fill('token=sesame-open')
  await dialog().getByLabel('Allowed hosts').fill('127.0.0.1')
  await page.screenshot({ path: path.join(shots, '1-new-monitor.png') })
  await dialog().getByRole('button', { name: 'Save monitor' }).click()
  await expect(card()).toBeVisible()

  await card()
    .getByRole('button', { name: /^Health check/ })
    .click()
  // The schedule runs a new monitor at once; wait for that one, then ask for another.
  const runs = dialog().getByRole('list', { name: 'Runs' }).getByRole('listitem')
  await expect(runs.first()).toContainText('passed', { timeout: 30_000 })
  await runAndOpen('passed', 2)
  await expect(card()).toContainText('Up')
  await page.screenshot({ path: path.join(shots, '2-passed.png') })
})

test('a failure is detected, recorded and alerted', async () => {
  healthy = false
  await runAndOpen('failed', 3)
  await expect(report()).toContainText('Status 503')
  await expect(card()).toContainText('Down')
  await expect(dialog()).toContainText('66.67% passed of 3 runs')
  await page.screenshot({ path: path.join(shots, '3-down.png') })
})

test('a monitor can be paused and resumed, and keeps its secret hidden', async () => {
  await dialog().getByRole('button', { name: 'Pause Health check' }).click()
  await expect(card()).toContainText('paused')
  await dialog().getByRole('button', { name: 'Resume Health check' }).click()
  await expect(card()).not.toContainText('paused')

  await dialog().getByRole('button', { name: 'Edit Health check' }).click()
  await expect(dialog().getByLabel(/^Secrets/)).toHaveValue('')
  await expect(dialog().getByLabel(/^Secrets/)).toHaveAttribute('placeholder', /Stored: token/)
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog()).not.toContainText('sesame-open')
})
