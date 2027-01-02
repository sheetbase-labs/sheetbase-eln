import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'
import { Client } from 'pg'
import { z } from 'zod'

import type { Appearance } from '../../src/lib/user-preferences'
import { signInAsDesignUser } from '../visual/sign-in'

const userId = '00000000-0000-4000-8000-000000000310'
const workspaceId = '00000000-0000-4000-8000-000000000300'
let appearanceClient: Client | undefined
let originalAppearance: Appearance | undefined

interface SeenItemRow {
  user_id: string
  workspace_id: string
  item_key: string
  seen_at: Date
}

let seenClient: Client | undefined
let originalSeen: SeenItemRow[] | undefined

test.use({
  baseURL: process.env.HOME_TEST_BASE_URL ?? 'http://127.0.0.1:3100',
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
})

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, userId)
  const connectionString = process.env.PGRST_DB_URI
  if (
    !connectionString ||
    !['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname)
  ) {
    throw new Error('Local disposable database required for Home appearance')
  }
  appearanceClient = new Client({ connectionString })
  await appearanceClient.connect()
  await appearanceClient.query('set role authenticated')
  await appearanceClient.query(
    "select set_config('request.jwt.claims',$1,false)",
    [
      JSON.stringify({
        role: 'authenticated',
        workspace_id: workspaceId,
        sub: userId,
        session_id: `parity-${userId}`,
      }),
    ],
  )
  originalAppearance = z
    .enum(['light', 'dark', 'system'])
    .parse(
      (
        await appearanceClient.query(
          "select coalesce((select appearance from api.user_preferences),'system') appearance",
        )
      ).rows[0].appearance,
    )

  const adminConnectionString = process.env.MIGRATION_DATABASE_URL
  if (
    !adminConnectionString ||
    !['localhost', '127.0.0.1'].includes(
      new URL(adminConnectionString).hostname,
    )
  ) {
    throw new Error('Local disposable database required for Home totals')
  }
  seenClient = new Client({ connectionString: adminConnectionString })
  await seenClient.connect()
  originalSeen = (
    await seenClient.query<SeenItemRow>(
      `select user_id, workspace_id, item_key, seen_at
         from api.work_item_views
        where user_id = $1 and workspace_id = $2
        order by item_key`,
      [userId, workspaceId],
    )
  ).rows
  await seenClient.query(
    'delete from api.work_item_views where user_id = $1 and workspace_id = $2',
    [userId, workspaceId],
  )
  await page.clock.install({ time: new Date('2026-09-25T09:30:00+01:00') })
})

test.afterEach(async () => {
  if (!appearanceClient) return
  try {
    if (originalAppearance !== undefined) {
      await appearanceClient.query('select api.set_user_appearance($1)', [
        originalAppearance,
      ])
      const restored = z
        .enum(['light', 'dark', 'system'])
        .parse(
          (
            await appearanceClient.query(
              "select coalesce((select appearance from api.user_preferences),'system') appearance",
            )
          ).rows[0].appearance,
        )
      expect(restored).toBe(originalAppearance)
    }
  } finally {
    await appearanceClient.end()
    appearanceClient = undefined
    originalAppearance = undefined
  }
})

test.afterEach(async () => {
  if (!seenClient) return
  try {
    for (const row of originalSeen ?? []) {
      await seenClient.query(
        `insert into api.work_item_views (user_id, workspace_id, item_key, seen_at)
         values ($1, $2, $3, $4)
         on conflict do nothing`,
        [row.user_id, row.workspace_id, row.item_key, row.seen_at],
      )
    }
  } finally {
    await seenClient.end()
    seenClient = undefined
    originalSeen = undefined
  }
})

const queueOf = (page: Page) =>
  page.getByRole('navigation', { name: 'Work queue', exact: true })

const tabOf = (page: Page, name: RegExp) =>
  page.getByRole('navigation', { name: 'Home views' }).getByRole('link', {
    name,
  })

