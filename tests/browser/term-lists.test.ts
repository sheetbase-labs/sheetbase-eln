import { randomUUID } from 'node:crypto'

import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

async function rows<T>(sql: string, params: unknown[]): Promise<T[]> {
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    // SAFETY: each caller names the columns its own query selects.
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

test.use({ viewport: { width: 1600, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER)
})

test('a shared list is made, given terms with a public term, and read back as field meaning', async ({
  page,
}) => {
  const code = randomUUID().slice(0, 6).replace(/\d/g, 'x')
  const name = `Species ${code}`
  const key = `species-${code}`

  const list = () =>
    rows<{ id: string; label: string; lifecycle: string }>(
      'select id, label, lifecycle from api.term_lists where key = $1',
      [key],
    )

  const terms = () =>
    rows<{
      key: string
      label: string
      ontology: string | null
      iri: string | null
      lifecycle: string
    }>(
      `select t.key, t.label, t.ontology, t.iri, t.lifecycle
         from api.term_list_terms t join api.term_lists l on l.id = t.term_list_id
        where l.key = $1 order by t.display_order, t.key`,
      [key],
    )

  await page.goto('/settings/lab/term-lists')
  await waitForHydration(page)

  // 1. Make the list.
  await page.getByRole('button', { name: 'New list' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  await expect(page.getByRole('textbox', { name: 'Key' })).toHaveValue(key)
  await page.getByRole('button', { name: 'Save list' }).click()
  await expect.poll(async () => (await list()).length).toBe(1)
  expect((await list())[0]?.label).toBe(name)

  // 2. Add a term that carries a public term.
  await page.getByRole('button', { name: 'New term' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mouse')
  await page.getByRole('textbox', { name: 'Source' }).fill('ncbitaxon')

  await page
    .getByRole('textbox', { name: 'Web address' })
    .fill('http://purl.obolibrary.org/obo/NCBITaxon_10090')

  await page.getByRole('textbox', { name: 'Name there' }).fill('Mus musculus')
  await page.getByRole('button', { name: 'Save term' }).click()

  await expect
    .poll(async () => (await terms()).map((term) => term.key))
    .toEqual(['mouse'])

  const mouse = (await terms())[0]
  expect(mouse.ontology).toBe('ncbitaxon')
  expect(mouse.iri).toBe('http://purl.obolibrary.org/obo/NCBITaxon_10090')

  // 3. A second term with no public term, then retire the first.
  await page.getByRole('button', { name: 'New term' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Rat')
  await page.getByRole('button', { name: 'Save term' }).click()

  await expect
    .poll(async () => (await terms()).map((term) => term.key))
    .toEqual(['mouse', 'rat'])

  await page.getByRole('row', { name: /Rat/ }).click()
  await page.getByRole('button', { name: 'Retire term' }).click()

  await expect
    .poll(
      async () => (await terms()).find((term) => term.key === 'rat')?.lifecycle,
    )
    .toBe('retired')

  // 4. The table shows what was stored.
  await expect(
    page.getByRole('row', { name: /Mouse.*Mus musculus/ }),
  ).toBeVisible()
  await expect(page.getByRole('row', { name: /Rat.*Retired/ })).toBeVisible()
})
