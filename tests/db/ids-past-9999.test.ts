import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const OWNER = 'ids-owner'
const WS = '00000000-0000-4000-8000-0000000009a1'

let migrator: Client
let owner: Client

beforeAll(async () => {
  let asRole: (role: 'authenticator') => Promise<Client>

  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES ($1, 'Ids Owner', 'ids-owner@sheetbase.test', true)`,
    [OWNER],
  )
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ($1, 'ids-ws', 'Ids') ON CONFLICT (id) DO NOTHING`,
    [WS],
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
    [WS, OWNER],
  )
  owner = await asRole('authenticator')
  await owner.query('SET ROLE authenticated')
  await owner.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: 'authenticated', sub: OWNER, workspace_id: WS }),
  ])
})

afterAll(async () => {
  await owner.end()
  await migrator.end()
})

describe('record IDs', () => {
  it('keep counting past 9,999 instead of repeating', async () => {
    const project = await owner.query<{ id: string }>(
      `SELECT (p).id FROM (SELECT api.create_project('Big lab') p) x`,
    )

    const make = () =>
      owner.query<{ identifier: string }>(
        `SELECT (r).identifier FROM (SELECT api.create_model_record(
           p_project_id => $1, p_kind => 'sample', p_title => 'Tube',
           p_status => 'available', p_tags => ARRAY[]::text[],
           p_properties => '{}'::jsonb, p_custom_fields => '{}'::jsonb) r) x`,
        [project.rows[0].id],
      )

    const first = (await make()).rows[0].identifier
    const prefix = first.replace(/-\d+$/, '')

    // Jump the counter this record used to 9,999.
    const bumped = await migrator.query(
      `UPDATE internal.id_sequences SET last_number = 9999
        WHERE workspace_id = $1 AND last_number = 1 AND kind <> 'display:project'`,
      [WS],
    )

    expect(bumped.rowCount).toBe(1)

    expect((await make()).rows[0].identifier).toBe(`${prefix}-10000`)
    expect((await make()).rows[0].identifier).toBe(`${prefix}-10001`)
  })
})
