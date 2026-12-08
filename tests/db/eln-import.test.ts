import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { expectDenied, prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-00000000c911'
const WRITER = 'ei-writer'
const VIEWER = 'ei-viewer'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function as(userId: string, workspaceId = WS): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({
      sub: userId,
      workspace_id: workspaceId,
      role: 'authenticated',
    }),
  ])

  return client
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())

  for (const id of [WRITER, VIEWER]) {
    await migrator.query(
      `INSERT INTO internal."user" (id, name, email, "emailVerified")
       VALUES ($1, $1, $1 || '@ei.test', true)`,
      [id],
    )
  }
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'ei-ws', 'EI workspace')`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${WRITER}', 'member'), ('${WS}', '${VIEWER}', 'viewer')`,
  )
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator.end()
})

describe('record_eln_import', () => {
  it('sends eln.imported for experiments that exist in the project', async () => {
    const writer = await as(WRITER)

    const project = await writer.query(
      `SELECT (api.create_project('Move-in')).id AS id`,
    )

    const projectId: string = project.rows[0].id

    const made = await writer.query(
      `SELECT api.create_record_with_blocks($1, 'experiment', 'Imported run', 'draft', ARRAY['gel'], '[]'::jsonb, '{}'::jsonb) AS r`,
      [projectId],
    )

    const experimentId: string = made.rows[0].r.record.id

    const { rows } = await writer.query(
      `SELECT api.record_eln_import($1, ARRAY[$2]::uuid[], 3, 1) AS r`,
      [projectId, experimentId],
    )

    expect(rows[0].r).toMatchObject({ experiments: 1, files: 3 })

    const events = await migrator.query(
      `SELECT payload, project_id FROM api.change_events
        WHERE workspace_id = $1 AND entity_type = 'eln_import'`,
      [WS],
    )

    expect(events.rows).toHaveLength(1)
    expect(events.rows[0].project_id).toBe(projectId)
    expect(events.rows[0].payload).toMatchObject({
      experiments: 1,
      files: 3,
      warnings: 1,
      experimentIds: [experimentId],
    })
  })

  it('refuses a viewer, an empty list and experiments from elsewhere', async () => {
    const writer = await as(WRITER)

    const project = await writer.query(
      `SELECT (api.create_project('Other')).id AS id`,
    )

    const projectId: string = project.rows[0].id

    await expectDenied(
      writer.query(`SELECT api.record_eln_import($1, ARRAY[]::uuid[])`, [
        projectId,
      ]),
      'SB034',
    )

    await expectDenied(
      writer.query(
        `SELECT api.record_eln_import($1, ARRAY[gen_random_uuid()])`,
        [projectId],
      ),
      'SB034',
    )

    const viewer = await as(VIEWER)

    await expectDenied(
      viewer.query(
        `SELECT api.record_eln_import($1, ARRAY[gen_random_uuid()])`,
        [projectId],
      ),
      '42501',
    )
  })
})
