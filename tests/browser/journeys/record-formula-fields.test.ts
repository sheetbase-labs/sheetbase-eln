import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  signInAs,
  withAdminDb,
  waitForHydration,
} from './helpers'

/**
 * A calculated field on a record type works out its value from the other
 * fields, shows it read-only on the record, says why when it cannot, and keeps
 * its value once the record is locked.
 */
test.setTimeout(240_000)

test.use({ viewport: { width: 1280, height: 900 } })

const field = (name: string, order: number, extra: object = {}) => ({
  id: randomUUID(),
  field_name: name,
  label: name,
  logical_type: 'decimal',
  nullable: true,
  display_order: order,
  lifecycle: 'active',
  cardinality: 'one',
  validation: {},
  options: [],
  ...extra,
})

async function asOwner<T>(
  userId: string,
  workspaceId: string,
  work: (db: Client) => Promise<T>,
): Promise<T> {
  const db = new Client({ connectionString: process.env.DATABASE_URL })

  await db.connect()

  try {
    await db.query('SET ROLE authenticated')
    await db.query(`SELECT set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({
        role: 'authenticated',
        sub: userId,
        workspace_id: workspaceId,
      }),
    ])

    return await work(db)
  } finally {
    await db.end()
  }
}

async function storedFields(recordId: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query(
      `select custom_fields from api.records where id = $1`,
      [recordId],
    )

    return rows[0]?.custom_fields as Record<string, unknown>
  })
}

test('FORM-01 a calculated field is worked out, read-only, explains itself and survives locking', async ({
  page,
}) => {
  const user = await createUser('Formula Fay')
  const workspaceId = await createWorkspace(user, 'Fay Labs', { setUp: true })
  const projectId = randomUUID()

  await withAdminDb((db) =>
    db.query(
      `insert into api.projects(id, workspace_id, key, title, lead_user_id)
       values ($1, $2, 'fm', 'Formula project', $3)`,
      [projectId, workspaceId, user.id],
    ),
  )

  await asOwner(user.id, workspaceId, (db) =>
    db.query(`select * from api.create_workspace_model($1,$2,$3,$4,$5)`, [
      workspaceId,
      'culture',
      'Culture',
      'CU',
      null,
    ]),
  )

  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.record_model_versions(workspace_id, model_id, version, revision, lifecycle, definition, published_at)
       select m.workspace_id, m.id, 1, 1, 'published', $3::jsonb, now()
         from api.record_models m where m.workspace_id = $1 and m.key = $2`,
      [
        workspaceId,
        'culture',
        JSON.stringify({
          fields: [
            field('cells', 1),
            field('wells', 2),
            field('per_well', 3, {
              validation: { formula: '=[cells]/[wells]' },
            }),
          ],
        }),
      ],
    )
    await db.query(
      `update api.record_models set lifecycle = 'published' where workspace_id = $1 and key = 'culture'`,
      [workspaceId],
    )
  })

  const recordId = await asOwner(user.id, workspaceId, async (db) => {
    const { rows } = await db.query(
      `select * from api.create_model_record($1,'culture','Culture A','available','{}'::text[],'{}'::jsonb,$2::jsonb)`,
      [projectId, JSON.stringify({ cells: 10, wells: 4 })],
    )

    return String(rows[0].id)
  })

  await signInAs(page, user)
  await page.goto(`/records/${recordId}`)
  await waitForHydration(page)

  // 1. The value is worked out when the record opens, and stored with it.
  const calculated = page.locator('[data-record-page]').getByText('2.5')

  await expect(calculated.first()).toBeVisible({ timeout: 60_000 })
  await expect
    .poll(async () => (await storedFields(recordId)).per_well)
    .toBe(2.5)

  // 2. It is not something to type: the edit dialog has no box for it.
  await page.getByRole('button', { name: /^edit/i }).first().click()
  await expect(page.getByLabel('cells')).toBeVisible()
  await expect(page.getByLabel('per_well')).toHaveCount(0)

  // 3. A change to an input is followed by the value.
  await page.getByLabel('wells').fill('5')
  await page.getByRole('button', { name: /^save/i }).click()
  await expect(
    page.locator('[data-record-page]').getByText('2', { exact: true }).first(),
  ).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => (await storedFields(recordId)).per_well).toBe(2)

  // 4. A blank input leaves it blank and says what it waits for.
  await page.getByRole('button', { name: /^edit/i }).first().click()
  await page.getByLabel('wells').fill('')
  await page.getByRole('button', { name: /^save/i }).click()
  await expect(page.getByText(/waiting for wells/i).first()).toBeVisible({
    timeout: 60_000,
  })
  await expect
    .poll(async () => (await storedFields(recordId)).per_well ?? null)
    .toBeNull()

  // 5. A sum that cannot be done says why.
  await page.getByRole('button', { name: /^edit/i }).first().click()
  await page.getByLabel('wells').fill('0')
  await page.getByRole('button', { name: /^save/i }).click()
  await expect(page.getByText(/divides by zero/i).first()).toBeVisible({
    timeout: 60_000,
  })

  // 6. Back to a good value, then lock the record: the value is kept.
  await page.getByRole('button', { name: /^edit/i }).first().click()
  await page.getByLabel('wells').fill('4')
  await page.getByRole('button', { name: /^save/i }).click()
  await expect
    .poll(async () => (await storedFields(recordId)).per_well, {
      timeout: 60_000,
    })
    .toBe(2.5)

  await withAdminDb(async (db) => {
    const envelope = await db.query(
      `select internal.build_revision_envelope($1) as e`,
      [recordId],
    )

    const canonical = JSON.stringify(envelope.rows[0].e)

    const digest = await db.query(
      `select internal.revision_integrity_digest($1::jsonb) as d`,
      [canonical],
    )

    const revision = await db.query(
      `insert into api.revisions(record_id, workspace_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, canonical_snapshot, reason, created_by_user_id, integrity_digest)
       values ($1, $2, 1, 1, '{}'::jsonb, '[]'::jsonb, $3::jsonb, 'submit', $4, $5) returning id`,
      [recordId, workspaceId, canonical, user.id, digest.rows[0].d],
    )

    await db.query(
      `update api.records set locked_at = now(), locked_by_revision_id = $2 where id = $1`,
      [recordId, revision.rows[0].id],
    )
  })

  await page.goto(`/records/${recordId}`)
  await waitForHydration(page)
  await expect(
    page.locator('[data-record-page]').getByText('2.5').first(),
  ).toBeVisible({ timeout: 60_000 })
  expect((await storedFields(recordId)).per_well).toBe(2.5)
})

