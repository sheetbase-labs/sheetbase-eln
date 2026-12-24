import { appendFileSync } from 'node:fs'

import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

// A bulk Dataset commit writes one change event per row. Those events are queued and
// written together as the last step, so the workspace's sequence lock (held until the
// transaction ends) only covers that step and other writes are not stuck behind the
// whole import.

const WS = '0d020000-0000-4000-8000-000000000001'
const OWNER = 'bulk-events-owner'
const PROJECT = '0d020000-0000-4000-8000-0000000000aa'
const ROWS = Number(process.env.BULK_EVENT_ROWS ?? 3000)

// The longest another write in the workspace may wait during a commit of ROWS rows.
const MAX_WAIT_MS = Number(process.env.BULK_EVENT_MAX_WAIT_MS ?? 3000)

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor() {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query(`select set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({ sub: OWNER, workspace_id: WS, role: 'authenticated' }),
  ])

  return client
}

type Fixture = {
  datasetId: string
  revision: number
  fieldId: string
  provenance: { fileId: string; parserId: string; parserVersionId: string }
}

async function createFixture(owner: Client): Promise<Fixture> {
  const key = `bulk_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`

  const schema = (
    await owner.query(
      `insert into api.dataset_schema_definitions(workspace_id,key,name)
       values($1,$2,'Bulk events fixture') returning id`,
      [WS, key],
    )
  ).rows[0]

  const version = (
    await owner.query(
      `insert into api.dataset_schema_versions(schema_id,version) values($1,1) returning id`,
      [schema.id],
    )
  ).rows[0]

  const field = (
    await owner.query(
      `insert into api.dataset_schema_version_fields(schema_version_id,field_id,key,label,logical_type,nullable,display_order)
       values($1,gen_random_uuid(),'sample','Sample','text',false,1) returning field_id`,
      [version.id],
    )
  ).rows[0]

  await owner.query(
    `update api.dataset_schema_versions set lifecycle='active',published_at=now() where id=$1`,
    [version.id],
  )

  const dataset = (
    await owner.query(
      `insert into api.datasets(workspace_id,schema_version_id,name) values($1,$2,'Bulk events fixture') returning id,revision`,
      [WS, version.id],
    )
  ).rows[0]

  const parser = (
    await owner.query(
      `SELECT api.ensure_parser($1, $2, 'CSV fixture', 'csv', 1, '{}') result`,
      [WS, key],
    )
  ).rows[0].result

  const file = (
    await owner.query(
      `SELECT * FROM api.create_dataset_import_file($1, 'fixture.csv', 'text/csv', 20, $2, $3, 'csv', $4)`,
      [WS, 'b'.repeat(64), key, dataset.id],
    )
  ).rows[0]

  return {
    datasetId: dataset.id,
    revision: Number(dataset.revision),
    fieldId: field.field_id,
    provenance: {
      fileId: file.id,
      parserId: parser.parserId,
      parserVersionId: parser.parserVersionId,
    },
  }
}

function rowsFor(fixture: Fixture, count: number, prefix: string) {
  return Array.from({ length: count }, (_, index) => ({
    operation: 'create',
    rowId: crypto.randomUUID(),
    values: { [fixture.fieldId]: `${prefix}-${index}` },
  }))
}

function commitImport(
  client: Client,
  fixture: Fixture,
  rows: ReturnType<typeof rowsFor>,
  key: string,
) {
  return client.query(
    `select api.commit_dataset_import($1,$2,$3::jsonb,$4,$5,'{}','{}',$6,$7) result`,
    [
      fixture.datasetId,
      fixture.revision,
      JSON.stringify(rows),
      key,
      fixture.provenance.fileId,
      fixture.provenance.parserId,
      fixture.provenance.parserVersionId,
    ],
  )
}

type DatasetEvent = { id: string; sequence: number; rowId: string | null }

async function datasetEvents(datasetId: string): Promise<DatasetEvent[]> {
  const result = await migrator.query(
    `select id, sequence, payload->>'rowId' as row_id from api.change_events
      where workspace_id=$1 and entity_uuid=$2 order by sequence`,
    [WS, datasetId],
  )

  return result.rows.map((row) => ({
    id: String(row.id),
    sequence: Number(row.sequence),
    rowId: row.row_id === null ? null : String(row.row_id),
  }))
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    insert into internal."user"(id,name,email,"emailVerified") values
      ('${OWNER}','Owner','bulk-events-owner@test.invalid',true);
    insert into api.workspaces(id,slug,name) values ('${WS}','bulk-events','Bulk events');
    insert into api.workspace_memberships(workspace_id,user_id,role) values ('${WS}','${OWNER}','owner');
    insert into api.projects(id,workspace_id,key,title,lead_user_id) values ('${PROJECT}','${WS}','BULK','Bulk events project','${OWNER}');
  `)
}, 240_000)

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator.end()
})

