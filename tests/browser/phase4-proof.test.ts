import { expect, test } from 'playwright/test'
import { config } from 'dotenv'
import { Client } from 'pg'

import { mintApiClientToken } from '#/lib/api-credentials'
import { parseSheetInstanceState } from '#/lib/sheet-instance'
import { createAdHocTextField } from '#/lib/sheet-local-data'
import { grantFixtureProjectAccess } from '../api/project-fixtures'
import { signInAsDesignUser } from '../visual/sign-in'

config({ path: ['.env.local', '.env'] })

const WS = '65000000-0000-4000-8000-000000000001'
const PROJECT = '65000000-0000-4000-8000-000000000002'
const RECORD = '65000000-0000-4000-8000-000000000003'
const CREDENTIAL = '65000000-0000-4000-8000-000000000006'
const SOURCE_FIELD = '65000000-0000-4000-8000-000000000007'
const SOURCE_ROW = '65000000-0000-4000-8000-000000000008'
const SUMMARY_FIELD = '65000000-0000-4000-8000-000000000009'
const SUMMARY_ROW = '65000000-0000-4000-8000-00000000000a'
const SOURCE_SHEET = 'Raw stability data'
const SUMMARY_SHEET = 'Stability summary'
const USER = 'phase4-browser-owner'

let admin: Client
let externalToken: string
let sourceInstance: string

const FIXTURE_LOCK_KEY = 918273646

async function clean() {
  await admin.query('RESET ROLE')
  await admin.query(`DELETE FROM api.records WHERE id=$1`, [RECORD])
  await admin.query(`SELECT pg_notify('pgrst','reload schema')`)
}

function sheetState(
  field: { fieldId: string; label: string },
  rowKey: string,
  value: string,
) {
  return parseSheetInstanceState({
    bindings: [],
    localFields: [
      { ...createAdHocTextField(field.label), fieldId: field.fieldId },
    ],
    localValues: { [rowKey]: { [field.fieldId]: value } },
    calculationOverrides: {},
    presentation: {
      columnOrder: [field.fieldId],
      hiddenColumnIds: [],
      columnWidths: {},
      frozenColumnCount: 0,
      density: 'standard',
      filters: [],
      sorts: [],
    },
    provenance: { createdFrom: 'ad_hoc' },
  })
}

async function openSheet(
  name: string,
  field: { fieldId: string; label: string },
  rowKey: string,
  value: string,
): Promise<string> {
  const existing = await admin.query<{ id: string }>(
    `SELECT id FROM api.sheet_instances WHERE workspace_id=$1 AND name=$2`,
    [WS, name],
  )
  if (existing.rows[0]) return existing.rows[0].id
  const created = await admin.query<{ id: string }>(
    `SELECT (api.create_sheet_instance($1,$2,$3,$4,$5,$6,$7::jsonb)).id`,
    [
      WS,
      name,
      null,
      null,
      PROJECT,
      null,
      JSON.stringify(sheetState(field, rowKey, value)),
    ],
  )
  return created.rows[0]!.id
}

async function embedSheet(instanceId: string) {
  await admin.query(`SELECT api.insert_sheet_instance_block($1,$2,$3,$4)`, [
    RECORD,
    null,
    null,
    instanceId,
  ])
}

