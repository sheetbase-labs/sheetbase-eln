import { expect, test } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(90_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('GAP-24 a lab adds a unit, edits its factor, and deletes it', async ({
  page,
}) => {
  const symbol = uniqueName('vial').toLowerCase().replaceAll(' ', '-')

  const units = async () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{
            dimension: string
            factor: string
            aliases: string[]
          }>(
            `select dimension, factor::text, aliases from api.workspace_units
              where workspace_id = $1 and symbol = $2`,
            [WORKSPACE, symbol],
          )
        ).rows,
    )

  await open(page, '/settings/lab/units')
  await page.getByRole('button', { name: 'New unit' }).click()
  const panel = page.getByRole('complementary', { name: 'Unit details' })
  await panel.getByLabel('Symbol').fill(symbol)
  await panel.getByLabel('Kind').fill('count')
  await panel.getByLabel('Factor').fill('1')
  await panel.getByLabel('Other spellings').fill('vials')
  await panel.getByRole('button', { name: 'Save unit' }).click()
  await expect
    .poll(units)
    .toEqual([{ dimension: 'count', factor: '1', aliases: ['vials'] }])

  // It is in the list.
  await expect(
    page.getByLabel('Units your lab added').getByText(symbol),
  ).toBeVisible()

  await panel.getByLabel('Factor').fill('12')
  await panel.getByRole('button', { name: 'Save unit' }).click()
  await expect
    .poll(units)
    .toEqual([{ dimension: 'count', factor: '12', aliases: ['vials'] }])

  await panel.getByRole('button', { name: 'Delete unit' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete unit' })
    .click()
  await expect.poll(units).toEqual([])
})

test('GAP-25 a lab adds a kind of storage unit, uses it, renames it, and removes it once unused', async ({
  page,
}) => {
  const label = uniqueName('Vapour tank')
  const renamed = `${label} B`
  const code = uniqueName('U').slice(0, 20)

  const types = async () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{ key: string; label: string }>(
            `select key, label from api.storage_unit_types
              where workspace_id = $1 and label like $2`,
            [WORKSPACE, `${label}%`],
          )
        ).rows,
    )

  const room = await withAdminDb(async (db) => {
    const site = (
      await db.query<{ id: string }>(
        `insert into api.storage_sites(workspace_id,name,code) values ($1,$2,$3) returning id`,
        [WORKSPACE, uniqueName('Site'), uniqueName('S').slice(0, 20)],
      )
    ).rows[0]

    return (
      await db.query<{ id: string; name: string }>(
        `insert into api.storage_rooms(workspace_id,site_id,name,code) values ($1,$2,$3,$4) returning id, name`,
        [WORKSPACE, site.id, uniqueName('Room'), uniqueName('R').slice(0, 20)],
      )
    ).rows[0]
  })

  await open(page, '/settings/lab/storage')
  await page.getByRole('button', { name: 'Unit types' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('New type').fill(label)
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect
    .poll(async () => (await types()).map((r) => r.label))
    .toEqual([label])
  const [{ key }] = await types()

  await dialog.getByLabel(`Name of ${label}`).fill(renamed)
  await dialog.getByLabel(`Name of ${label}`).press('Enter')
  await expect
    .poll(async () => (await types()).map((r) => r.label))
    .toEqual([renamed])
  await dialog.getByRole('button', { name: 'Done' }).click()

  // A storage unit takes the new type from the Add dialog.
  await open(page, '/settings/lab/storage')
  await page.getByRole('treeitem', { name: new RegExp(room.name) }).click()
  await page.getByRole('button', { name: /Add .*unit/i }).click()
  const add = page.getByRole('dialog')
  await add.getByLabel('Name').fill('Tank 1')
  await add.getByLabel('Code').fill(code)
  await add.getByLabel('Type').selectOption({ label: renamed })
  await add
    .getByRole('button', { name: /^Add|^Create|^Save/ })
    .last()
    .click()
  await expect
    .poll(async () =>
      withAdminDb(async (db) =>
        (
          await db.query<{ unit_type: string }>(
            `select unit_type from api.storage_units where workspace_id = $1 and code = $2`,
            [WORKSPACE, code],
          )
        ).rows.map((r) => r.unit_type),
      ),
    )
    .toEqual([key])

  // While a unit has the type it can't be removed, and the reason shows.
  await page.getByRole('button', { name: 'Unit types' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: `Delete ${renamed}` })
    .click()
  await expect(page.getByRole('alert')).toContainText(/storage units use/)
  expect(await types()).toHaveLength(1)

  await withAdminDb((db) =>
    db.query(
      `delete from api.storage_units where workspace_id = $1 and code = $2`,
      [WORKSPACE, code],
    ),
  )
  await page
    .getByRole('dialog')
    .getByRole('button', { name: `Delete ${renamed}` })
    .click()
  await expect.poll(types).toEqual([])
})
