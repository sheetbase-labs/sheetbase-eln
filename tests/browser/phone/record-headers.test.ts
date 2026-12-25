import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { DESIGN_USER_IDS } from '../../visual/design-states'
import { signInAsDesignUser } from '../../visual/sign-in'
import {
  signIn,
  waitForHydration,
  waitForSettled,
  withAdminDb,
} from '../journeys/helpers'
import { PHONE } from './phone'

test.use({ ...PHONE })

test.setTimeout(120_000)

test.describe.configure({ mode: 'parallel' })

/** One page of every kind of record that the demo data holds. */
const KINDS = [
  { kind: 'experiment', path: '/experiments/EXP-0142/notebook' },
  { kind: 'draft experiment', path: '/experiments/EXP-0145/notebook' },
  { kind: 'sample', path: '/samples/SMP-2252' },
  { kind: 'dataset', path: '/datasets/DS-0298' },
  { kind: 'project', path: '/projects/PRJ-0217' },
  {
    kind: 'protocol',
    path: '/protocols/00000000-0000-4000-8000-000000000370',
  },
  { kind: 'instrument', path: '/instruments/INS-0002' },
  { kind: 'pipeline', path: '/pipelines/PL-0007' },
  { kind: 'cell line', path: '/records/CL-0001/notebook' },
  { kind: 'compound', path: '/records/CMP-0001/notebook' },
  { kind: 'incident', path: '/records/INC-0001/notebook' },
  { kind: 'study', path: '/records/STD-0001/notebook' },
  {
    kind: 'material',
    path: '/materials/',
    lastPart: `SELECT id FROM api.records WHERE kind = 'material'
      AND deleted_at IS NULL ORDER BY identifier LIMIT 1`,
  },
  {
    kind: 'report',
    path: '/reports/',
    lastPart: `SELECT id FROM api.records WHERE kind = 'report'
      AND deleted_at IS NULL ORDER BY identifier LIMIT 1`,
  },
  {
    kind: 'draft report',
    path: '/reports/',
    lastPart: `SELECT id FROM api.records WHERE kind = 'report'
      AND status = 'draft' AND deleted_at IS NULL
      ORDER BY identifier LIMIT 1`,
  },
  {
    kind: 'report in review',
    path: '/reports/',
    lastPart: `SELECT id FROM api.records WHERE kind = 'report'
      AND status = 'in_review' AND deleted_at IS NULL
      ORDER BY identifier LIMIT 1`,
  },
  {
    kind: 'plate',
    path: '/plates?run=',
    lastPart: 'SELECT id FROM api.plate_runs ORDER BY created_at LIMIT 1',
  },
  {
    kind: 'analysis',
    path: '/analysis/',
    lastPart: 'SELECT id FROM api.analysis_views ORDER BY created_at LIMIT 1',
  },
  {
    kind: 'statistic',
    path: '/analysis/',
    lastPart:
      'SELECT id FROM api.analysis_definitions ORDER BY created_at LIMIT 1',
  },
  {
    kind: 'shipment',
    path: '/shipments/',
    lastPart: 'SELECT id FROM api.shipments ORDER BY created_at LIMIT 1',
  },
]

async function addressOf({
  path,
  lastPart,
}: (typeof KINDS)[number]): Promise<string> {
  if (!lastPart) return path

  const { rows } = await withAdminDb((db) => db.query<{ id: string }>(lastPart))

  expect(rows).toHaveLength(1)

  return `${path}${rows[0]!.id}`
}

/**
 * One order for every kind: the title, then the ID and status, with the
 * actions at the right end of that line or at the left of the next one.
 */