for (const theme of ['light', 'dark'] as const) {
  test(`Home ${theme} gives each job one way in`, async ({
    page,
  }, testInfo) => {
    if (!appearanceClient)
      throw new Error('Home appearance fixture unavailable')
    await appearanceClient.query('select api.set_user_appearance($1)', [theme])
    await page.addInitScript((value) => {
      document.cookie = `sb-theme=${value}; path=/`
    }, theme)
    await page.goto('/')
    await expect(
      page.getByRole('heading', { name: 'Continue working' }),
    ).toBeVisible({ timeout: 20000 })

    const main = page.locator('main')
    await expect(page.getByRole('navigation', { name: 'Summary' })).toHaveCount(
      0,
    )
    for (const name of ['Open notebook', 'New experiment', 'Brief me']) {
      await expect(main.getByRole('link', { name, exact: true })).toHaveCount(0)
      await expect(main.getByRole('button', { name, exact: true })).toHaveCount(
        0,
      )
    }
    await expect(main.getByTestId('ask-ai-button')).toHaveCount(0)
    await expect(main.getByText(/Open inbox/)).toHaveCount(0)
    await expect(
      main.getByRole('link', { name: 'Inbox', exact: true }),
    ).toHaveCount(0)
    // Reviews in an archived project are left out: nobody can decide them.
    const submissions = z.array(z.object({ revision_id: z.string() })).parse(
      await page.evaluate(async () => {
        const response = await fetch(
          '/api/db/review_submissions?state=eq.submitted&assigned_reviewer_user_ids=cs.%7B00000000-0000-4000-8000-000000000310%7D&select=revision_id,records!inner(projects!inner(archived_at))&records.projects.archived_at=is.null&order=due_at.asc.nullslast,submitted_at.desc&limit=30',
        )
        if (!response.ok)
          throw new Error(`Submission read failed: ${response.status}`)
        return response.json()
      }),
    )
    expect(submissions.length).toBeGreaterThan(0)

    await expect(
      main.getByRole('button', { name: 'Review', exact: true }),
    ).toHaveCount(0)
    const reviewLinks = queueOf(page).locator('a[href^="/review/"]')
    await expect(reviewLinks).toHaveCount(submissions.length)
    for (let index = 0; index < submissions.length; index++) {
      await expect(reviewLinks.nth(index)).toHaveAttribute(
        'href',
        `/review/${submissions[index].revision_id}`,
      )
    }
    await expect(
      queueOf(page).getByRole('link', {
        name: /^DS-0298 2 columns missing units/,
      }),
    ).toBeVisible()
    await page.waitForFunction(() => document.fonts.status === 'loaded')
    if (theme === 'dark')
      await expect(page.locator('html')).toHaveClass(/\bdark\b/)
    else await expect(page.locator('html')).not.toHaveClass(/\bdark\b/)
    await page.screenshot({ path: testInfo.outputPath(`home-${theme}.png`) })
  })
}

test('Home surfaces unavailable exact totals instead of zero or preview lengths', async ({
  page,
}, testInfo) => {
  const unavailable = '**/api/db/rpc/dataset_list_summary?**'
  await page.route(unavailable, async (route) => {
    if (route.request().headers().prefer !== 'count=exact')
      return route.continue()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '[{}]',
    })
  })
  await page.goto('/')

  const notice = page.getByText('Part of Home couldn’t be loaded.')
  await expect(notice).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('Not available right now: Counts.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Continue working' }),
  ).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('home-count-error.png') })
  await page.unroute(unavailable)
  // Home also reads its counts again on its own (after a write, on focus), and
  // once the stub is gone that read succeeds and the notice and its button go
  // away before a click can land. Either way the page must end up recovered.
  const retry = page.getByRole('button', { name: 'Try again' })

  if (await retry.isVisible())
    await retry.click({ timeout: 2000 }).catch(() => {})
  await expect(
    page.getByRole('heading', { name: 'Continue working' }),
  ).toBeVisible({ timeout: 20000 })
  await expect(notice).toHaveCount(0)
})

test('Home material attention opens the actual lot instead of the first registry row', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Continue working' }),
  ).toBeVisible({ timeout: 20000 })
  const material = z.object({ record_id: z.string(), title: z.string() }).parse(
    await page.evaluate(async () => {
      const response = await fetch(
        '/api/db/my_work_items?kind=eq.material_expiring&identifier=eq.MAT-0420&select=record_id,title',
      )
      if (!response.ok)
        throw new Error(`Material authority failed: ${response.status}`)
      const rows = await response.json()
      return rows[0]
    }),
  )
  const attention = page.getByRole('link', { name: /^MAT-0420 .*Lot expires/ })
  await expect(attention).toHaveAttribute(
    'href',
    `/materials/${material.record_id}`,
  )
  await attention.click()

  // It opens beside the list, and Home stays where it was.
  const beside = page.getByRole('region', { name: 'MAT-0420', exact: true })
  await expect(beside.getByText(material.title).first()).toBeVisible({
    timeout: 20000,
  })
  await expect(queueOf(page)).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')

  await page.getByRole('link', { name: 'Open full page' }).click()
  await expect(page).toHaveURL(new RegExp(`/materials/${material.record_id}`))
  await expect(page.getByText('MAT-0420').first()).toBeVisible()
  await expect(page.getByText(material.title).first()).toBeVisible()
})

