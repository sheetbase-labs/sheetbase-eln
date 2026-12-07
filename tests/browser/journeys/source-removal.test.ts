import { expect, test } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('an approved parser version is retired and keeps its approval', async ({
  page,
}) => {
  const name = uniqueName('Old reader')

  const versionId = await withAdminDb(async (db) => {
    const parser = await db.query<{ id: string }>(
      `insert into api.parsers(workspace_id, key, name, format)
       values ($1, $2, $3, 'csv') returning id`,
      [WORKSPACE, name.toLowerCase().replace(/\W+/g, '-'), name],
    )

    const version = await db.query<{ id: string }>(
      `insert into api.parser_versions(workspace_id, parser_id, version, status, signature, approved_at)
       values ($1, $2, 1, 'approved', '{"requiredHeaders":["a"]}'::jsonb, now()) returning id`,
      [WORKSPACE, parser.rows[0].id],
    )

    return version.rows[0].id
  })

  await open(page, '/settings/lab/instruments')
  await page.getByRole('row', { name }).first().click()
  await page.getByRole('button', { name: 'Retire version' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Retire version' })
    .click()
  await expect(page.getByText('Parser version retired.')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Retire version' }),
  ).toHaveCount(0)

  const stored = await withAdminDb((db) =>
    db.query<{ status: string; approved_at: string | null }>(
      `select status, approved_at from api.parser_versions where id = $1`,
      [versionId],
    ),
  )

  expect(stored.rows[0].status).toBe('retired')
  expect(stored.rows[0].approved_at).not.toBeNull()
})

test('a parser nobody imported with is deleted, and a built-in one is refused', async ({
  page,
}) => {
  const name = uniqueName('Scratch reader')

  const parserId = await withAdminDb(async (db) => {
    const parser = await db.query<{ id: string }>(
      `insert into api.parsers(workspace_id, key, name, format)
       values ($1, $2, $3, 'csv') returning id`,
      [WORKSPACE, name.toLowerCase().replace(/\W+/g, '-'), name],
    )

    await db.query(
      `insert into api.parser_versions(workspace_id, parser_id, version, status, signature)
       values ($1, $2, 1, 'draft', '{"requiredHeaders":["a"]}'::jsonb)`,
      [WORKSPACE, parser.rows[0].id],
    )

    return parser.rows[0].id
  })

  await withAdminDb((db) =>
    db.query(`select internal.seed_builtin_parsers($1)`, [WORKSPACE]),
  )

  await open(page, '/settings/lab/instruments')
  await page.getByRole('row', { name }).first().click()
  await page.getByRole('button', { name: 'Delete parser' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete parser' })
    .click()
  await expect(page.getByText('Parser deleted.')).toBeVisible()
  await expect(page.getByRole('row', { name })).toHaveCount(0)

  const gone = await withAdminDb((db) =>
    db.query(`select 1 from api.parsers where id = $1`, [parserId]),
  )

  expect(gone.rowCount).toBe(0)

  await page
    .getByRole('row', { name: /Delimited text/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Delete parser' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete parser' })
    .click()
  await expect(
    page.getByText(/built-in reader cannot be deleted/i),
  ).toBeVisible()

  const kept = await withAdminDb((db) =>
    db.query(
      `select 1 from api.parsers where workspace_id = $1 and key = 'sheetbase.delimited'`,
      [WORKSPACE],
    ),
  )

  expect(kept.rowCount).toBe(1)
})

test('a connector is archived, then deleted', async ({ page }) => {
  const name = uniqueName('Old connector')

  const connectorId = await withAdminDb(async (db) => {
    const made = await db.query<{ id: string }>(
      `insert into api.connectors(workspace_id, key, name, connector_type, direction)
       values ($1, $2, $3, 'custom', 'inbound') returning id`,
      [WORKSPACE, `old-${Date.now().toString(36)}`, name],
    )

    return made.rows[0].id
  })

  await open(page, `/settings/workspace/integrations/${connectorId}`)
  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Archive', exact: true })
    .click()
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0)

  const archived = await withAdminDb((db) =>
    db.query<{ status: string }>(
      `select status from api.connectors where id = $1`,
      [connectorId],
    ),
  )

  expect(archived.rows[0].status).toBe('archived')

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(page).toHaveURL(/\/settings\/workspace\/integrations$/)

  const gone = await withAdminDb((db) =>
    db.query(`select 1 from api.connectors where id = $1`, [connectorId]),
  )

  expect(gone.rowCount).toBe(0)
})
