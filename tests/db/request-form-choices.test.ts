import type { Client } from 'pg'
import { afterAll, beforeAll, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-0000007d0001'
const OWNER = 'rfc-owner'

let migrator: Client
let owner: Client

beforeAll(async () => {
  const prepared = await prepareTestDatabase()
  migrator = prepared.migrator
  await migrator.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified")
     VALUES ($1,'Owner','rfc-owner@test.invalid',true)`,
    [OWNER],
  )
  await migrator.query(
    `INSERT INTO api.workspaces(id,slug,name) VALUES ($1,'rfc','RFC')`,
    [WS],
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role)
     VALUES ($1,$2,'owner')`,
    [WS, OWNER],
  )
  owner = await prepared.asRole('authenticator')
  await owner.query('SET ROLE authenticated')
  await setActorJwt(owner, OWNER, WS)
})

afterAll(async () => {
  await owner.end()
  await migrator.end()
})

it('keeps the choices of a request form and holds requests to them', async () => {
  await owner.query(
    `select api.create_request_model('assay_request','Assay request','ARQ',null,$1::jsonb,'Say what you need.')`,
    [
      JSON.stringify([
        { field_name: 'assay', label: 'Assay' },
        {
          field_name: 'priority',
          label: 'Priority',
          logical_type: 'category',
          options: [
            { key: 'high', label: 'High' },
            { key: 'normal', label: 'Normal' },
          ],
        },
      ]),
    ],
  )

  const { rows } = await owner.query<{ choices: string[] }>(
    `select array_agg(o ->> 'label' order by (o ->> 'display_order')::int) as choices
       from api.record_model_versions v
       join api.record_models m on m.id = v.model_id
       cross join jsonb_array_elements(v.definition -> 'fields') f
       cross join jsonb_array_elements(f -> 'options') o
      where m.key = 'assay_request' and f ->> 'field_name' = 'priority'`,
  )

  expect(rows[0]?.choices).toEqual(['High', 'Normal'])

  const form = await owner.query<{ intro: string }>(
    `select intro from api.request_forms
      where model_key = 'assay_request'`,
  )

  expect(form.rows[0]?.intro).toBe('Say what you need.')

  const submit = (priority: string) =>
    owner.query(
      `select api.submit_request('assay_request','ELISA',$1::jsonb,null,null)`,
      [JSON.stringify({ assay: 'ELISA', priority })],
    )

  await expect(submit('high')).resolves.toBeTruthy()
  await expect(submit('whenever')).rejects.toThrow()
})
