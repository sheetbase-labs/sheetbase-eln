import { randomUUID } from 'node:crypto'

import OCL from 'openchemlib'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  DESIGN_USER,
  open,
  reload,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

// Harvest lot HL-0934 (SMP-2231): concentration 4.6e12 vg/mL in the design seed.
const HARVEST_LOT = '00000000-0000-4000-8000-000000000340'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('VAL-01 a sample shows a large titre as 4.6 × 10¹², not a row of digits', async ({
  page,
}) => {
  await open(page, `/samples/${HARVEST_LOT}`)
  const main = page.getByRole('main')

  await expect(main.getByText('4.6 × 10¹² vg/mL').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(main.getByText('4.6 × 10¹² vg/mL')).toHaveCount(2)
  expect(await main.innerText()).not.toMatch(/4600000000000|4,600,000,000,000/)

  await main
    .getByText(/^Results/)
    .first()
    .click()
  await expect(
    main.getByRole('row', { name: /Capsid titre/ }).getByText('4.6 × 10¹²'),
  ).toBeVisible({ timeout: 30_000 })
})

interface Ink {
  stroke: [number, number, number]
  nitrogen: [number, number, number]
  bromine: [number, number, number]
  page: [number, number, number]
}

// The drawing's colours as the browser paints them, and the page behind it.
async function structureInk(page: Page): Promise<Ink> {
  const picture = page.getByRole('img', { name: 'Chemical structure' }).first()

  await expect(picture.locator('svg line').first()).toBeAttached({
    timeout: 30_000,
  })

  return picture.evaluate((element) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })!

    const paint = (colour: string): [number, number, number] => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = colour
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data

      return [r, g, b]
    }

    const label = (atom: string) =>
      [...element.querySelectorAll('text')].find(
        (text) => text.textContent === atom,
      )!

    let behind: Element | null = element

    while (
      behind &&
      ['rgba(0, 0, 0, 0)', 'transparent'].includes(
        getComputedStyle(behind).backgroundColor,
      )
    )
      behind = behind.parentElement

    return {
      stroke: paint(getComputedStyle(element.querySelector('line')!).stroke),
      nitrogen: paint(getComputedStyle(label('N')).fill),
      bromine: paint(getComputedStyle(label('Br')).fill),
      page: paint(getComputedStyle(behind ?? document.body).backgroundColor),
    }
  })
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (c: number) => {
    const v = c / 255

    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }

  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function contrast(a: [number, number, number], b: [number, number, number]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`structures in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme })

    test(`VAL-02 a drawn structure reads on the ${scheme} page`, async ({
      page,
    }) => {
      const project = await createProject(page, uniqueName('Structures'))
      const experiment = await createExperiment(
        page,
        project,
        uniqueName('Bromo anilinoquinazoline'),
      )
      const molfile = OCL.Molecule.fromSmiles(
        'Brc1cccc(Nc2ncnc3ccccc23)c1',
      ).toMolfile()

      await withAdminDb((db) =>
        db.query(
          `INSERT INTO api.blocks(id, record_id, type, payload, "order", created_by_user_id)
           SELECT $1, $2, 'structure', $3,
                  COALESCE(MAX("order"), 0) + 1, $4
             FROM api.blocks WHERE record_id = $2`,
          [
            randomUUID(),
            experiment,
            JSON.stringify({ molfile, title: 'QZ-003 3-bromo' }),
            DESIGN_USER,
          ],
        ),
      )
      await reload(page)

      await expect(page.locator('html')).toHaveClass(
        scheme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/,
      )
      const ink = await structureInk(page)

      // Bonds follow the text colour, so they stand out from the page.
      expect(contrast(ink.stroke, ink.page)).toBeGreaterThanOrEqual(7)

      // Atom labels keep their colour and still read on this page.
      expect(contrast(ink.nitrogen, ink.page)).toBeGreaterThanOrEqual(3)
      expect(contrast(ink.bromine, ink.page)).toBeGreaterThanOrEqual(3)
      expect(ink.nitrogen[2]).toBeGreaterThan(ink.nitrogen[0])
      expect(ink.bromine[0]).toBeGreaterThan(ink.bromine[2])
    })
  })
}

test('an experiment’s Summary shows the values its analysis found and where each step stands', async ({
  page,
}) => {
  // A usual laptop width: every column of the steps still fits.
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/experiments/EXP-0142/summary')
  await waitForHydration(page)

  const values = page.getByRole('table', {
    name: 'Step yield and turbidity by filter load',
  })

  await expect(values.getByRole('row', { name: /^B/ })).toContainText('84.9')
  await expect(page.getByRole('link', { name: 'DS-0310' }).last()).toBeVisible()
  await expect(
    page
      .getByRole('table', { name: 'Protocol progress' })
      .getByRole('row', { name: /Decision and review/ }),
  ).toContainText('Not started')
  await expect(
    page
      .getByRole('table', { name: 'Protocol progress' })
      .getByRole('link', { name: 'DS-0310' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^Submit for review/ }),
  ).toHaveCount(1)

  await page.getByRole('link', { name: 'Record decision' }).first().click()
  await expect(page).toHaveURL(/\/data\/results$/)
})

test('an experiment’s Data names its samples and links them', async ({
  page,
}) => {
  await open(page, '/experiments/EXP-0142/data')
  await waitForHydration(page)

  const rows = page.getByRole('table', { name: /DS-0311/ })
  await expect(
    rows.getByRole('link', { name: /^SMP-\d+$/ }).first(),
  ).toBeVisible({ timeout: 30_000 })
  await expect(rows).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/)
})

test('an experiment in review says who sent it in, on its page and its Review tab', async ({
  page,
}) => {
  await open(page, '/experiments/EXP-0131/notebook')
  await waitForHydration(page)

  const line = page.locator('[data-record-state=review]')
  await expect(line).toContainText('Priya S. submitted this version', {
    timeout: 30_000,
  })
  await expect(page.getByText(/read-only while it is in review/)).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Request changes' }),
  ).toBeVisible()

  await open(page, '/experiments/EXP-0131/review/submissions')
  await expect(page.getByRole('table', { name: /ubmissions/ })).toContainText(
    'Priya S.',
  )
  await expect(page.getByText('Unknown user')).toHaveCount(0)

  // The banner asks for a decision, so the buttons are here too.
  for (const name of ['Request changes', 'Approve'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
})
