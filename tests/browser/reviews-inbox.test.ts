import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'

/** The design's workspace owner; the inbox items below are mocked. */
const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER)
})

test('inbox lists work items, filters by type and fits the phone width', async ({
  page,
}) => {
  await page.route('**/api/db/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    let body: unknown = []
    const item = {
      kind: 'review_requested',
      record_id: 'record-1',
      identifier: 'EXP-001',
      title: 'Stability assay',
      project_id: 'project-1',
      reason: 'Review requested',
      // An item without a due date belongs to the collapsed "Later" group
      // (see groupWorkItems), so a needs-action row carries one.
      due_at: new Date().toISOString(),
      state: 'needs_action',
      created_at: '2026-09-06T10:00:00Z',
    }
    // The Inbox reads one server-side page: the rows with the exact tab and
    // type counts around them.
    if (path.endsWith('/rpc/inbox_work_items_page'))
      body = {
        items: [item],
        total: 1,
        offset: 0,
        tabs: { needs_action: 1 },
        types: { review_requested: 1 },
      }
    else if (path.endsWith('/my_work_items')) body = [item]
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })
  await page.goto('/inbox')
  await expect(page.getByRole('tab', { name: /Needs action/ })).toBeVisible()
  await expect(page.getByText('Stability assay')).toBeVisible()
  await page.getByRole('button', { name: /^Reviews/ }).click()
  await expect(page.getByText('Stability assay')).toBeVisible()
  await page.screenshot({ path: '/tmp/inbox-desktop.png' })

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390)
  await expect(page.getByText('Stability assay')).toBeVisible()
  // On a phone the header's two actions fold into its More menu, and both
  // must open on screen, not off its right edge.
  await openHeaderMore(page)
  await expect(
    page.getByRole('button', { name: 'Notification settings' }),
  ).toBeInViewport()
  await expect(
    page.getByRole('button', { name: 'Mark all seen' }),
  ).toBeInViewport()
  await page.screenshot({ path: '/tmp/inbox-mobile.png' })
  await page.keyboard.press('Escape')

  // 320 is the narrowest phone the shell supports (see TopBar's WCAG 1.4.10
  // note); the header has to reflow into view there too, not clip.
  await page.setViewportSize({ width: 320, height: 844 })
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(320)
  await expect(page.getByText('Stability assay')).toBeVisible()
  await openHeaderMore(page)
  await expect(
    page.getByRole('button', { name: 'Notification settings' }),
  ).toBeInViewport()
  await expect(
    page.getByRole('button', { name: 'Mark all seen' }),
  ).toBeInViewport()
  await page.screenshot({ path: '/tmp/inbox-phone-320.png' })
})

/** Opens the list header's More menu, where a phone keeps the other actions. */
async function openHeaderMore(page: Page) {
  await page.locator('[data-list-more]').click()
}

test('inbox leads with the reviews waiting on you, each saying who, which round and how the checks went', async ({
  page,
}) => {
  const base = {
    project_id: 'project-1',
    state: 'needs_action',
    created_at: '2026-09-06T10:00:00Z',
  }

  // A dated lab item sorts before an undated review; the review still leads.
  const lab = {
    ...base,
    kind: 'calibration_overdue',
    record_id: 'instrument-1',
    identifier: 'AKT-4410',
    title: 'Chromatography system',
    reason: 'Record a new calibration',
    due_at: '2026-09-01T09:00:00Z',
  }

  const review = {
    ...base,
    kind: 'review_requested',
    record_id: 'record-1',
    revision_id: 'revision-1',
    identifier: 'EXP-2108',
    title: 'Freeze–thaw after 7 days',
    reason: 'Review requested',
    due_at: null,
  }

  await page.route('**/api/db/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    let body: unknown = []

    if (path.endsWith('/rpc/inbox_work_items_page')) {
      const asked = route.request().postDataJSON() as { p_type: string | null }

      const items = asked.p_type === 'reviews' ? [review] : [lab, review]

      body = {
        items,
        total: items.length,
        offset: 0,
        tabs: { needs_action: 2 },
        types: { review_requested: 1 },
      }
    } else if (path.endsWith('/review_submissions'))
      body = [
        {
          record_id: 'record-1',
          revision_id: 'revision-0',
          submitted_by_user_id: DESIGN_USER,
          submitted_at: '2026-08-20T09:00:00Z',
        },
        {
          record_id: 'record-1',
          revision_id: 'revision-1',
          submitted_by_user_id: DESIGN_USER,
          submitted_at: '2026-09-05T09:00:00Z',
        },
      ]
    else if (path.endsWith('/review_check_results'))
      body = [
        {
          revision_id: 'revision-1',
          overall_status: 'pass',
          blocking_failure_count: 0,
          warning_failure_count: 0,
          run_at: '2026-09-05T09:01:00Z',
        },
      ]
    else if (path.endsWith('/my_work_items')) body = [lab, review]
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })

  await page.goto('/inbox')

  const list = page.getByRole('list', { name: 'Inbox items' })
  await expect(list.getByText('Waiting on your review')).toBeVisible()
  await expect(list.getByText('Round 2')).toBeVisible()
  await expect(list.getByText('Checks passed')).toHaveCount(0)

  // The review comes first, above the dated item, and the group says so once.
  const order = await list.locator('li').allInnerTexts()
  expect(order[0]).toContain('Freeze–thaw after 7 days')
  expect(order[1]).toContain('Chromatography system')

  // Enter opens the first review.
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/review\/revision-1/)
})
