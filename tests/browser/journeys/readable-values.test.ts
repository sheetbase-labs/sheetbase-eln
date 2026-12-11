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
