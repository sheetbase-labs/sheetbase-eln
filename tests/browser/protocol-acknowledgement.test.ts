import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'

config({ path: ['.env.local', '.env'] })

const PRIYA = '00000000-0000-4000-8000-000000000311'

const ANNA = '00000000-0000-4000-8000-000000000315'
const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const PROTOCOL_IDENTIFIER = 'PRT-006'

let admin: Client
let protocolId: string
let versionId: string
let versionNumber: number

let annaActiveWorkspace: string | null = null
let annaWorkspaceClaimed = false

test.beforeAll(async () => {
  const connectionString = process.env.MIGRATION_DATABASE_URL
  if (!connectionString) throw new Error('MIGRATION_DATABASE_URL is required')
  admin = new Client({ connectionString })
  await admin.connect()

  const protocol = await admin.query<{ id: string }>(
    `select id from api.records where identifier = $1 and kind = 'protocol_template'`,
    [PROTOCOL_IDENTIFIER],
  )
  if (!protocol.rows[0]) {
    throw new Error(
      `${PROTOCOL_IDENTIFIER} is missing: run \`pnpm db:seed:design\` before the browser suite`,
    )
  }
  protocolId = protocol.rows[0].id

  const version = await admin.query<{
    id: string
    version: number
    status: string
  }>(
    `select id, version, status from api.protocol_versions
      where protocol_record_id = $1 order by version desc limit 1`,
    [protocolId],
  )

  expect(version.rows[0]?.status).toMatch(/^(in_review|effective)$/)
  versionId = version.rows[0].id
  versionNumber = version.rows[0].version

  await admin.query(
    `delete from api.protocol_acknowledgements
      where protocol_version_id = $1 and user_id = $2`,
    [versionId, PRIYA],
  )

  const preference = await admin.query<{ active_workspace_id: string | null }>(
    `select active_workspace_id from api.user_preferences where user_id = $1`,
    [ANNA],
  )
  annaActiveWorkspace = preference.rows[0]?.active_workspace_id ?? null
  await admin.query(
    `insert into api.user_preferences(user_id, active_workspace_id) values ($1, $2)
     on conflict (user_id) do update set active_workspace_id = excluded.active_workspace_id`,
    [ANNA, WORKSPACE],
  )
  annaWorkspaceClaimed = true
})

test.afterAll(async () => {
  if (admin && annaWorkspaceClaimed) {
    if (annaActiveWorkspace) {
      await admin.query(
        `update api.user_preferences set active_workspace_id = $2 where user_id = $1`,
        [ANNA, annaActiveWorkspace],
      )
    } else {
      await admin.query(`delete from api.user_preferences where user_id = $1`, [
        ANNA,
      ])
    }
  }
  await admin?.end()
})

test('a member acknowledges the frozen version and the record survives a reload', async ({
  page,
}) => {
  await signInAsDesignUser(page, PRIYA)
  await page.goto(`/protocols/${protocolId}?section=training`)

  const training = page.locator('section').filter({
    has: page.getByRole('heading', { name: `Training on v${versionNumber}` }),
  })
  const acknowledgeButton = training.getByRole('button', {
    name: 'Read and acknowledge',
  })
  await expect(acknowledgeButton).toBeEnabled()
  const priya = training
    .getByRole('row', { name: /^Priya S\./ })
    .and(page.locator('tr:not([data-index])'))
  await expect(priya).toContainText('Required')

  await acknowledgeButton.click()

  await expect(
    training.getByRole('button', { name: 'Acknowledged' }),
  ).toBeDisabled()
  await expect(priya).toContainText('Acknowledged')

  const rows = await admin.query<{
    protocol_version_id: string
    user_id: string
    acknowledged_at: Date
  }>(
    `select protocol_version_id, user_id, acknowledged_at
       from api.protocol_acknowledgements where protocol_version_id = $1 and user_id = $2`,
    [versionId, PRIYA],
  )
  expect(rows.rows).toHaveLength(1)
  expect(rows.rows[0].user_id).toBe(PRIYA)
  expect(rows.rows[0].protocol_version_id).toBe(versionId)
  expect(rows.rows[0].acknowledged_at).toBeInstanceOf(Date)
  const recordedDate = rows.rows[0].acknowledged_at.toLocaleDateString(
    'en-GB',
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  )
  await expect(priya).toContainText(recordedDate)

  await page.reload()
  await expect(
    training.getByRole('button', { name: 'Acknowledged' }),
  ).toBeDisabled()
  await expect(priya).toContainText(recordedDate)
})

test('a viewer is offered no acknowledgement it cannot complete', async ({
  page,
}) => {
  await signInAsDesignUser(page, ANNA)
  await page.goto(`/protocols/${protocolId}?section=training`)

  const training = page.locator('section').filter({
    has: page.getByRole('heading', { name: `Training on v${versionNumber}` }),
  })

  const acknowledgeButton = training.getByRole('button', {
    name: 'Read and acknowledge',
  })
  await expect(acknowledgeButton).toBeDisabled()
  await expect(
    training.getByText(
      'Only a workspace writer can acknowledge a protocol version.',
    ),
  ).toBeVisible()

  await expect(training.getByRole('row', { name: /Anna B\./ })).toContainText(
    'Required',
  )

  const rows = await admin.query(
    `select 1 from api.protocol_acknowledgements
      where protocol_version_id = $1 and user_id = $2`,
    [versionId, ANNA],
  )
  expect(rows.rowCount).toBe(0)
})