test('A Home review row opens the submitted revision beside the list', async ({
  page,
}) => {
  await page.goto('/')
  const rows = queueOf(page).locator('a[href^="/review/"]')
  await expect(rows.nth(1)).toBeVisible({ timeout: 20000 })
  const destination = await rows.nth(1).getAttribute('href')
  expect(destination).toMatch(/^\/review\/[\da-f-]+$/)

  const review = page.getByRole('region', { name: 'Review', exact: true })

  // The first item is open before anything is picked.
  await expect(review).toBeVisible({ timeout: 20000 })
  await expect(rows.first()).toHaveAttribute('aria-current', 'true')

  // The document starts under its own title, with no wide margin beside it.
  const title = await review.getByRole('heading', { level: 1 }).boundingBox()
  const firstBlock = page.locator('[data-doc-block]').first()
  await expect(firstBlock).toBeVisible({ timeout: 20000 })
  expect((await firstBlock.boundingBox())!.x).toBeCloseTo(title!.x, 0)

  await rows.nth(1).click()
  await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true')
  const identifier = (await rows.nth(1).innerText()).match(/[A-Z]+-\d+/)?.[0]
  expect(identifier).toBeTruthy()
  await expect(review.getByText(identifier!, { exact: true })).toBeVisible({
    timeout: 20000,
  })
  // Home's own bar keeps Home's name, and the page brings no way back to the Inbox.
  await expect(review.getByRole('link', { name: 'Inbox' })).toHaveCount(0)
  await expect(
    page.locator('[data-pane-header]').getByText('Home', { exact: true }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Open full page' }).click()
  await expect(page).toHaveURL(new RegExp(`${destination}$`))
  await expect(review.getByRole('link', { name: 'Inbox' })).toBeVisible({
    timeout: 20000,
  })
})

test('After a decision on Home, the next review opens and the list follows it', async ({
  page,
}) => {
  // The decision itself is covered by journeys/review; answering for the
  // database here keeps the seeded reviews waiting for the other specs.
  await page.route('**/rpc/request_changes_on_review*', (route) =>
    route.fulfill({ json: {} }),
  )
  await page.goto('/')
  const open = queueOf(page).locator('[aria-current="true"]')
  await expect(open).toHaveAttribute('href', /^\/review\//, { timeout: 20000 })
  const first = await open.getAttribute('href')

  const embedded = page.locator('[data-embedded-page]')
  await embedded.getByRole('button', { name: 'Request changes' }).click()
  const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'))
  await ask.getByRole('textbox').fill('Please add the third replicate.')
  await ask.getByRole('button', { name: 'Request changes' }).click()

  await expect(open).not.toHaveAttribute('href', first!, { timeout: 20000 })
  await expect(open).toHaveAttribute('href', /^\/review\//)
  const next = await open.getAttribute('href')
  await expect(
    page.getByRole('link', { name: 'Open full page' }),
  ).toHaveAttribute('href', new RegExp(`^${next}`))

  // The one it started on can be opened again.
  await queueOf(page).locator(`a[href="${first}"]`).click()
  await expect(open).toHaveAttribute('href', first!)
})

test('Home opens on the tab used last, and each tab leads into the work', async ({
  page,
}) => {
  await page.goto('/')
  await expect(queueOf(page)).toBeVisible({ timeout: 20000 })

  await tabOf(page, /Day planner/).click()
  const days = page
    .getByRole('group', { name: 'Pick a day' })
    .getByRole('button')
  await expect(days).toHaveCount(14)
  await expect(page.locator('[data-day-now]')).toBeVisible()
  await days.nth(3).click()
  await expect(days.nth(3)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-day-now]')).toHaveCount(0)

  await tabOf(page, /Project timeline/).click()
  const lane = page.getByRole('region', { name: 'AAV9 process transfer' })
  await expect(lane.first()).toBeVisible()

  await page.goto('/')
  await expect(lane.first()).toBeVisible({ timeout: 20000 })
  await expect(tabOf(page, /Project timeline/)).toHaveAttribute(
    'aria-current',
    'page',
  )

  const run = lane
    .first()
    .getByRole('link', { name: /^EXP-\d+/ })
    .first()
  const href = await run.getAttribute('href')
  await run.click()
  await expect(page).toHaveURL(new RegExp(`${href?.split('/').pop()}`))
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('Home keeps its three tabs in reach and a row opens the page itself', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(queueOf(page)).toBeVisible({ timeout: 20000 })

    for (const name of [/Day planner/, /Project timeline/, /Work queue/]) {
      await tabOf(page, name).click()
      await expect(tabOf(page, name)).toHaveAttribute('aria-current', 'page')
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1)
    }

    await expect(page.locator('[data-embedded-page]')).toHaveCount(0)
    const row = queueOf(page).locator('a[href^="/review/"]').first()
    const href = await row.getAttribute('href')
    await row.click()
    await expect(page).toHaveURL(new RegExp(`${href}$`))
  })
})

test('Home has an explicit empty-review state without fabricated review actions', async ({
  page,
}) => {
  await page.route('**/api/db/review_submissions?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '[]',
    }),
  )
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Continue working' }),
  ).toBeVisible({ timeout: 20000 })
  await expect(
    page.getByRole('heading', { name: 'Review', exact: true }),
  ).toHaveCount(0)
  await expect(page.locator('main a[href^="/review/"]')).toHaveCount(0)
})

