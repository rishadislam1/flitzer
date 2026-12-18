/**
 * Two people, two copies of the app, one workspace. Needs a running Flitzer server: set
 * FLITZER_CLOUD_URL, for example to http://localhost:5002.
 */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const server = process.env.FLITZER_CLOUD_URL
test.skip(!server, 'FLITZER_CLOUD_URL is not set')
test.describe.configure({ mode: 'serial', timeout: 90_000 })

const run = Date.now()
const password = 'a long test passphrase'
const shots = path.resolve(import.meta.dirname, '../../../screenshot/phase-10-collaboration')

interface Person {
  app: ElectronApplication
  page: Page
  profile: string
  email: string
}
let ada: Person
let ben: Person

async function start(name: string): Promise<Person> {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'flitzer-e2e-'))
  const app = await _electron.launch({
    args: [path.resolve(import.meta.dirname, '..'), `--user-data-dir=${profile}`],
  })
  const page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Open a new tab' })).toBeVisible({
    timeout: 20_000,
  })
  return { app, page, profile, email: `${name.toLowerCase()}-${run}@example.test` }
}

/** Shows a sidebar view. Choosing the one already showing would hide it. */
async function view(page: Page, name: string) {
  const button = page.getByRole('navigation').getByRole('button', { name })
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
}
const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name })

async function register({ page, email }: Person, name: string) {
  await view(page, 'Team')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Server address').fill(server!)
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('button', { name: 'New workspace' })).toBeVisible()
}

