/** Versions, Git, comparison, export, debugging and AI consent, in the running app. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

test.describe.configure({ mode: 'serial' })

const root = path.resolve(import.meta.dirname, '../../..')
const shots = path.join(root, 'screenshot/phase-12-productivity')

let app: ElectronApplication
let page: Page
let profile: string
let folder: string
let api: http.Server
let base = ''
let version = 1

test.beforeAll(async () => {
  api = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ version, items: ['a', 'b'] }))
  })
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
  profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  folder = mkdtempSync(path.join(os.tmpdir(), 'flitzer-repo-'))
  app = await _electron.launch({
    args: [path.join(root, 'apps/desktop'), `--user-data-dir=${profile}`],
  })
  // The folder chooser is the system's; answer it here.
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] })
  }, folder)
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
})

test.afterAll(async () => {
  await app?.close()
  api?.closeAllConnections()
  api?.close()
  for (const directory of [profile, folder]) {
    if (directory) rmSync(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

const send = async () => {
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Set baseline' })).toBeVisible()
}

test('a response is compared, debugged and exported', async () => {
  await page.getByRole('button', { name: 'Open a new tab' }).click()
  await page.getByLabel('Request URL').fill(`${base}/items?token=abc123`)
  await send()
  await page.getByRole('button', { name: 'Set baseline' }).click()
  version = 2
  await send()
  await page.getByRole('button', { name: 'Compare' }).click()
  const compare = page.getByRole('dialog', { name: 'Compare responses' })
  await expect(compare.getByLabel('Line differences')).toContainText('"version": 2')
  await page.screenshot({ path: path.join(shots, '1-compare.png') })
  await page.keyboard.press('Escape')

  await page.getByRole('tab', { name: 'Debug' }).click()
  await expect(page.getByRole('region', { name: 'Timeline' })).toContainText('first byte')
  await expect(page.getByRole('region', { name: 'Sent request' })).not.toContainText('abc123')
  await page.screenshot({ path: path.join(shots, '2-debug.png') })

  await page.getByRole('button', { name: 'Export' }).click()
  const exporting = page.getByRole('dialog', { name: 'Export request and response' })
  await expect(exporting.getByLabel('Preview')).toContainText('token=REDACTED')
  await page.screenshot({ path: path.join(shots, '3-export.png') })
  await page.keyboard.press('Escape')
})

const action = async (name: string) => {
  await page.getByRole('button', { name: 'Actions for Shop API' }).click()
  await page.getByRole('menuitem', { name }).click()
}

test('a collection is versioned and kept in git', async () => {
  await page.evaluate(async (url) => {
    const made = await window.flitzer.data.createNode({
      parentId: null,
      kind: 'collection',
      name: 'Shop API',
    })
    if (!made.ok) throw new Error(made.error.message)
    await window.flitzer.data.createNode({
      parentId: made.data.id,
      kind: 'request',
      name: 'List items',
      definition: {
        method: 'GET',
        url,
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
        scripts: { preRequest: '', postResponse: '' },
        settings: { timeoutMs: 0, followRedirects: true, verifyTls: true },
      },
    })
  }, `${base}/items`)
  await page.reload()

  await action('Versions and changes')
  const versions = page.getByRole('dialog', { name: 'Versions of Shop API' })
  await expect(versions.getByLabel('Version', { exact: true })).toHaveValue('1.0.0')
  await versions.getByRole('button', { name: 'Keep version' }).click()
  await expect(versions.getByRole('list', { name: 'Versions' })).toContainText('1.0.0')
  await page.screenshot({ path: path.join(shots, '4-versions.png') })
  await page.keyboard.press('Escape')

  await action('Git')
  const git = page.getByRole('dialog', { name: 'Git: Shop API' })
  await git.getByRole('button', { name: 'Choose folder' }).click()
  await git.getByRole('button', { name: 'Make this folder a repository' }).click()
  await expect(git).toContainText('Not committed yet')
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['-C', folder, 'config', 'user.email', 'test@example.test'])
  execFileSync('git', ['-C', folder, 'config', 'user.name', 'Test'])
  await git.getByLabel('Commit message').fill('Add the shop API')
  await git.getByRole('button', { name: 'Commit', exact: true }).click()
  await expect(git.getByRole('list', { name: 'History' })).toContainText('Add the shop API')
  await expect(git).toContainText('Same as the last commit')
  await page.screenshot({ path: path.join(shots, '5-git.png') })
  await page.keyboard.press('Escape')
})

test('AI is off until set up, and shows what would be sent first', async () => {
  await action('Document with AI')
  const dialog = page.getByRole('dialog', { name: 'Draft documentation for Shop API with AI' })
  await expect(dialog.getByLabel('Turn AI assistance on')).not.toBeChecked()
  await dialog.getByLabel('Turn AI assistance on').check()
  await dialog.getByLabel('Your Anthropic API key').fill('sk-ant-not-a-real-key-000000')
  await dialog.getByRole('button', { name: 'Save settings' }).click()
  await dialog.getByRole('button', { name: 'Review what will be sent' }).click()
  await expect(dialog.getByLabel('What will be sent')).toContainText('List items')
  await expect(dialog).toContainText('https://api.anthropic.com')
  await page.screenshot({ path: path.join(shots, '6-ai-preview.png') })
  // Nothing is sent: no test talks to the real service.
  await page.keyboard.press('Escape')
})
