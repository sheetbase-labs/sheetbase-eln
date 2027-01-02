import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  ensureSessions,
  grantProjectAccess,
  prepareTestDatabase,
} from './helpers'

const WS = '98000000-0000-4000-8000-0000000000c1'
const PROJECT = '99000000-0000-4000-8000-0000000000c1'
const LOCKED = '9a000000-0000-4000-8000-0000000000c1'
const OPEN = '9a000000-0000-4000-8000-0000000000c2'
const OWNER = 'lock-owner'

const SHEET_STATE = JSON.stringify({
  bindings: [],
  localFields: [],
  localValues: {},
  calculationOverrides: {},
  presentation: {
    columnOrder: [],
    hiddenColumnIds: [],
    columnWidths: {},
    frozenColumnCount: 0,
    density: 'standard',
    filters: [],
    sorts: [],
  },
  provenance: { createdFrom: 'ad_hoc' },
})

let migrator: Client
let owner: Client

async function lockedMessage(sql: string, args: unknown[]): Promise<string> {
  await owner.query('BEGIN')

  try {
    await owner.query(sql, args)

    return 'allowed'
  } catch (error) {
    return (error as { code?: string }).code ?? 'error'
  } finally {
    await owner.query('ROLLBACK')
  }
}

beforeAll(async () => {
  let asRole: Awaited<ReturnType<typeof prepareTestDatabase>>['asRole']
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal."user" (id,name,email,"emailVerified") VALUES ($1,'Owner','lock-owner@x.test',true)`,
    [OWNER],
  )
  await migrator.query(
    `INSERT INTO api.workspaces(id,slug,name) VALUES ($1,'lock-a','Lock A')`,
    [WS],
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ($1,$2,'owner')`,
    [WS, OWNER],
  )
  await migrator.query(
    `INSERT INTO api.projects(id,workspace_id,key,title,lead_user_id) VALUES ($1,$2,'LKA','Lock',$3)`,
    [PROJECT, WS, OWNER],
  )
  await ensureSessions(migrator, [OWNER])
  await grantProjectAccess(migrator, {
    workspaceId: WS,
    projectId: PROJECT,
    userId: OWNER,
    canView: true,
    canEdit: true,
    canManage: true,
  })
  await migrator.query(
    `INSERT INTO api.records (id,workspace_id,project_id,kind,identifier,title,status,properties,tags,created_by_user_id)
     VALUES ($1,$2,$3,'experiment','EXP-LK-1','Locked one','draft','{}','{}',$4),
            ($5,$2,$3,'experiment','EXP-LK-2','Open one','draft','{}','{}',$4)`,
    [LOCKED, WS, PROJECT, OWNER, OPEN],
  )

  await migrator.query(
    `INSERT INTO api.record_aliases (workspace_id, record_id, alias, created_by_user_id) VALUES ($1,$2,'old-name',$3)`,
    [WS, LOCKED, OWNER],
  )
  const snapshot = JSON.stringify({
    formatVersion: 1,
    record: {
      id: LOCKED,
      workspaceId: WS,
      title: 'Locked one',
      status: 'draft',
      kind: 'experiment',
    },
    blocks: [],
    links: [],
    scientificTables: [],
    formulas: [],
    files: [],
  })

  const { rows } = await migrator.query(
    `INSERT INTO api.revisions (record_id, workspace_id, structure_version, metadata_version,
        metadata_snapshot, block_snapshot, canonical_snapshot, integrity_algorithm, reason, created_by_user_id)
     VALUES ($1, $2, 1, 1, $3, '[]', $3, 'sha256', 'validate', $4) RETURNING id`,
    [LOCKED, WS, snapshot, OWNER],
  )
  await migrator.query(
    `UPDATE api.records SET locked_at = now(), locked_by_revision_id = $2 WHERE id = $1`,
    [LOCKED, rows[0].id],
  )
  owner = await asRole('authenticator')
  await owner.query('SET ROLE authenticated')
  await owner.query(`SELECT set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify({
      sub: OWNER,
      workspace_id: WS,
      role: 'authenticated',
      session_id: `session-${OWNER}`,
    }),
  ])
})

afterAll(async () => {
  await owner?.end()
  await migrator?.end()
})

describe('a locked experiment keeps its reviewer, aliases and sheets', () => {
  it('refuses a new reviewer or planned end', async () => {
    expect(
      await lockedMessage(
        `SELECT api.set_experiment_fields($1,$2,'2027-01-01')`,
        [LOCKED, OWNER],
      ),
    ).toBe('SB011')
    expect(
      await lockedMessage(
        `SELECT api.set_experiment_fields($1,$2,'2027-01-01')`,
        [OPEN, OWNER],
      ),
    ).toBe('allowed')
  })

  it('refuses a changed decision', async () => {
    expect(
      await lockedMessage(
        `SELECT api.set_experiment_decision($1,'supported','n')`,
        [LOCKED],
      ),
    ).toBe('SB011')
    expect(
      await lockedMessage(
        `SELECT api.set_experiment_decision($1,'supported','n')`,
        [OPEN],
      ),
    ).toBe('allowed')
  })

  it('refuses moving a signed experiment to another project', async () => {
    const other = '99000000-0000-4000-8000-0000000000c2'

    await migrator.query(
      `INSERT INTO api.projects(id,workspace_id,key,title,lead_user_id) VALUES ($1,$2,'LKB','Lock B',$3)`,
      [other, WS, OWNER],
    )
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: other,
      userId: OWNER,
      canView: true,
      canEdit: true,
      canManage: true,
    })
    await migrator.query(
      `UPDATE api.records SET status = 'approved' WHERE id = $1`,
      [LOCKED],
    )
    expect(
      await lockedMessage(`SELECT api.move_record_to_project($1,$2,1)`, [
        LOCKED,
        other,
      ]),
    ).toBe('SB109')
  })

  it('refuses adding or removing an alias', async () => {
    expect(
      await lockedMessage(`SELECT api.add_record_alias($1,'new-name')`, [
        LOCKED,
      ]),
    ).toBe('SB011')
    expect(
      await lockedMessage(`SELECT api.remove_record_alias($1,'old-name')`, [
        LOCKED,
      ]),
    ).toBe('SB011')
    expect(
      await lockedMessage(`SELECT api.add_record_alias($1,'new-name')`, [OPEN]),
    ).toBe('allowed')
  })

  it('refuses archiving, saying it is locked and not that it is missing', async () => {
    const sql = `SELECT api.archive_record($1,$2)`

    expect(await lockedMessage(sql, [LOCKED, 1])).toBe('SB011')
    expect(
      await lockedMessage(sql, ['9a000000-0000-4000-8000-0000000000ff', 1]),
    ).toBe('42501')
    expect(await lockedMessage(sql, [OPEN, 1])).toBe('allowed')
  })

  it('refuses archiving a record in review until the review is over', async () => {
    const sql = `SELECT api.archive_record($1,$2)`
    const direct = `UPDATE api.records SET archived_at = now() WHERE id = $1`

    const revision = await migrator.query<{ id: string }>(
      `INSERT INTO api.revisions (record_id, workspace_id, structure_version, metadata_version,
          metadata_snapshot, block_snapshot, canonical_snapshot, integrity_algorithm, reason, created_by_user_id)
       VALUES ($1, $2, 1, 1, '{}', '[]', '{"formatVersion":1,"blocks":[],"links":[],"scientificTables":[],"formulas":[],"files":[],"record":{}}', 'sha256', 'validate', $3) RETURNING id`,
      [OPEN, WS, OWNER],
    )

    const submission = await migrator.query<{ id: string }>(
      `INSERT INTO api.review_submissions (workspace_id, record_id, revision_id, workflow_definition_key,
          workflow_definition_version, assigned_reviewer_user_ids, submitted_by_user_id, submitted_session_id,
          submitted_role, submitted_at, idempotency_key)
       VALUES ($1,$2,$3,'default-scientific-review',1,ARRAY[$4],$4,'s','owner',now(),'hold-1') RETURNING id`,
      [WS, OPEN, revision.rows[0]?.id, OWNER],
    )

    expect(await lockedMessage(sql, [OPEN, 1])).toBe('SB157')
    expect(await lockedMessage(direct, [OPEN])).toBe('SB157')

    await migrator.query(
      `UPDATE api.review_submissions SET state = 'withdrawn' WHERE id = $1`,
      [submission.rows[0]?.id],
    )
    expect(await lockedMessage(sql, [OPEN, 1])).toBe('allowed')
  })

  it('refuses a sheet made for it', async () => {
    const sql = `SELECT api.create_sheet_instance($1,'n',NULL,NULL,$2,$3,$4::jsonb)`

    expect(await lockedMessage(sql, [WS, PROJECT, LOCKED, SHEET_STATE])).toBe(
      'SB011',
    )
    expect(await lockedMessage(sql, [WS, PROJECT, OPEN, SHEET_STATE])).toBe(
      'allowed',
    )
  })

  it('refuses a plate run made for it', async () => {
    const sql = `SELECT api.create_plate_run('p','96_well','[]'::jsonb,'{}'::jsonb,'{}'::jsonb,$1,$2,NULL)`

    expect(await lockedMessage(sql, [PROJECT, LOCKED])).toBe('SB011')
    expect(await lockedMessage(sql, [PROJECT, OPEN])).toBe('allowed')
  })

  it('still lets people comment on it and follow it', async () => {
    expect(
      await lockedMessage(
        `SELECT api.create_record_comment($1,'record','{}'::jsonb,'hello',ARRAY[]::text[])`,
        [LOCKED],
      ),
    ).toBe('allowed')
    expect(await lockedMessage(`SELECT api.follow_record($1)`, [LOCKED])).toBe(
      'allowed',
    )
  })
})

describe('a locked record keeps its model version and its status', () => {
  it('refuses a move to a newer model version', async () => {
    const sql = `SELECT api.upgrade_record_model_record($1,$2,1,'newer')`
    const version = '9b000000-0000-4000-8000-0000000000c1'

    expect(await lockedMessage(sql, [LOCKED, version])).toBe('SB011')
    // An open record gets as far as the checks on the version.
    expect(await lockedMessage(sql, [OPEN, version])).not.toBe('SB011')
  })

  it('refuses a decision on a locked request', async () => {
    await migrator.query(
      `INSERT INTO api.record_models(workspace_id, key, name, identifier_prefix) VALUES ($1,'experiment','Experiment','EXP') ON CONFLICT DO NOTHING`,
      [WS],
    )
    await migrator.query(
      `INSERT INTO api.request_forms(workspace_id, model_key, handler_user_ids) VALUES ($1,'experiment',ARRAY[$2]::text[])`,
      [WS, OWNER],
    )

    const sql = `SELECT api.decide_request($1,'accepted','ok')`

    expect(await lockedMessage(sql, [LOCKED])).toBe('SB011')
    expect(await lockedMessage(sql, [OPEN])).not.toBe('SB011')

    // Other tests in this file make experiments, which a model would govern.
    await migrator.query(
      `DELETE FROM api.request_forms WHERE workspace_id = $1 AND model_key = 'experiment'`,
      [WS],
    )
    await migrator.query(
      `DELETE FROM api.record_models WHERE workspace_id = $1 AND key = 'experiment'`,
      [WS],
    )
  })
})

describe('a locked sample can still be moved', () => {
  it('moves it, records the move in its history and leaves the signed copy as signed', async () => {
    const locked = '9a000000-0000-4000-8000-0000000000c3'
    const open = '9a000000-0000-4000-8000-0000000000c4'

    await migrator.query(
      `INSERT INTO api.records (id,workspace_id,project_id,kind,identifier,title,status,properties,tags,created_by_user_id)
       VALUES ($1,$2,$3,'sample','SMP-LK-1','Locked sample','draft','{"storageLocation":"Freezer A"}','{}',$4),
              ($5,$2,$3,'sample','SMP-LK-2','Open sample','draft','{"storageLocation":"Freezer A"}','{}',$4)`,
      [locked, WS, PROJECT, OWNER, open],
    )

    const snapshot = JSON.stringify({
      formatVersion: 1,
      record: {
        id: locked,
        workspaceId: WS,
        title: 'Locked sample',
        status: 'draft',
        kind: 'sample',
      },
      blocks: [],
      links: [],
      scientificTables: [],
      formulas: [],
      files: [],
    })

    const { rows } = await migrator.query(
      `INSERT INTO api.revisions (record_id, workspace_id, structure_version, metadata_version,
          metadata_snapshot, block_snapshot, canonical_snapshot, integrity_algorithm, reason, created_by_user_id)
       VALUES ($1, $2, 1, 1, $3, '[]', $3, 'sha256', 'validate', $4) RETURNING id`,
      [locked, WS, snapshot, OWNER],
    )

    await migrator.query(
      `UPDATE api.records SET locked_at = now(), locked_by_revision_id = $2 WHERE id = $1`,
      [locked, rows[0].id],
    )

    const sql = `SELECT api.transfer_sample($1,'Freezer B',1,NULL)`

    await owner.query(sql, [locked])

    const moved = await migrator.query(
      `SELECT properties->>'storageLocation' AS location FROM api.records WHERE id = $1`,
      [locked],
    )

    expect(moved.rows).toEqual([{ location: 'Freezer B' }])

    const history = await migrator.query(
      `SELECT operation, from_location, to_location FROM api.sample_events WHERE record_id = $1`,
      [locked],
    )

    expect(history.rows).toEqual([
      {
        operation: 'transfer',
        from_location: 'Freezer A',
        to_location: 'Freezer B',
      },
    ])

    const stillLocked = await migrator.query(
      `SELECT locked_at IS NOT NULL AS locked FROM api.records WHERE id = $1`,
      [locked],
    )

    expect(stillLocked.rows).toEqual([{ locked: true }])
  })
})

describe('a code cell run on a signed notebook', () => {
  it('adds a run after the signing and leaves what was signed as it was', async () => {
    const id = '9a000000-0000-4000-8000-0000000000c5'
    const block = '9c000000-0000-4000-8000-0000000000c1'

    await migrator.query(
      `INSERT INTO api.records (id,workspace_id,project_id,kind,identifier,title,status,properties,tags,created_by_user_id)
       VALUES ($1,$2,$3,'experiment','EXP-LK-5','Notebook with code','draft','{}','{}',$4)`,
      [id, WS, PROJECT, OWNER],
    )
    await migrator.query(
      `INSERT INTO api.blocks (id, record_id, type, payload, "order", created_by_user_id)
       VALUES ($1,$2,'code_cell','{"language":"python","source":"1+1","output":"2"}',1,$3)`,
      [block, id, OWNER],
    )

    const snapshot = JSON.stringify({
      formatVersion: 1,
      record: {
        id,
        workspaceId: WS,
        title: 'Notebook with code',
        status: 'draft',
        kind: 'experiment',
      },
      blocks: [],
      links: [],
      scientificTables: [],
      formulas: [],
      files: [],
    })

    const { rows } = await migrator.query(
      `INSERT INTO api.revisions (record_id, workspace_id, structure_version, metadata_version,
          metadata_snapshot, block_snapshot, canonical_snapshot, integrity_algorithm, reason, created_by_user_id)
       VALUES ($1, $2, 1, 1, $3, '[]', $3, 'sha256', 'validate', $4) RETURNING id`,
      [id, WS, snapshot, OWNER],
    )

    await migrator.query(
      `UPDATE api.records SET locked_at = now(), locked_by_revision_id = $2 WHERE id = $1`,
      [id, rows[0].id],
    )

    const before = await migrator.query(
      `SELECT payload, version, updated_at FROM api.blocks WHERE id = $1`,
      [block],
    )

    await owner.query(
      `SELECT api.record_code_cell_run($1,$2,'python','1+1','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','[]'::jsonb,'{}'::jsonb,'succeeded','{"value":2}'::jsonb,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','python 3','{}'::jsonb,'[]'::jsonb,NULL,5,NULL,NULL,NULL)`,
      [id, block],
    )

    const run = await migrator.query(
      `SELECT r.ran_at > rec.locked_at AS after_signing
         FROM api.code_cell_runs r JOIN api.records rec ON rec.id = r.record_id
        WHERE r.record_id = $1`,
      [id],
    )

    expect(run.rows).toEqual([{ after_signing: true }])

    const after = await migrator.query(
      `SELECT payload, version, updated_at FROM api.blocks WHERE id = $1`,
      [block],
    )

    expect(after.rows).toEqual(before.rows)
  })
})