async function menu(page: Page, row: string, item: string) {
  const sidebar = page.getByRole('complementary')
  await sidebar.getByRole('button', { name: row }).first().hover()
  await sidebar.getByRole('button', { name: `Actions for ${row}`, exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Opens the collection tree with the shared request selected. */
async function openRequest(page: Page) {
  await view(page, 'Collections')
  const sidebar = page.getByRole('complementary')
  const collection = sidebar.getByRole('button', { name: /^Shop/ }).first()
  if ((await collection.getAttribute('aria-expanded')) !== 'true') await collection.click()
  await sidebar
    .getByRole('button', { name: /List orders$/ })
    .first()
    .click()
}

async function syncNow(page: Page) {
  await view(page, 'Team')
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible()
}

async function save(page: Page, url: string) {
  await page.getByLabel('Request URL').fill(url)
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('tab', { name: /List orders/ })).not.toContainText('unsaved')
}

test.beforeAll(async () => {
  ada = await start('Ada')
  ben = await start('Ben')
})

test.afterAll(async () => {
  for (const person of [ada, ben]) {
    await person?.app.close()
    if (person) rmSync(person.profile, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('two people join one workspace', async () => {
  await register(ada, 'Ada')
  await register(ben, 'Ben')

  await ada.page.getByRole('button', { name: 'New workspace' }).click()
  await dialog(ada.page, 'New workspace').getByLabel('Name').fill('Storefront')
  await dialog(ada.page, 'New workspace').getByRole('button', { name: 'Create' }).click()
  await ada.page.getByRole('button', { name: 'Members of Storefront' }).click()
  const members = dialog(ada.page, 'Members of Storefront')
  await members.getByLabel('Email to invite').fill(ben.email)
  await members.getByRole('button', { name: 'Invite' }).click()
  const code = await members.getByLabel('Invitation code').inputValue()
  await expect(members.getByText(`${ben.email} (invited)`)).toBeVisible()
  await ada.page.screenshot({ path: path.join(shots, '1-members-and-invitation.png') })
  await ada.page.keyboard.press('Escape')

  await ben.page.getByRole('button', { name: 'Join' }).click()
  await dialog(ben.page, 'Paste the invitation code').getByLabel('Name').fill(code)
  await dialog(ben.page, 'Paste the invitation code').getByRole('button', { name: 'Join' }).click()
  await expect(ben.page.getByRole('list', { name: 'Workspaces' })).toContainText('editor · 2/5')
})

test('a shared collection reaches the teammate without asking', async () => {
  await view(ada.page, 'Collections')
  await ada.page.getByRole('button', { name: 'New collection' }).first().click()
  await dialog(ada.page, 'New collection').getByLabel('Name').fill('Shop')
  await dialog(ada.page, 'New collection').getByRole('button', { name: 'Create' }).click()
  await menu(ada.page, 'Shop', 'New request')
  await dialog(ada.page, 'New request').getByLabel('Name').fill('List orders')
  await dialog(ada.page, 'New request').getByRole('button', { name: 'Create' }).click()
  await save(ada.page, 'https://api.example.com/orders')
  await menu(ada.page, 'Shop', 'Share with team')
  await dialog(ada.page, 'Share “Shop”').getByRole('button', { name: 'Storefront' }).click()
  await expect(ada.page.getByLabel('Shared with a team')).toBeVisible()

  // Nothing is pressed on Ben's side: the server's notification brings it.
  await view(ben.page, 'Collections')
  await expect(ben.page.getByRole('complementary')).toContainText('Shop', { timeout: 15_000 })
  await openRequest(ben.page)
  await expect(ben.page.getByLabel('Request URL')).toHaveValue('https://api.example.com/orders')
  await ben.page.screenshot({ path: path.join(shots, '2-shared-collection.png') })

  // Ben is told, and an owner invites from the header.
  await ben.page.getByRole('button', { name: /Notifications, \d+ unread/ }).click()
  await expect(ben.page.getByRole('menu')).toContainText('Ada', { timeout: 15_000 })
  await ben.page.screenshot({
    path: path.resolve(shots, '../phase-13-release/7-team-notification.png'),
  })
  await ben.page.keyboard.press('Escape')
  await ada.page.getByRole('button', { name: 'Invite to team' }).click()
  await expect(dialog(ada.page, 'Members of Storefront')).toBeVisible()
  await ada.page.keyboard.press('Escape')
})

test('an open request shows a teammate’s change without losing what was typed', async () => {
  await ben.page.getByLabel('Request URL').fill('https://api.example.com/orders?mine=1')
  await openRequest(ada.page)
  await save(ada.page, 'https://api.example.com/orders/v2')

  await expect(ben.page.getByRole('alert')).toContainText('A teammate changed this request', {
    timeout: 15_000,
  })
  await expect(ben.page.getByLabel('Request URL')).toHaveValue(
    'https://api.example.com/orders?mine=1',
  )
  await ben.page.screenshot({ path: path.join(shots, '3-changed-while-editing.png') })
  await ben.page.getByRole('button', { name: 'Load theirs' }).click()
  await expect(ben.page.getByLabel('Request URL')).toHaveValue('https://api.example.com/orders/v2')
})

test('changes made while signed out are sent later, and clashes are put to the user', async () => {
  // Signing out stands in for being offline: the copy is edited with no server in reach.
  await view(ben.page, 'Team')
  await ben.page.getByRole('button', { name: 'Sign out' }).click()
  await openRequest(ben.page)
  await save(ben.page, 'https://ben.example.com/orders')
  await openRequest(ada.page)
  await save(ada.page, 'https://ada.example.com/orders')
  await syncNow(ada.page)

  await view(ben.page, 'Team')
  await ben.page.getByLabel('Server address').fill(server!)
  await ben.page.getByLabel('Email').fill(ben.email)
  await ben.page.getByLabel('Password').fill(password)
  await ben.page.getByRole('button', { name: 'Sign in', exact: true }).click()

  await ben.page.getByRole('button', { name: 'Review 1 change' }).click()
  const review = dialog(ben.page, 'Changes to review')
  await expect(review).toContainText('https://ben.example.com/orders')
  await expect(review).toContainText('https://ada.example.com/orders')
  await ben.page.screenshot({ path: path.join(shots, '4-conflict.png') })
  await review.getByRole('button', { name: 'Keep mine' }).click()
  await expect(review).toContainText('Nothing left to review')
  await ben.page.keyboard.press('Escape')

  await syncNow(ada.page)
  await openRequest(ada.page)
  await expect(ada.page.getByRole('tabpanel').first()).toBeVisible()
  await expect(ada.page.getByLabel('Request URL')).toHaveValue('https://ben.example.com/orders')
})

test('shows who did what and earlier versions', async () => {
  await view(ada.page, 'Team')
  await ada.page.getByRole('button', { name: 'Activity in Storefront' }).click()
  await expect(dialog(ada.page, 'Activity in Storefront')).toContainText('Ben request updated')
  await ada.page.screenshot({ path: path.join(shots, '5-activity.png') })
  await ada.page.keyboard.press('Escape')

  await view(ada.page, 'Collections')
  await menu(ada.page, 'Shop', 'Version history')
  const history = dialog(ada.page, 'Versions of Shop')
  await expect(history).toContainText('Version 1 by Ada')
  await ada.page.screenshot({ path: path.join(shots, '6-version-history.png') })
  await ada.page.keyboard.press('Escape')
})

test('a removed member stops receiving changes', async () => {
  await view(ada.page, 'Team')
  await ada.page.getByRole('button', { name: 'Members of Storefront' }).click()
  await dialog(ada.page, 'Members of Storefront').getByRole('button', { name: 'Remove' }).click()
  await dialog(ada.page, 'Remove Ben?').getByRole('button', { name: 'Remove' }).click()
  await expect(
    dialog(ada.page, 'Members of Storefront').getByRole('list', { name: 'Members' }),
  ).not.toContainText(ben.email)
  await ada.page.keyboard.press('Escape')

  await view(ben.page, 'Team')
  await ben.page.getByRole('button', { name: 'Sync now' }).click()
  await expect(
    ben.page.getByRole('list', { name: 'Workspaces' }).getByRole('listitem'),
  ).toHaveCount(0)
  // The copy stays, now as ordinary local data.
  await view(ben.page, 'Collections')
  await expect(ben.page.getByRole('complementary')).toContainText('Shop')
  await expect(ben.page.getByLabel('Shared with a team')).toHaveCount(0)
})