test('FORM-02 a field is made calculated on the Edit fields screen', async ({
  page,
}) => {
  const user = await createUser('Formula Gus')
  const workspaceId = await createWorkspace(user, 'Gus Labs', { setUp: true })

  await asOwner(user.id, workspaceId, (db) =>
    db.query(`select * from api.create_workspace_model($1,$2,$3,$4,$5)`, [
      workspaceId,
      'culture',
      'Culture',
      'CU',
      null,
    ]),
  )
  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.record_model_versions(workspace_id, model_id, version, revision, lifecycle, definition, published_at)
       select m.workspace_id, m.id, 1, 1, 'published', $3::jsonb, now()
         from api.record_models m where m.workspace_id = $1 and m.key = $2`,
      [
        workspaceId,
        'culture',
        JSON.stringify({
          fields: [field('cells', 1), field('wells', 2), field('per_well', 3)],
        }),
      ],
    )
    await db.query(
      `update api.record_models set lifecycle = 'published' where workspace_id = $1 and key = 'culture'`,
      [workspaceId],
    )
  })

  await signInAs(page, user)
  await page.goto('/models/culture/edit')
  await waitForHydration(page)
  await page.getByLabel('Reason for draft').fill('Add cells per well')
  await page.getByRole('button', { name: 'Start draft v2' }).click()

  await page.getByRole('row', { name: /per_well/ }).click()

  const calculated = page
    .getByLabel('Calculated from a formula')
    .locator('visible=true')

  if (!(await calculated.isVisible()))
    await page.getByRole('button', { name: 'Field editor' }).click()
  await calculated.check()
  await page
    .getByLabel('Formula', { exact: true })
    .locator('visible=true')
    .fill('=[cells]/[wells]')

  await expect(page.getByLabel('Minimum').locator('visible=true')).toHaveCount(
    0,
  )

  await expect
    .poll(
      async () =>
        withAdminDb(async (db) => {
          const { rows } = await db.query(
            `select definition from api.record_model_versions
              where lifecycle = 'draft' and workspace_id = $1`,
            [workspaceId],
          )

          const fields = rows[0]?.definition?.fields ?? []

          return fields.find(
            (item: { field_name: string }) => item.field_name === 'per_well',
          )?.validation?.formula
        }),
      { timeout: 30_000 },
    )
    .toBe('=[cells]/[wells]')
})
