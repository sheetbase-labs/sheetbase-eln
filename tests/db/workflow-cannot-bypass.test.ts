/**
 * A lab's own workflow cannot be used to skip a review or a signature.
 *
 * A regulated lab gives experiments a custom workflow that needs review and a
 * signature. Every way of changing a status is tried by someone who may edit
 * the record: the move function, the experiment function, the template
 * function, a direct write to the table (what the data API exposes), a report
 * update, and a token. Each one is refused for the statuses only a review, an
 * approval or a signature may set, and for a done status the workflow reaches
 * only through review. The review itself still moves the record into those
 * statuses, in the lab's words, and a signed record stays signed.
 *
 * @requirement VAL-WFL-01
 */
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  ensureSessions,
  grantProjectAccess,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-0000007d0001'
const PROJECT = '00000000-0000-4000-8000-0000007d0003'
const OWNER = 'nb-owner'
const AUTHOR = 'nb-author'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId = AUTHOR) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, WS)

  return client
}

async function token(userId = AUTHOR) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE api_client')
  await setActorJwt(client, userId, WS, {
    role: 'api_client',
    credential_id: '00000000-0000-4000-8000-0000007d00c1',
    scopes: ['schema:write', 'lab:read'],
  })

  return client
}

type Status = [string, string, string, boolean?, string?]

/** A regulated lab's workflow in its own words: review, an approval, then a signature. */
const REGULATED: Status[] = [
  ['todo', 'To do', 'not_started', true],
  ['doing', 'Doing', 'active'],
  ['changes', 'Needs changes', 'active', false, 'return'],
  ['checking', 'Checking', 'in_review', false, 'review'],
  ['qa_ok', 'QA approved', 'done', false, 'approval'],
  ['signed_off', 'Signed off', 'done', false, 'signature'],
  ['dropped', 'Dropped', 'cancelled'],
]

const GUARDED = ['changes', 'checking', 'qa_ok', 'signed_off']

async function defineWorkflow(kind: string, statuses: Status[]) {
  await migrator.query(
    `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
    [WS],
  )

  const { rows } = await migrator.query<{ id: string }>(
    `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, needs_signature, reason_when_backwards)
     VALUES ($1, $2, true, true, false) RETURNING id`,
    [WS, kind],
  )

  for (const [i, [key, label, category, initial, setBy]] of statuses.entries())
    await migrator.query(
      `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position, is_initial, set_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        WS,
        rows[0].id,
        key,
        label,
        category,
        i,
        initial ?? false,
        setBy ?? null,
      ],
    )
}

async function newRecord(kind: string, status: string) {
  const id = crypto.randomUUID()

  await migrator.query(
    `INSERT INTO api.records(id, workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, 'A record', $6, $7)`,
    [id, WS, PROJECT, kind, `NB-${id}`, status, AUTHOR],
  )

  return id
}

async function snapshot(id: string) {
  const { rows } = await migrator.query<{
    status: string
    metadata_version: number
  }>(`SELECT status, metadata_version FROM api.records WHERE id = $1`, [id])

  return { status: rows[0].status, version: Number(rows[0].metadata_version) }
}

