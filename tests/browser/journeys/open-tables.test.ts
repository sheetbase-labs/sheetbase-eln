import { expect, test } from 'playwright/test'

import { open, signIn, withAdminDb } from './helpers'

test.setTimeout(240_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

// Runs on the production build, which is where the Parquet engine once could
// not find its wasm file and every table failed to write.
test('a steward switches open tables on and the built app writes them', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/settings/workspace/open-data')

  await page.getByLabel('Write open tables').click()

  await expect
    .poll(
      () =>
        withAdminDb(
          async (db) =>
            (
              await db.query<{ ready: string; failed: string }>(
                `select count(*) filter (where status = 'ready')::text as ready,
                        count(*) filter (where status = 'failed')::text as failed
                   from api.lake_tables where workspace_id = $1`,
                [WORKSPACE],
              )
            ).rows[0],
        ),
      { timeout: 180_000, intervals: [5_000] },
    )
    .toMatchObject({ failed: '0', ready: expect.stringMatching(/^[1-9]/) })

  // A written table has Iceberg metadata a reader can follow. A table is
  // marked ready when its data is written; the metadata is published a moment
  // later, so wait for it rather than reading once.
  await expect
    .poll(
      async () =>
        Number(
          await withAdminDb(
            async (db) =>
              (
                await db.query<{ n: string }>(
                  `select count(*)::text as n from api.lake_tables
                    where workspace_id = $1 and status = 'ready' and iceberg_metadata is not null`,
                  [WORKSPACE],
                )
              ).rows[0].n,
          ),
        ),
      { timeout: 60_000, intervals: [2_000] },
    )
    .toBeGreaterThan(0)

  await open(page, '/settings/workspace/open-data')
  await expect(page.getByText('No tables yet')).toBeHidden()

  // Leave the shared workspace as it was found.
  await page.getByLabel('Write open tables').click()
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query<{ enabled: boolean }>(
              `select coalesce((integration_settings->'lake'->>'enabled')::boolean, false) as enabled
                 from api.workspace_settings where workspace_id = $1`,
              [WORKSPACE],
            )
          ).rows[0]?.enabled,
      ),
    )
    .toBe(false)
})
