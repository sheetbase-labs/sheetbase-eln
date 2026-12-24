import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import { pickRecord, signIn, waitForHydration } from '../journeys/helpers'
import { PHONE, findOverflow } from './phone'

test.use({ ...PHONE })

test.setTimeout(120_000)

const DATASET = '00000000-0000-4000-8000-00000000038a'

const CSV = [
  'Sample,Well,Dilution,Capsid titre (×10¹⁰ vg/mL),Note',
  'SMP-2231,A1,100,1.5,first',
  'SMP-2232,A2,200,2.5,second',
].join('\n')

/**
 * Waits until React owns this element. The page counts as hydrated as soon as
 * its first element is, and the import form hydrates later on a busy machine;
 * a radio ticked before that is reset when React takes over.
 */
async function waitForReact(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate((el) =>
        Object.keys(el).some((key) => key.startsWith('__reactProps')),
      ),
    )
    .toBe(true)
}

async function openWithCsv(page: Page): Promise<void> {
  await signIn(page)
  await page.goto('/import')
  await waitForHydration(page)

  const existing = page.getByRole('radio', {
    name: /Add to an existing dataset/,
  })

  await waitForReact(existing)
  await existing.check()
  await pickRecord(page, page.getByLabel('Import into dataset'), {
    id: DATASET,
  })
  await page.getByLabel('Laboratory file').setInputFiles({
    name: 'weights.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  })
}

/** What a person can read of a control: its box, and whether its text is cut off. */
async function readable(page: Page, label: string) {
  return page.getByLabel(label).evaluate((el) => {
    const box = el.getBoundingClientRect()
    // SAFETY: every control this test reads is an input or a select, both of which have scroll sizes.
    const control = el as HTMLInputElement | HTMLSelectElement

    return {
      width: Math.round(box.width),
      cutOff: control.scrollWidth > control.clientWidth + 1,
    }
  })
}

test.describe('Map columns on a phone', () => {
  test('field names and units can be read in full', async ({ page }) => {
    await openWithCsv(page)
    await expect(page.getByText('5 of 5 columns mapped')).toBeVisible()

    for (const header of ['Sample', 'Dilution', 'Capsid titre (×10¹⁰ vg/mL)']) {
      const field = await readable(page, `Map ${header}`)

      expect(field.width, `${header}: field name box`).toBeGreaterThanOrEqual(
        180,
      )
      expect(field.cutOff, `${header}: field name cut off`).toBe(false)
    }

    const unit = await readable(
      page,
      'Source unit for Capsid titre (×10¹⁰ vg/mL)',
    )

    expect(unit.width, 'unit box').toBeGreaterThanOrEqual(140)
    expect(unit.cutOff, 'unit cut off').toBe(false)
    // The table scrolls inside its box; the page itself does not.
    expect(await findOverflow(page)).toEqual([])
  })

  test('a new dataset made from a CSV shows each name and unit in full', async ({
    page,
  }) => {
    await signIn(page)
    // A slow connection: the dataset list arrives after the person has chosen.
    await page.route(/\/datasets(\?|\/|$)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_500))
      await route.continue()
    })
    await page.goto('/import')
    await waitForHydration(page)

    const fromFile = page.getByRole('radio', {
      name: /Make a new dataset from this file/,
    })

    await waitForReact(fromFile)
    await fromFile.check()
    await page.getByLabel('Laboratory file').setInputFiles({
      name: 'weights.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(CSV),
    })
    await expect(page.getByText('2 rows · 5 columns')).toBeVisible()

    const name = await readable(page, 'Name for Capsid titre (×10¹⁰ vg/mL)')

    expect(name.width, 'name box').toBeGreaterThanOrEqual(150)
    expect(name.cutOff, 'name cut off').toBe(false)

    const type = await readable(page, 'Type of Capsid titre (×10¹⁰ vg/mL)')

    expect(type.width, 'type box').toBeGreaterThanOrEqual(150)

    const unit = await readable(page, 'Unit of Capsid titre (×10¹⁰ vg/mL)')

    expect(unit.width, 'unit box').toBeGreaterThanOrEqual(120)
    expect(unit.cutOff, 'unit cut off').toBe(false)
    expect(await findOverflow(page)).toEqual([])
  })
})
