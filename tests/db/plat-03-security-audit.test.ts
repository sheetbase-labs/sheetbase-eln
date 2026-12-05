import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

type ThenArg<T> = T extends PromiseLike<infer U> ? U : never

describe('PLAT-03 database security invariants', () => {
  let migrator: ThenArg<ReturnType<typeof prepareTestDatabase>>['migrator']

  beforeAll(async () => {
    const context = await prepareTestDatabase()
    migrator = context.migrator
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

  it('leaves no api function on the default PUBLIC EXECUTE ACL', async () => {
    const { rows } = await migrator.query(
      `SELECT p.proname
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'api' AND p.proacl IS NULL
        LIMIT 10`,
    )
    expect(rows).toEqual([])
  })
})
