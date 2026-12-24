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