async function orderProblems(page: Page): Promise<string[]> {
  return page
    .locator('[data-record-page] [data-page-header]')
    .first()
    .evaluate((header) => {
      const out: string[] = []
      const box = (el: Element) => el.getBoundingClientRect()
      const meta = header.querySelector('[data-page-meta]')!
      const line = box(meta)
      const frame = box(meta.parentElement!)

      const [id, status] = Array.from(meta.children).filter(
        (c) => box(c).width > 0,
      )

      if (line.top < box(header.querySelector('h1')!).bottom - 1)
        out.push('the ID line is not under the title')

      if (!id?.matches('[data-record-id]'))
        out.push('the line does not start with the ID')

      for (const item of [id, status])
        if (item && box(item).right > line.right + 1)
          out.push(`"${item.textContent}" is cut off`)

      const buttons = Array.from(
        header.querySelectorAll('[data-page-actions] [data-slot=button]'),
      )
        .map(box)
        .filter((b) => b.width > 0)

      if (buttons.length === 0) return out

      const left = Math.min(...buttons.map((b) => b.left))
      const right = Math.max(...buttons.map((b) => b.right))
      const top = Math.min(...buttons.map((b) => b.top))

      if (top >= line.bottom - 1) {
        if (Math.abs(left - frame.left) > 1)
          out.push('the actions row does not start at the left')
      } else {
        if (left < line.right - 1) out.push('the actions cover the ID line')

        if (Math.abs(right - frame.right) > 1)
          out.push('the actions do not end the ID line')
      }

      if (Math.max(...buttons.map((b) => b.top)) > top + 8)
        out.push('the actions take more than one row')

      // The Details button comes before the menu, and the menu ends the row.
      const menu = header.querySelector('[data-page-actions] [data-page-menu]')

      if (menu && box(menu).width > 0 && box(menu).right < right - 1)
        out.push('the menu does not end the actions')

      if (right > frame.right + 1) out.push('the actions run off the screen')

      return out
    })
}

test('a registry entry keeps Submit in its header on a phone', async ({
  page,
}) => {
  await signInAsDesignUser(page, DESIGN_USER_IDS.mei!)
  await page.goto('/records/CL-0001/notebook')
  await waitForHydration(page)

  await expect(
    page
      .locator('[data-page-actions]')
      .getByRole('button', { name: /^Submit/ }),
  ).toBeVisible({ timeout: 60_000 })
})

test('a study has one Details button on a phone, on every tab', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/records/STD-0001/notebook')
  await waitForHydration(page)

  const actions = page.locator('[data-page-actions]')
  const details = actions.getByRole('button', { name: 'Details' })

  // Submit comes from the notebook, which loads behind the Details tab.
  await expect(actions.getByRole('button', { name: /^Submit/ })).toBeVisible({
    timeout: 60_000,
  })
  await expect(details).toHaveCount(1)

  await page.getByRole('tab', { name: 'Notebook' }).click()
  await expect(details).toHaveCount(1)
  await details.click()
  await expect(
    page.getByRole('dialog').getByText('Notebook state'),
  ).toBeVisible()
})

for (const path of [
  '/samples/SMP-2252',
  '/datasets/DS-0310',
  '/protocols/00000000-0000-4000-8000-000000000395',
  '/analysis/AN-0057',
]) {
  test(`the buttons stay beside the ID on a phone: ${path}`, async ({
    page,
  }) => {
    await signIn(page)
    await page.goto(path)
    await waitForHydration(page)

    const id = page.locator('[data-record-page] [data-record-id]').first()
    const menu = page.locator('[data-page-menu]').first()
    await expect(id).toBeVisible({ timeout: 60_000 })
    await expect(menu).toBeVisible()
    await expect
      .poll(async () => {
        const [a, b] = [await id.boundingBox(), await menu.boundingBox()]

        return a && b ? a.y > b.y && a.y < b.y + b.height : false
      })
      .toBe(true)
  })
}

for (const record of KINDS) {
  test(`the ${record.kind} header keeps the shared order on a phone`, async ({
    page,
  }) => {
    await signIn(page)
    await page.goto(await addressOf(record))
    await waitForHydration(page)
    await expect(
      page.locator('[data-record-page] [data-page-meta]').first(),
    ).toBeVisible({ timeout: 60_000 })
    await waitForSettled(page, { maxMs: 1_500 })

    for (const width of [393, 360]) {
      await page.setViewportSize({ width, height: 852 })
      await expect
        .poll(() => orderProblems(page), { message: `at ${width}px` })
        .toEqual([])
    }
  })
}
