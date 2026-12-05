import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { grantProjectAccess, prepareTestDatabase, setActorJwt } from './helpers'

type ThenArg<T> = T extends PromiseLike<infer U> ? U : never

describe('PLAT-03 database security invariants', () => {
  let migrator: ThenArg<ReturnType<typeof prepareTestDatabase>>['migrator']
  let asRole: ThenArg<ReturnType<typeof prepareTestDatabase>>['asRole']

  beforeAll(async () => {
    const context = await prepareTestDatabase()
    migrator = context.migrator
    asRole = context.asRole
  })

  afterAll(async () => {
    await migrator.end()
  })

  it('enables RLS on every api table except the migrator-only counter', async () => {
    const { rows } = await migrator.query(
      `SELECT c.relname
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'api' AND c.relkind = 'r' AND NOT c.relrowsecurity`,
    )
    expect(rows.map((r) => r.relname)).toEqual(['workspace_change_seq'])
  })

  it('grants the change counter to migrator only', async () => {
    const { rows } = await migrator.query(
      `SELECT DISTINCT grantee
         FROM information_schema.role_table_grants
        WHERE table_schema = 'api' AND table_name = 'workspace_change_seq'`,
    )
    expect(rows.map((r) => r.grantee).sort()).toEqual(['migrator'])
  })

  it('grants no api table privileges to PUBLIC or anon', async () => {
    const { rows } = await migrator.query(
      `SELECT table_name, grantee, privilege_type
         FROM information_schema.role_table_grants
        WHERE table_schema = 'api'
          AND grantee IN ('PUBLIC', 'anon')
        LIMIT 5`,
    )
    expect(rows).toEqual([])
  })

  it('pins an empty search_path on every SECURITY DEFINER function in api', async () => {
    const { rows } = await migrator.query(
      `SELECT p.proname, p.proconfig::text AS config
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'api'
          AND p.prosecdef
          AND NOT coalesce(p.proconfig @> ARRAY['search_path=""']::text[], false)
        LIMIT 10`,
    )
    expect(rows).toEqual([])
  })

  it('grants no api function EXECUTE privilege to PUBLIC', async () => {
    const { rows } = await migrator.query(
      `SELECT p.oid::regprocedure::text AS fn
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'api'
          AND (p.proacl IS NULL OR has_function_privilege('public', p.oid, 'EXECUTE'))
        LIMIT 20`,
    )
    expect(rows).toEqual([])
  })

  it('does not hand PUBLIC EXECUTE to functions the migrator creates', async () => {
    await migrator.query('BEGIN')
    try {
      await migrator.query(
        `CREATE FUNCTION api._plat03_acl_probe() RETURNS integer
           LANGUAGE sql AS 'SELECT 1'`,
      )
      const { rows } = await migrator.query(
        `SELECT has_function_privilege('public', 'api._plat03_acl_probe()'::regprocedure, 'EXECUTE') AS granted`,
      )
      expect(rows).toEqual([{ granted: false }])
    } finally {
      await migrator.query('ROLLBACK')
    }
  })

  it('lists only expiring materials the caller can view', async () => {
    const WS = '0e030000-0000-4000-8000-0000000003a0'
    const OPEN = '0e030000-0000-4000-8000-0000000003a1'
    const LOCKED = '0e030000-0000-4000-8000-0000000003a2'
    const USER = 'plat03-expiry-writer'
    const OTHER = 'plat03-expiry-other'
    for (const id of [USER, OTHER]) {
      await migrator.query(
        `INSERT INTO internal."user"(id,name,email,"emailVerified") VALUES ($1,$1,$2,true)`,
        [id, `${id}@test.invalid`],
      )
    }
    await migrator.query(
      `INSERT INTO api.workspaces(id,slug,name) VALUES ($1,'plat03-expiry','PLAT-03 expiry')`,
      [WS],
    )
    await migrator.query(
      `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ($1,$2,'member'),($1,$3,'member')`,
      [WS, USER, OTHER],
    )
    await migrator.query(
      `INSERT INTO api.projects(id,workspace_id,key,title,lead_user_id)
       VALUES ($1,$3,'OPN','Open',$4),($2,$3,'LCK','Locked',$5)`,
      [OPEN, LOCKED, WS, USER, OTHER],
    )
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: OPEN,
      userId: USER,
    })
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: LOCKED,
      userId: OTHER,
    })
    await migrator.query(
      `INSERT INTO api.records(workspace_id,project_id,kind,identifier,title,status,properties,created_by_user_id)
       VALUES
         ($1,$2,'material','PLAT03-OPEN','Visible lot','available',
          jsonb_build_object('lot','V1','expiry',to_char(current_date + 3,'YYYY-MM-DD')),$4),
         ($1,$3,'material','PLAT03-LOCKED','Hidden lot','available',
          jsonb_build_object('lot','H1','expiry',to_char(current_date + 3,'YYYY-MM-DD')),$5)`,
      [WS, OPEN, LOCKED, USER, OTHER],
    )

    const writer = await asRole('authenticator')
    try {
      await writer.query('SET ROLE authenticated')
      await setActorJwt(writer, USER, WS)
      const { rows } = await writer.query<{
        result: { count: number; created: boolean }
      }>(`SELECT api.list_expiring_materials($1::uuid, $2, 30) AS result`, [
        WS,
        USER,
      ])
      expect(rows[0]!.result).toMatchObject({ count: 1, created: true })
    } finally {
      await writer.end().catch(() => {})
    }

    const item = await migrator.query<{ body: string }>(
      `SELECT body FROM api.pipeline_inbox_items WHERE workspace_id = $1`,
      [WS],
    )
    expect(item.rows).toHaveLength(1)
    expect(item.rows[0]!.body).toContain('PLAT03-OPEN')
    expect(item.rows[0]!.body).not.toContain('PLAT03-LOCKED')
  })
})