test.beforeAll(async () => {
  admin = new Client({ connectionString: process.env.DATABASE_URL })
  await admin.connect()

  await admin.query('select pg_advisory_lock($1)', [FIXTURE_LOCK_KEY])
  await clean()
  await admin.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified") VALUES ($1,'Phase 4 browser owner','phase4-browser@test.invalid',true)
     ON CONFLICT (id) DO UPDATE SET name=excluded.name,email=excluded.email,"emailVerified"=excluded."emailVerified"`,
    [USER],
  )
  await admin.query(
    `INSERT INTO api.workspaces(id,slug,name) VALUES ($1,'phase4-browser','Phase 4 browser')
     ON CONFLICT (id) DO UPDATE SET slug=excluded.slug,name=excluded.name`,
    [WS],
  )
  await admin.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ($1,$2,'owner')
     ON CONFLICT (workspace_id,user_id) DO UPDATE SET role=excluded.role`,
    [WS, USER],
  )
  await admin.query(
    `INSERT INTO internal.api_credentials(id,workspace_id,display_prefix,secret_hash,name,scopes,created_by_user_id) VALUES ($1,$2,'phase4b01','unused','Browser external edit',ARRAY['projects:read','projects:write'],$3)
     ON CONFLICT (id) DO UPDATE SET workspace_id=excluded.workspace_id,display_prefix=excluded.display_prefix,name=excluded.name,scopes=excluded.scopes,created_by_user_id=excluded.created_by_user_id`,
    [CREDENTIAL, WS, USER],
  )

  await admin.query(
    `INSERT INTO api.projects(id,workspace_id,key,title,lead_user_id) VALUES ($1,$2,'VSB','Virus Stability Browser',$3)
     ON CONFLICT (id) DO UPDATE SET key=excluded.key,title=excluded.title,lead_user_id=excluded.lead_user_id`,
    [PROJECT, WS, USER],
  )
  await grantFixtureProjectAccess({
    client: admin,
    workspaceId: WS,
    projectId: PROJECT,
    userId: USER,
    canEdit: true,
    canManage: true,
  })
  await admin.query(
    `INSERT INTO api.records(id,workspace_id,project_id,kind,identifier,title,created_by_user_id) VALUES ($1,$2,$3,'experiment','VSB-001','Virus Stability at 4C',$4)`,
    [RECORD, WS, PROJECT, USER],
  )
  await admin.query('SET ROLE authenticated')
  await admin.query(`SELECT set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({ role: 'authenticated', sub: USER, workspace_id: WS }),
  ])
  sourceInstance = await openSheet(
    SOURCE_SHEET,
    { fieldId: SOURCE_FIELD, label: 'Input titer' },
    SOURCE_ROW,
    '5',
  )
  const summaryInstance = await openSheet(
    SUMMARY_SHEET,
    { fieldId: SUMMARY_FIELD, label: 'Combined titer' },
    SUMMARY_ROW,
    '15',
  )
  await embedSheet(sourceInstance)
  await embedSheet(summaryInstance)
  await admin.query('RESET ROLE')
  externalToken = await mintApiClientToken(process.env.PGRST_JWT_SECRET!, {
    workspaceId: WS,
    credentialId: CREDENTIAL,
    scopes: ['projects:read', 'projects:write'],
  })
  await admin.query(`SELECT pg_notify('pgrst','reload schema')`)
})

test.afterAll(async () => {
  await admin
    .query('select pg_advisory_unlock($1)', [FIXTURE_LOCK_KEY])
    .catch(() => {})
  await admin.end()
})

test('Sheet blocks render, and the DB proxy is fail-closed for an unscoped external credential', async ({
  page,
  request,
}) => {
  test.slow()
  await signInAsDesignUser(page, USER)
  await page.goto(`/records/${RECORD}`)

  await expect(
    page.getByRole('textbox', { name: 'Notebook title' }),
  ).toHaveValue('Virus Stability at 4C', { timeout: 45_000 })

  await expect(page.getByLabel('Sheet', { exact: true })).toHaveCount(2, {
    timeout: 15_000,
  })
  await expect(
    page.getByRole('gridcell', { name: '5', exact: true }),
  ).toBeVisible({ timeout: 15_000 })
  await expect(
    page.getByRole('gridcell', { name: '15', exact: true }),
  ).toBeVisible({ timeout: 15_000 })

  const instanceWrite = await request.patch(
    `/api/db/sheet_instances?id=eq.${sourceInstance}`,
    {
      headers: {
        authorization: `Bearer ${externalToken}`,
        'content-type': 'application/json',
        prefer: 'return=representation',
      },
      data: { name: 'hijacked' },
    },
  )
  expect(instanceWrite.status()).toBe(403)
  expect(await instanceWrite.json()).toMatchObject({
    error: { category: 'permission_denied' },
  })

  const rpcWrite = await request.post('/api/db/rpc/create_sheet_instance', {
    headers: {
      authorization: `Bearer ${externalToken}`,
      'content-type': 'application/json',
    },
    data: { p_workspace_id: WS, p_name: 'Not allowed' },
  })
  expect(rpcWrite.status()).toBe(403)
  const refusal = await rpcWrite.json()
  expect(refusal).toMatchObject({ error: { category: 'permission_denied' } })
  expect(refusal.error.message).toContain('sheets:write')
})