for (const theme of ['light', 'dark'] as const) {
  test(`Home ${theme} access labels distinguish Edit plus Review from Review only`, async ({
    page,
  }, testInfo) => {
    if (!appearanceClient)
      throw new Error('Home appearance fixture unavailable')
    await appearanceClient.query('select api.set_user_appearance($1)', [theme])

    const context = page.context()

    await context.addInitScript(() =>
      Reflect.set(globalThis, '__sheetbaseUnbatchedReads', true),
    )
    await context.addInitScript((value) => {
      document.cookie = `sb-theme=${value}; path=/`
    }, theme)
    for (const resource of [
      'recently_viewed?**',
      'change_events?**',
      'rpc/my_onboarding_state',
    ]) {
      await context.route(`**/api/db/${resource}`, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'content-range': '*/0' },
          body: '[]',
        }),
      )
    }
    await context.route('**/api/db/rpc/project_members', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            user_id: '00000000-0000-4000-8000-000000000311',
            name: 'Priya S.',
            access_level: 'editor',
            workspace_role: 'member',
            is_lead: false,
            added_at: '2026-09-25T08:30:00Z',
          },
          {
            user_id: '00000000-0000-4000-8000-000000000312',
            name: 'Mei L.',
            access_level: 'editor',
            workspace_role: 'reviewer',
            is_lead: false,
            added_at: '2026-09-25T08:30:00Z',
          },
        ]),
      }),
    )
    let canEdit = true
    await context.route('**/api/db/rpc/my_project_permissions', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            project_id: '00000000-0000-4000-8000-000000000320',
            can_view: true,
            can_edit: canEdit,
            can_review: true,
            can_manage: false,
            client_portal: false,
            access_level: 'editor',
          },
        ]),
      }),
    )
    for (const label of ['Reviewer', 'Review only']) {
      canEdit = label === 'Reviewer'
      const view = label === 'Reviewer' ? page : await context.newPage()

      await view.goto('/')
      const projects = view.locator('section').filter({
        has: view.getByRole('heading', { name: 'Your projects', exact: true }),
      })
      await expect(projects.getByText(label, { exact: true })).toBeVisible({
        timeout: 20000,
      })
      await expect(projects.getByText('Editor', { exact: true })).toHaveCount(0)
      await expect(
        view.getByText('Workspace reviewer', { exact: true }),
      ).toBeVisible()
      await expect(
        view.getByText('Workspace member', { exact: true }),
      ).toBeVisible()
      await view.waitForFunction(() => document.fonts.status === 'loaded')
      if (theme === 'dark')
        await expect(view.locator('html')).toHaveClass(/\bdark\b/)
      else await expect(view.locator('html')).not.toHaveClass(/\bdark\b/)
      await view.screenshot({
        path: testInfo.outputPath(
          `home-access-${theme}-${canEdit ? 'combined' : 'review-only'}.png`,
        ),
      })
    }
  })
}
