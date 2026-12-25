import { expect, test } from 'playwright/test'

import { signIn } from '../journeys/helpers'
import { PHONE } from './phone'

test.use({ ...PHONE })

test.setTimeout(120_000)

// A phone has no side column, so the properties of a record open from a
// button beside its actions, the way an experiment's do.
for (const [kind, route, heading] of [
  ['sample', '/samples/SMP-2253', 'C-150 filtrate, train C'],
  ['material', '/materials/MAT-0420', 'Filter train C, single-stage depth'],
] as const) {
  test(`a ${kind} page opens its properties from a button on a phone`, async ({
    page,
  }) => {
    await signIn(page)
    await page.goto(route)
    await expect(
      page.getByRole('heading', { level: 1, name: heading }),
    ).toBeVisible({ timeout: 30_000 })

    await page.getByRole('button', { name: /context$/ }).click()
    await expect(
      page.getByRole('heading', { name: 'Properties' }),
    ).toBeVisible()
  })
}
