import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS_A = '00000000-0000-4000-8000-00000000310a'
const WS_B = '00000000-0000-4000-8000-00000000310b'
const PROJ_A = '00000000-0000-4000-8000-00000000331a'
const PROJ_B = '00000000-0000-4000-8000-00000000331b'
const OWNER_A = 'qty001-owner-a'
const MEMBER_A = 'qty001-member-a'
const OWNER_B = 'qty001-owner-b'
const ALLOWED_EXP = '00000000-0000-4000-8000-0000000033aa'
const OTHER_EXP = '00000000-0000-4000-8000-0000000033ab'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

function claims(userId: string, workspaceId: string): string {
  return JSON.stringify({
    sub: userId,
    workspace_id: workspaceId,
    role: 'authenticated',
  })
}

async function asAuthenticated(
  userId: string,
  workspaceId: string,
): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    claims(userId, workspaceId),
  ])
  return client
}

async function createSample(
  client: Client,
  project: string,
  title: string,
  properties: Record<string, unknown> = {},
): Promise<Record<string, any>> {
  const { rows } = await client.query(
    `SELECT * FROM api.create_record($1::uuid, 'sample', $2, 'available', ARRAY[]::text[], $3::jsonb)`,
    [project, title, JSON.stringify(properties)],
  )
  return rows[0]
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES
      ('${OWNER_A}', 'QTY001 Owner A', 'qty001-owner-a@sheetbase.test', true),
      ('${MEMBER_A}', 'QTY001 Member A', 'qty001-member-a@sheetbase.test', true),
      ('${OWNER_B}', 'QTY001 Owner B', 'qty001-owner-b@sheetbase.test', true);
     INSERT INTO api.workspaces (id, slug, name) VALUES
      ('${WS_A}', 'qty001-a', 'QTY001 A'),
      ('${WS_B}', 'qty001-b', 'QTY001 B');
     INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS_A}', '${OWNER_A}', 'owner'),
      ('${WS_A}', '${MEMBER_A}', 'member'),
      ('${WS_B}', '${OWNER_B}', 'owner');
     INSERT INTO api.projects (id, workspace_id, key, title, lead_user_id) VALUES
      ('${PROJ_A}', '${WS_A}', 'lab-a', 'LAB A', '${OWNER_A}'),
      ('${PROJ_B}', '${WS_B}', 'lab-b', 'LAB B', '${OWNER_B}')`,
  )
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

describe('QTY-01 a quantity cannot start below zero', () => {
  it('refuses a negative quantity when a sample is created', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)

    await expect(
      createSample(owner, PROJ_A, 'Negative', {
        quantity: -5,
        quantityUnit: 'mL',
      }),
    ).rejects.toThrow(/quantity must not be below zero/)
  })

  it('refuses it through register_samples too', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)

    await expect(
      owner.query(`SELECT * FROM api.register_samples($1::uuid, $2::jsonb)`, [
        PROJ_A,
        JSON.stringify([
          { title: 'Negative', quantity: -1, quantityUnit: 'mL' },
        ]),
      ]),
    ).rejects.toThrow(/quantity must not be below zero/)
  })

  it('refuses a negative low-stock level', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)

    await expect(
      createSample(owner, PROJ_A, 'Low', { lowStockThreshold: -2 }),
    ).rejects.toThrow(/lowStockThreshold must not be below zero/)
  })

  it('accepts zero and positive amounts, and refuses an edit to a negative one', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const zero = await createSample(owner, PROJ_A, 'Zero', { quantity: 0 })

    await createSample(owner, PROJ_A, 'Some', {
      quantity: 2.5,
      quantityUnit: 'mL',
    })

    await expect(
      migrator.query(
        `UPDATE api.records SET properties = properties || '{"quantity": -3}'::jsonb WHERE id = $1`,
        [zero.id],
      ),
    ).rejects.toThrow(/quantity must not be below zero/)
  })

  it('leaves a sample that already holds a negative amount openable and correctable', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const sample = await createSample(owner, PROJ_A, 'Old negative', {
      quantity: 1,
    })

    // A row saved before the rule existed.
    await migrator.query(
      'ALTER TABLE api.records DISABLE TRIGGER records_guard_quantities',
    )
    await migrator.query(
      `UPDATE api.records SET properties = properties || '{"quantity": -5}'::jsonb WHERE id = $1`,
      [sample.id],
    )
    await migrator.query(
      'ALTER TABLE api.records ENABLE TRIGGER records_guard_quantities',
    )

    // Other edits to it still work while the amount is untouched.
    await migrator.query(
      `UPDATE api.records SET properties = properties || '{"barcode": "B-1"}'::jsonb WHERE id = $1`,
      [sample.id],
    )

    // And it can be corrected to a real amount.
    await migrator.query(
      `UPDATE api.records SET properties = properties || '{"quantity": 5}'::jsonb WHERE id = $1`,
      [sample.id],
    )

    const { rows } = await migrator.query(
      `SELECT properties FROM api.records WHERE id = $1`,
      [sample.id],
    )

    expect(Number(rows[0].properties.quantity)).toBe(5)
  })
})