const refused = (promise: Promise<unknown>) =>
  expect(promise).rejects.toMatchObject({ code: 'SB116' })

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'Owner', 'nb-owner@test.invalid', true),
      ('${AUTHOR}', 'Author', 'nb-author@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES ('${WS}', 'nb-ws', 'No bypass');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'), ('${WS}', '${AUTHOR}', 'scientist');
    INSERT INTO api.projects(id, workspace_id, key, title, lead_user_id) VALUES ('${PROJECT}', '${WS}', 'NBP', 'No bypass', '${OWNER}');
    INSERT INTO api.workspace_settings(workspace_id, regulated_lab, created_by_user_id) VALUES ('${WS}', true, '${OWNER}');
    INSERT INTO internal.review_workflow_definitions (definition_key, version, definition)
      VALUES ('default-review', 1, '{"steps":[]}'::jsonb) ON CONFLICT DO NOTHING;
  `)
  await ensureSessions(migrator, [OWNER, AUTHOR])

  for (const userId of [OWNER, AUTHOR])
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: PROJECT,
      userId,
      canView: true,
      canEdit: true,
      canReview: userId === OWNER,
    })
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end()
})

describe('a regulated lab’s own workflow keeps its review and signature', () => {
  it('refuses every status the review, an approval or a signature sets, by every route', async () => {
    await defineWorkflow('experiment', REGULATED)

    const id = await newRecord('experiment', 'doing')
    const person = await actor()

    for (const to of GUARDED) {
      const { version } = await snapshot(id)

      // The move function.
      await refused(
        person.query('SELECT api.move_record($1, $2, $3, $4)', [
          id,
          to,
          version,
          'why',
        ]),
      )
      // The experiment function.
      await refused(
        person.query('SELECT api.set_experiment_status($1, $2, $3, $4)', [
          id,
          version,
          to,
          'why',
        ]),
      )
      // The template function.
      await refused(
        person.query('SELECT api.transition_record_status($1, $2, $3)', [
          id,
          to,
          version,
        ]),
      )
      // A direct write to the table, as the data API does it.
      await refused(
        person.query(`UPDATE api.records SET status = $2 WHERE id = $1`, [
          id,
          to,
        ]),
      )
    }

    expect((await snapshot(id)).status).toBe('doing')
  })

  it('refuses a done status that is not named in the workflow too', async () => {
    await defineWorkflow('experiment', REGULATED)

    const id = await newRecord('experiment', 'doing')
    const person = await actor()

    for (const word of ['approved', 'completed', 'done'])
      await refused(
        person.query(`UPDATE api.records SET status = $2 WHERE id = $1`, [
          id,
          word,
        ]),
      )

    expect((await snapshot(id)).status).toBe('doing')
  })

  it('refuses a token the same way, and a token cannot write the table around it', async () => {
    await defineWorkflow('experiment', REGULATED)

    const id = await newRecord('experiment', 'doing')
    const api = await token()

    for (const to of GUARDED) {
      const { version } = await snapshot(id)

      await refused(
        api.query('SELECT api.move_record($1, $2, $3, $4)', [
          id,
          to,
          version,
          'why',
        ]),
      )
      await refused(
        api.query(`UPDATE api.records SET status = $2 WHERE id = $1`, [id, to]),
      )
    }

    expect((await snapshot(id)).status).toBe('doing')
  })

  it('refuses a report’s status in the same way', async () => {
    await defineWorkflow('report', REGULATED)

    const person = await actor()

    const { rows } = await person.query<{ id: string; record_id: string }>(
      `SELECT id, record_id FROM api.create_report_definition($1, 'A report', null, $2)`,
      [WS, PROJECT],
    )

    for (const to of GUARDED)
      await refused(
        person.query(
          `SELECT * FROM api.update_report_definition($1, $2, null, null, $3, null, null)`,
          [WS, rows[0].id, to],
        ),
      )

    expect((await snapshot(rows[0].record_id)).status).toBe('todo')
  })

  it('still lets the author move work around inside the workflow', async () => {
    await defineWorkflow('experiment', REGULATED)

    const id = await newRecord('experiment', 'todo')
    const person = await actor()

    await person.query(
      `UPDATE api.records SET status = 'doing' WHERE id = $1`,
      [id],
    )
    expect((await snapshot(id)).status).toBe('doing')

    const { version } = await snapshot(id)

    await person.query('SELECT api.move_record($1, $2, $3, $4)', [
      id,
      'dropped',
      version,
      'not needed',
    ])
    expect((await snapshot(id)).status).toBe('dropped')
  })

  it('moves the record into the lab’s review, approval and signed statuses only through the review', async () => {
    await defineWorkflow('experiment', REGULATED)

    const id = await newRecord('experiment', 'doing')

    const revision = await migrator.query<{ id: string }>(
      `INSERT INTO api.revisions (id, record_id, workspace_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, integrity_digest, reason, created_by_user_id)
       VALUES (gen_random_uuid(), $1, $2, 1, 2, '{}'::jsonb, '[]'::jsonb, repeat('a', 64), 'submit', $3) RETURNING id`,
      [id, WS, AUTHOR],
    )

    const submission = await migrator.query<{ id: string }>(
      `INSERT INTO api.review_submissions (workspace_id, record_id, revision_id, workflow_definition_key, workflow_definition_version, assigned_reviewer_user_ids, submitted_by_user_id, submitted_session_id, submitted_role, submitted_at, idempotency_key)
       VALUES ($1, $2, $3, 'default-review', 1, ARRAY[$4]::text[], $5, 'sess', 'authenticated', now(), $6) RETURNING id`,
      [WS, id, revision.rows[0].id, OWNER, AUTHOR, `nb-${id}`],
    )

    expect((await snapshot(id)).status).toBe('checking')

    await migrator.query(
      `UPDATE api.review_submissions SET state = 'returned' WHERE id = $1`,
      [submission.rows[0].id],
    )
    expect((await snapshot(id)).status).toBe('changes')

    await migrator.query(
      `UPDATE api.review_submissions SET state = 'submitted' WHERE id = $1`,
      [submission.rows[0].id],
    )
    expect((await snapshot(id)).status).toBe('checking')

    await migrator.query(
      `UPDATE api.review_submissions SET state = 'approved' WHERE id = $1`,
      [submission.rows[0].id],
    )
    expect((await snapshot(id)).status).toBe('qa_ok')
  })

  it('keeps a signed record signed: it cannot be moved by hand', async () => {
    await defineWorkflow('experiment', REGULATED)

    const id = await newRecord('experiment', 'signed_off')

    const revision = await migrator.query<{ id: string }>(
      `INSERT INTO api.revisions (id, record_id, workspace_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, integrity_digest, reason, created_by_user_id)
       VALUES (gen_random_uuid(), $1, $2, 1, 2, '{}'::jsonb, '[]'::jsonb, repeat('b', 64), 'manual', $3) RETURNING id`,
      [id, WS, AUTHOR],
    )

    await migrator.query(
      `UPDATE api.records SET locked_at = now(), locked_by_revision_id = $2 WHERE id = $1`,
      [id, revision.rows[0].id],
    )

    const person = await actor()
    const { version } = await snapshot(id)

    await expect(
      person.query('SELECT api.move_record($1, $2, $3, $4)', [
        id,
        'doing',
        version,
        'reopen',
      ]),
    ).rejects.toMatchObject({ code: 'SB112' })
    await expect(
      person.query(`UPDATE api.records SET status = 'doing' WHERE id = $1`, [
        id,
      ]),
    ).resolves.toMatchObject({ rowCount: 0 })
    expect((await snapshot(id)).status).toBe('signed_off')
  })
})

describe('a built-in regulated lab keeps its rules around the table too', () => {
  it('refuses a direct write to a review status or to completed', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )

    const id = await newRecord('experiment', 'in_progress')
    const person = await actor()

    for (const to of ['in_review', 'returned', 'approved', 'completed'])
      await refused(
        person.query(`UPDATE api.records SET status = $2 WHERE id = $1`, [
          id,
          to,
        ]),
      )

    await person.query(
      `UPDATE api.records SET status = 'on_hold' WHERE id = $1`,
      [id],
    )
    expect((await snapshot(id)).status).toBe('on_hold')
  })

  it('lets a lab that is not regulated finish an experiment by hand, as it always could', async () => {
    await migrator.query(
      `UPDATE api.workspace_settings SET regulated_lab = false WHERE workspace_id = $1`,
      [WS],
    )

    try {
      const id = await newRecord('experiment', 'in_progress')
      const person = await actor()

      await person.query(
        `UPDATE api.records SET status = 'completed' WHERE id = $1`,
        [id],
      )
      expect((await snapshot(id)).status).toBe('completed')
    } finally {
      await migrator.query(
        `UPDATE api.workspace_settings SET regulated_lab = true WHERE workspace_id = $1`,
        [WS],
      )
    }
  })
})

describe('a token cannot loosen a regulated lab’s workflow', () => {
  it('refuses to turn off review or signatures', async () => {
    await defineWorkflow('experiment', REGULATED)

    const api = await token(OWNER)

    await expect(
      api.query(
        `SELECT api.save_record_workflow('experiment', $1::jsonb, null, null, null)`,
        [
          JSON.stringify({
            needsReview: false,
            needsSignature: false,
            statuses: [
              {
                key: 'todo',
                label: 'To do',
                category: 'not_started',
                isInitial: true,
              },
              { key: 'doing', label: 'Doing', category: 'active' },
              { key: 'done', label: 'Done', category: 'done' },
            ],
          }),
        ],
      ),
    ).rejects.toThrow(
      /Only an admin, in the app, can turn off review or signatures/,
    )

    const { rows } = await migrator.query<{
      needs_review: boolean
      needs_signature: boolean
    }>(
      `SELECT needs_review, needs_signature FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
      [WS],
    )

    expect(rows[0]).toEqual({ needs_review: true, needs_signature: true })
  })
})