describe('bulk Dataset commits and the change event log', () => {
  it('writes one audit event per row, in row order, with a valid hash chain', async () => {
    const owner = await actor()
    const fixture = await createFixture(owner)
    const rows = rowsFor(fixture, 40, 'order')

    const result = (await commitImport(owner, fixture, rows, 'bulk-order'))
      .rows[0].result

    expect(result.ok).toBe(true)

    const events = (await datasetEvents(fixture.datasetId)).filter(
      (event) => event.rowId,
    )

    expect(events).toHaveLength(rows.length)
    expect(events.map((event) => event.rowId)).toEqual(
      rows.map((row) => row.rowId),
    )
    const sequences = events.map((event) => event.sequence)

    for (let index = 1; index < sequences.length; index += 1) {
      expect(sequences[index]).toBeGreaterThan(sequences[index - 1])
    }

    // The receipt names the same event ids the log holds.
    const receipt = (
      await migrator.query(
        `select result from api.dataset_bulk_commits where dataset_id=$1`,
        [fixture.datasetId],
      )
    ).rows

    const named = receipt
      .flatMap((row) => row.result.sourceEvents ?? [])
      .map((source: { sourceEventId: string }) => source.sourceEventId)

    for (const id of named) {
      expect(events.map((event) => event.id)).toContain(id)
    }

    const chain = (
      await migrator.query(`select * from internal.verify_audit_chain($1)`, [
        WS,
      ])
    ).rows[0]

    expect(chain.ok).toBe(true)
  })

  it('leaves no events behind when the transaction rolls back', async () => {
    const owner = await actor()
    const fixture = await createFixture(owner)
    const before = await datasetEvents(fixture.datasetId)
    await owner.query('begin')
    await commitImport(
      owner,
      fixture,
      rowsFor(fixture, 10, 'rollback'),
      'bulk-rollback',
    )
    await owner.query('rollback')
    expect(await datasetEvents(fixture.datasetId)).toHaveLength(before.length)

    const rowsLeft = await migrator.query(
      `select count(*)::int n from api.dataset_rows where dataset_id=$1`,
      [fixture.datasetId],
    )

    expect(rowsLeft.rows[0].n).toBe(0)
  })

  it.each([
    'a small import into another dataset',
    'adding a room',
    'booking a room',
    'creating a sample',
    'creating an experiment',
    'editing a notebook',
  ])(
    'keeps %s from waiting out the whole commit',
    async (kind) => {
      const importer = await actor()
      const writer = await actor()
      const importFixture = await createFixture(importer)
      const otherFixture = await createFixture(writer)

      const state = { finished: false }
      const started = Date.now()

      const importing = commitImport(
        importer,
        importFixture,
        rowsFor(importFixture, ROWS, 'wait'),
        `bulk-wait-${kind}`,
      ).finally(() => {
        state.finished = true
      })

      // Save something else in the same workspace, over and over, while the import
      // commits. Every one of these writes emits a change event.
      let longest = 0
      let writes = 0
      let revision = otherFixture.revision

      while (!state.finished) {
        const asked = Date.now()

        if (kind === 'adding a room') {
          await writer.query(
            `select api.create_calendar_resource($1,$2,$3,'room')`,
            [WS, `Hood ${writes}`, `H${writes}`],
          )
        } else if (
          kind === 'creating a sample' ||
          kind === 'creating an experiment'
        ) {
          await writer.query(`select api.create_model_record($1,$2,$3)`, [
            PROJECT,
            kind === 'creating a sample' ? 'sample' : 'experiment',
            `Concurrent ${writes}`,
          ])
        } else if (kind === 'editing a notebook') {
          const notebook = (
            await writer.query(
              `select id from api.create_model_record($1,'experiment',$2)`,
              [PROJECT, `Notebook ${writes}`],
            )
          ).rows[0]

          const block = (
            await writer.query(
              `select (api.insert_block($1,'rich_text',$2::jsonb))->'block' as block`,
              [
                notebook.id,
                JSON.stringify({ doc: { type: 'doc', content: [] } }),
              ],
            )
          ).rows[0]

          await writer.query(
            `select api.update_block_payload($1,$2::jsonb,$3)`,
            [
              block.block.id,
              JSON.stringify({
                doc: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: `edit ${writes}` }],
                    },
                  ],
                },
              }),
              block.block.version,
            ],
          )
        } else if (kind === 'booking a room') {
          const room = (
            await writer.query(
              `select id from api.create_calendar_resource($1,$2,$3,'room')`,
              [WS, `Booked ${writes}`, `K${writes}`],
            )
          ).rows[0]

          await writer.query(
            `select api.create_booking($1,$2,$3,now() + interval '1 day',now() + interval '1 day 1 hour')`,
            [WS, room.id, `Booking ${writes}`],
          )
        } else {
          const result = (
            await writer.query(
              `select api.commit_dataset_import($1,$2,$3::jsonb,$4,$5,'{}','{}',$6,$7) result`,
              [
                otherFixture.datasetId,
                revision,
                JSON.stringify(rowsFor(otherFixture, 1, `w${writes}`)),
                `bulk-wait-writer-${writes}`,
                otherFixture.provenance.fileId,
                otherFixture.provenance.parserId,
                otherFixture.provenance.parserVersionId,
              ],
            )
          ).rows[0].result

          revision = Number(result.datasetRevision)
        }

        longest = Math.max(longest, Date.now() - asked)
        writes += 1
        await new Promise((resolve) => setTimeout(resolve, 50))
      }

      const done = (await importing).rows[0].result
      expect(done.ok).toBe(true)
      const summary = `${kind}: bulk commit of ${ROWS} rows took ${Date.now() - started} ms; ${writes} other writes, slowest ${longest} ms`

      if (process.env.BULK_EVENT_LOG)
        appendFileSync(process.env.BULK_EVENT_LOG, `${summary}\n`)
      expect(writes).toBeGreaterThan(2)
      expect(longest).toBeLessThan(MAX_WAIT_MS)
    },
    300_000,
  )

  it('lets two large imports run at once without deadlock, one block of events each', async () => {
    const a = await actor()
    const b = await actor()
    const fixtureA = await createFixture(a)
    const fixtureB = await createFixture(b)

    const [resultA, resultB] = await Promise.all([
      commitImport(a, fixtureA, rowsFor(fixtureA, 300, 'a'), 'bulk-two-a'),
      commitImport(b, fixtureB, rowsFor(fixtureB, 300, 'b'), 'bulk-two-b'),
    ])

    expect(resultA.rows[0].result.ok).toBe(true)
    expect(resultB.rows[0].result.ok).toBe(true)

    const rowSequences = async (datasetId: string) =>
      (await datasetEvents(datasetId))
        .filter((event) => event.rowId)
        .map((event) => event.sequence)

    const sequencesA = await rowSequences(fixtureA.datasetId)
    const sequencesB = await rowSequences(fixtureB.datasetId)
    expect(sequencesA).toHaveLength(300)
    expect(sequencesB).toHaveLength(300)
    // The second commit waits for the first, so one import's events all come
    // before the other's: readers following the log never skip a late commit.
    const aFirst = Math.max(...sequencesA) < Math.min(...sequencesB)
    const bFirst = Math.max(...sequencesB) < Math.min(...sequencesA)
    expect(aFirst || bFirst).toBe(true)

    const chain = (
      await migrator.query(`select * from internal.verify_audit_chain($1)`, [
        WS,
      ])
    ).rows[0]

    expect(chain.ok).toBe(true)
  }, 120_000)

  it('still gives bookings made at the same moment different display ids', async () => {
    const writers = await Promise.all(Array.from({ length: 8 }, () => actor()))

    const room = (
      await writers[0].query(
        `select id from api.create_calendar_resource($1,'Shared room','SR1','room')`,
        [WS],
      )
    ).rows[0]

    const ids = await Promise.all(
      writers.map(async (writer, index) => {
        const booking = await writer.query(
          `select display_id from api.create_booking($1,$2,$3,now() + make_interval(days => $4),now() + make_interval(days => $4, hours => 1))`,
          [WS, room.id, `Same moment ${index}`, 10 + index],
        )

        return String(booking.rows[0].display_id)
      }),
    )

    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives datasets created at the same moment different display ids', async () => {
    const writers = await Promise.all(Array.from({ length: 6 }, () => actor()))

    const fixtures = await Promise.all(
      writers.map((writer) => createFixture(writer)),
    )

    const ids = (
      await migrator.query(
        `select display_id from api.datasets where id = any($1::uuid[])`,
        [fixtures.map((fixture) => fixture.datasetId)],
      )
    ).rows.map((row) => String(row.display_id))

    expect(new Set(ids).size).toBe(fixtures.length)
  })

  it('leaves no duplicate or gap when some bookings made at the same moment fail', async () => {
    const writers = await Promise.all(Array.from({ length: 8 }, () => actor()))

    const room = (
      await writers[0].query(
        `select id from api.create_calendar_resource($1,'Failing room','FR1','room')`,
        [WS],
      )
    ).rows[0]

    const results = await Promise.allSettled(
      writers.map((writer, index) =>
        writer.query(
          // Every other booking ends before it starts, so it is refused.
          `select display_id from api.create_booking($1,$2,$3,now() + make_interval(days => $4),now() + make_interval(days => $4, hours => $5))`,
          [
            WS,
            room.id,
            `Failing ${index}`,
            30 + index,
            index % 2 === 0 ? 1 : -1,
          ],
        ),
      ),
    )

    const ok = results.filter((result) => result.status === 'fulfilled')
    expect(ok).toHaveLength(4)
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(4)

    const ids = ok.map((result) => String(result.value.rows[0].display_id))
    expect(new Set(ids).size).toBe(4)

    const next = await writers[0].query(
      `select display_id from api.create_booking($1,$2,'After failures',now() + interval '90 days',now() + interval '90 days 1 hour')`,
      [WS, room.id],
    )

    const numbers = [...ids, String(next.rows[0].display_id)].map((id) =>
      Number(id.replace(/\D/g, '')),
    )

    expect(new Set(numbers).size).toBe(5)
    expect(Math.max(...numbers)).toBeGreaterThan(
      Math.max(...numbers.slice(0, 4)),
    )
  })
})
