import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1280, height: 900 } })

const WIDGET_KEY = 'live-clock'

const widget = (bench: string) =>
  zipSync({
    'plugin.json': strToU8(
      JSON.stringify({
        id: 'acme.live-clock',
        name: 'Live clock',
        version: '0.1.0',
        description: 'A Home card for the journey.',
        provides: {
          'dashboard-widgets': [
            {
              id: 'clock',
              title: 'Live clock',
              description: 'Says what the bench is for today.',
              ui: 'ui/clock.html',
            },
          ],
        },
      }),
    ),
    'ui/clock.html': strToU8(
      `<!doctype html><html><body><p>${bench}</p></body></html>`,
    ),
  })

/** A person makes a personal token with only the live link scope, as the guide says. */
async function makeDevToken(page: Page): Promise<string> {
  await open(page, '/settings/account/api')

  await page
    .getByRole('button', { name: /New personal token|Create personal token/ })
    .first()
    .click()

  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Plugin dev loop')
  await dialog.getByRole('checkbox', { name: 'plugins:dev' }).check()
  await dialog.getByRole('button', { name: 'Create token' }).click()
  await expect(
    page.getByText(/Copy the token for Plugin dev loop/),
  ).toBeVisible()

  const secret = (
    await page
      .locator('code')
      .filter({ hasText: /^sb[a-z]?_[A-Za-z0-9_-]{16,}$/ })
      .first()
      .innerText()
  ).trim()

  expect(secret, 'the token is shown once').toBeTruthy()

  return secret
}

/** Tokens are exchanged for a short-lived one, like the command line does. */
async function bearer(page: Page, secret: string): Promise<string> {
  const response = await page.request.post('/api/token', {
    data: { credential: secret, scopes: ['plugins:dev'] },
  })

  expect(response.status()).toBe(200)

  // SAFETY: the token route answers { token }.
  return ((await response.json()) as { token: string }).token
}

const push = (page: Page, token: string, bench: string) =>
  page.request.post('/api/plugins/dev', {
    headers: { authorization: `Bearer ${token}` },
    data: Buffer.from(widget(bench)),
  })

/** The app's own pages are read as the signed-in person, from inside the page. */
const read = (page: Page, url: string, init?: RequestInit) =>
  page.evaluate(
    async ([target, options]) => {
      const response = await fetch(target, options)

      return { status: response.status, text: await response.text() }
    },
    [url, init ?? {}] as const,
  )

const screen = (page: Page) =>
  read(page, `/api/plugins/${WIDGET_KEY}/ui/clock?point=dashboard-widgets`)

test('a developer goes live on a real sign-in install: switched on by an admin, every save shows, refused for others, gone when it runs out', async ({
  browser,
  page,
}) => {
  const admin = await createUser(uniqueName('Link admin'))

  await createWorkspace(admin, uniqueName('Link lab'), { setUp: true })

  const member = await createUser(uniqueName('Link member'))

  const workspace = await withAdminDb(async (db) => {
    const row = await db.query<{ workspace_id: string }>(
      `select workspace_id from api.workspace_memberships where user_id = $1`,
      [admin.id],
    )

    await db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role) values ($1, $2, 'member')`,
      [row.rows[0]?.workspace_id, member.id],
    )

    return row.rows[0]?.workspace_id
  })

  await signInAs(page, admin)
  const adminToken = await makeDevToken(page)
  const token = await bearer(page, adminToken)

  await test.step('nothing is accepted while the link is off', async () => {
    const refused = await push(page, token, 'Bench plan: PCR setup')

    expect(refused.status()).toBe(403)
    expect(await refused.json()).toMatchObject({
      error: { code: 'dev_link_off' },
    })
  })

  await test.step('the admin switches it on in Settings', async () => {
    await open(page, '/settings/workspace/plugins')
    await page.getByRole('button', { name: 'More plugin options' }).click()
    await page.getByRole('menuitem', { name: 'Live link' }).click()
    await page.getByRole('button', { name: 'Switch on' }).click()
    await expect(page.getByText(/^On until/)).toBeVisible()
  })

  await test.step('a push goes live and each save shows', async () => {
    const first = await push(page, token, 'Bench plan: PCR setup')

    expect(first.status()).toBe(200)
    expect((await screen(page)).text).toContain('PCR setup')

    const second = await push(page, token, 'Bench plan: Western blots')

    expect(second.status()).toBe(200)
    expect((await screen(page)).text).toContain('Western blots')

    await open(page, '/settings/workspace/plugins')
    await expect(page.getByText('Live clock').first()).toBeVisible()
  })

  await test.step('a person who cannot manage plugins is refused', async () => {
    const context = await browser.newContext({
      baseURL: page.url().split('/settings')[0],
    })

    const other = await context.newPage()

    await signInAs(other, member)
    const memberToken = await bearer(other, await makeDevToken(other))
    const refused = await push(other, memberToken, 'Bench plan: member')

    expect([401, 403]).toContain(refused.status())
    expect((await screen(page)).text).toContain('Western blots')

    const switchOn = await read(other, '/api/plugins/dev-link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, hours: 4 }),
    })

    expect(switchOn.status).toBeGreaterThanOrEqual(400)
    await context.close()
  })

  await test.step('when the link runs out its plugins switch off and pushes are refused', async () => {
    await withAdminDb((db) =>
      db.query(
        `update internal.plugin_dev_links
            set enabled_at = now() - interval '2 hours',
                expires_at = now() - interval '1 hour'
          where workspace_id = $1`,
        [workspace],
      ),
    )

    // Reading the link also clears what ran out, so no minute-long wait.
    await read(page, '/api/plugins/dev-link')

    await expect
      .poll(async () => (await screen(page)).status, { timeout: 30_000 })
      .toBe(409)

    const refused = await push(page, token, 'Bench plan: late')

    expect(refused.status()).toBe(403)
    expect(await refused.json()).toMatchObject({
      error: { code: 'dev_link_off' },
    })
  })
})
