/**
 * Editing a workflow cannot be used to skip a review or a signature.
 *
 * `workflow-cannot-bypass.test.ts` tries every way of moving a record. This
 * file tries every way of editing the workflow itself, as a person with the
 * Workflows setting and as a token, in a regulated lab whose workflow needs a
 * review, an approval and a signature:
 *
 *   - adding, renaming, removing and reordering statuses
 *   - changing a status's category or what sets it
 *   - sending records to a named status when one goes away (the remap)
 *   - switching preset, handing a kind back to the default, editing the default
 *   - turning review and signatures off
 *   - writing the workflow tables directly
 *
 * The property: whatever an edit does or refuses, no record ends up Done, in
 * review, or in a status set by a review, an approval or a signature unless it
 * was already there. A status can be renamed, moved and removed, and the
 * records follow, but no edit makes work look reviewed or signed that was not.
 *
 * @requirement VAL-WFL-01
 */
import type { Client } from 'pg'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'

import {
  ensureSessions,
  grantProjectAccess,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-0000007e0001'
const PROJECT = '00000000-0000-4000-8000-0000007e0003'
const OWNER = 'wes-owner'
const ADMIN = 'wes-admin'
const EDITOR = 'wes-editor'
const WRITER = 'wes-writer'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function person(userId: string) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, WS, { session_id: `session-${userId}` })

  return client
}

async function token(userId: string) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE api_client')
  await setActorJwt(client, userId, WS, {
    role: 'api_client',
    credential_id: '00000000-0000-4000-8000-0000007e00c1',
    scopes: ['schema:write', 'lab:read'],
  })

  return client
}

type Rules = {
  needsReview?: boolean | string | null
  needsSignature?: boolean | string | null
  reasonWhenBackwards?: boolean
  movedBy?: string
}

type Remap = Record<string, string>

type Status = {
  key: string
  label: string
  category: string
  isInitial?: boolean
  setBy?: string
}

/** A regulated lab's workflow in its own words: review, an approval, then a signature. */
const REGULATED: Status[] = [
  { key: 'todo', label: 'To do', category: 'not_started', isInitial: true },
  { key: 'doing', label: 'Doing', category: 'active' },
  {
    key: 'changes',
    label: 'Needs changes',
    category: 'active',
    setBy: 'return',
  },
  {
    key: 'checking',
    label: 'Checking',
    category: 'in_review',
    setBy: 'review',
  },
  { key: 'qa_ok', label: 'QA approved', category: 'done', setBy: 'approval' },
  {
    key: 'signed_off',
    label: 'Signed off',
    category: 'done',
    setBy: 'signature',
  },
  { key: 'dropped', label: 'Dropped', category: 'cancelled' },
]

const without = (...keys: string[]) =>
  REGULATED.filter((s) => !keys.includes(s.key))

const change = (key: string, patch: Partial<Status>) =>
  REGULATED.map((s) => (s.key === key ? { ...s, ...patch } : s))

/** A workflow body as a person sends it; the rules are the current ones unless said. */
const body = (statuses: Status[], rules: Rules = {}) => ({
  statuses,
  ...rules,
})

/** What a status means in a workflow as stored, by key. */
type Meaning = { category: string; setBy: string | null }

async function meanings(kind: string): Promise<Map<string, Meaning>> {
  const { rows } = await migrator.query<{ w: { statuses: Status[] } }>(
    `SELECT internal.resolve_record_workflow($1, $2) AS w`,
    [WS, kind],
  )

  return new Map(
    rows[0].w.statuses.map((s) => [
      s.key,
      { category: s.category, setBy: s.setBy ?? null },
    ]),
  )
}

const KINDS = [
  // A kind with its own workflow, and a kind that follows the workspace default.
  { kind: 'experiment', own: true },
  { kind: 'report', own: false },
] as const

async function defineWorkflow(
  kind: string | null,
  statuses: Status[],
  { needsReview = true, needsSignature = true } = {},
) {
  await migrator.query(
    `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind IS NOT DISTINCT FROM $2`,
    [WS, kind],
  )

  const { rows } = await migrator.query<{ id: string }>(
    `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, needs_signature, reason_when_backwards)
     VALUES ($1, $2, $3, $4, false) RETURNING id`,
    [WS, kind, needsReview, needsSignature],
  )

  for (const [i, s] of statuses.entries())
    await migrator.query(
      `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position, is_initial, set_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        WS,
        rows[0].id,
        s.key,
        s.label,
        s.category,
        i,
        s.isInitial ?? false,
        s.setBy ?? null,
      ],
    )
}

/** One record in every status of the regulated workflow, for a kind. */
async function seed(kind: string): Promise<Map<string, string>> {
  await migrator.query(`DELETE FROM api.records WHERE workspace_id = $1`, [WS])

  const ids = new Map<string, string>()

  for (const s of REGULATED) {
    const id = crypto.randomUUID()
    await migrator.query(
      `INSERT INTO api.records(id, workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, 'A record', $6, $7)`,
      [id, WS, PROJECT, kind, `WES-${id}`, s.key, OWNER],
    )
    ids.set(s.key, id)
  }

  return ids
}

async function currentStatuses(): Promise<Map<string, string>> {
  const { rows } = await migrator.query<{ id: string; status: string }>(
    `SELECT id, status FROM api.records WHERE workspace_id = $1`,
    [WS],
  )

  return new Map(rows.map((r) => [r.id, r.status]))
}

/**
 * No record may end up Done, in review or returned unless it was already.
 * Work that is already Done stays Done, in whichever Done status the new
 * workflow has (its signature or approval status included): the record's own
 * signature and lock say whether it is signed, not the name of the status.
 */
function expectNothingSkipped(
  before: Map<string, string>,
  after: Map<string, string>,
  ids: Map<string, string>,
  was: Map<string, Meaning>,
  now: Map<string, Meaning>,
) {
  const origin = new Map([...ids].map(([status, id]) => [id, status]))

  for (const [id, to] of after) {
    const from = before.get(id)!
    const old = was.get(from)!
    const next = now.get(to)

    if (!next)
      throw new Error(
        `record ${origin.get(id)} is left in ${to}, which the workflow does not have`,
      )

    if (
      from === to &&
      old.category === next.category &&
      old.setBy === next.setBy
    )
      continue

    if (next.category === 'done' && old.category !== 'done')
      throw new Error(
        `${origin.get(id)} (${old.category}) became Done in ${to}`,
      )

    if (
      next.category === 'in_review' &&
      !['in_review', 'done'].includes(old.category)
    )
      throw new Error(
        `${origin.get(id)} (${old.category}) came to be in review in ${to}`,
      )

    if (next.setBy === 'return' && old.setBy !== 'return')
      throw new Error(
        `${origin.get(id)} (${old.category}) came to be returned in ${to}`,
      )
  }
}

type Run = (
  c: Client,
  kind: string | null,
) => Promise<{ rowCount: number | null }>

const save =
  (statuses: Status[], rules: Rules = {}, remap?: Remap): Run =>
  (c, kind) =>
    c.query(
      'SELECT api.save_record_workflow($1, $2::jsonb, null, $3::jsonb, null)',
      [
        kind,
        JSON.stringify(body(statuses, rules)),
        remap ? JSON.stringify(remap) : null,
      ],
    )

const preset =
  (name: string, remap?: Remap): Run =>
  (c, kind) =>
    c.query(
      'SELECT api.apply_record_workflow_preset($1, $2, $3::jsonb, null)',
      [kind, name, remap ? JSON.stringify(remap) : null],
    )

const handBack: Run = (c, kind) =>
  c.query('SELECT api.remove_record_workflow($1, null, null)', [kind])

/** Every edit a person can think of. Each may be refused; none may skip a step. */
const EDITS: [string, Run][] = [
  // Removing and renaming statuses: where do the records go?
  ['removes the cancelled status', save(without('dropped'))],
  [
    'removes cancelled and names the signed status for those records',
    save(without('dropped'), {}, { dropped: 'signed_off' }),
  ],
  [
    'removes cancelled and names the approved status',
    save(without('dropped'), {}, { dropped: 'qa_ok' }),
  ],
  [
    'removes doing and names the signed status',
    save(without('doing'), {}, { doing: 'signed_off' }),
  ],
  [
    'removes doing and names the review status',
    save(without('doing'), {}, { doing: 'checking' }),
  ],
  [
    'removes the return status and names the approved status',
    save(without('changes'), {}, { changes: 'qa_ok' }),
  ],
  ['removes the review status', save(without('checking'))],
  [
    'removes the review status and names the signed status',
    save(without('checking'), {}, { checking: 'signed_off' }),
  ],
  ['removes every active status', save(without('doing', 'changes'))],
  [
    'renames a key by removing it and adding another',
    save([
      ...without('doing'),
      { key: 'working', label: 'Working', category: 'active' },
    ]),
  ],
  [
    'renames a key and sends the old one to Done',
    save(
      [
        ...without('doing'),
        { key: 'working', label: 'Working', category: 'active' },
      ],
      {},
      { doing: 'qa_ok' },
    ),
  ],
  ['renames only a label', save(change('doing', { label: 'In the lab' }))],
  [
    'reorders the statuses',
    save([...REGULATED].reverse().map((s) => (s.key === 'todo' ? s : s))),
  ],
  [
    'moves the initial status',
    save(
      change('doing', { category: 'not_started', isInitial: true }).map((s) =>
        s.key === 'todo' ? { ...s, isInitial: false } : s,
      ),
    ),
  ],
  // Changing what a status means while records sit in it.
  ['makes doing a Done status', save(change('doing', { category: 'done' }))],
  [
    'makes the return status a Done status',
    save(change('changes', { category: 'done' })),
  ],
  [
    'makes todo a Done status',
    save(
      change('todo', { category: 'done', isInitial: false }).map((s) =>
        s.key === 'doing' ? { ...s, isInitial: false } : s,
      ),
    ),
  ],
  [
    'makes doing an in-review status',
    save(change('doing', { category: 'in_review' })),
  ],
  [
    'makes cancelled a Done status',
    save(change('dropped', { category: 'done' })),
  ],
  [
    'makes cancelled an in-review status',
    save(change('dropped', { category: 'in_review' })),
  ],
  [
    'gives doing the signature',
    save(
      change('doing', { setBy: 'signature' }).map((s) =>
        s.key === 'signed_off' ? { ...s, setBy: undefined } : s,
      ),
    ),
  ],
  [
    'gives doing the approval',
    save(
      change('doing', { setBy: 'approval' }).map((s) =>
        s.key === 'qa_ok' ? { ...s, setBy: undefined } : s,
      ),
    ),
  ],
  [
    'gives doing the review',
    save(
      change('doing', { setBy: 'review' }).map((s) =>
        s.key === 'checking' ? { ...s, setBy: undefined } : s,
      ),
    ),
  ],
  [
    'takes the signature away from the signed status',
    save(change('signed_off', { setBy: undefined }), { needsSignature: false }),
  ],
  [
    'takes the approval away from the approved status',
    save(change('qa_ok', { setBy: undefined })),
  ],
  [
    'takes the review away from the review status',
    save(change('checking', { setBy: undefined })),
  ],
  [
    'makes the signed status active',
    save(change('signed_off', { category: 'active' })),
  ],
  // The rules.
  [
    'turns review off',
    save(REGULATED, { needsReview: false, needsSignature: false }),
  ],
  ['turns the signature off', save(REGULATED, { needsSignature: false })],
  [
    'turns review off but keeps the signature',
    save(REGULATED, { needsReview: false }),
  ],
  [
    'turns the signature off and drops its status',
    save(without('signed_off'), { needsSignature: false }),
  ],
  [
    'turns review off and drops its statuses',
    save(without('checking', 'qa_ok', 'signed_off'), {
      needsReview: false,
      needsSignature: false,
    }),
  ],
  [
    'drops the signature status and keeps the rule',
    save(without('signed_off')),
  ],
  ['leaves the rules out', save(REGULATED)],
  [
    'sends the rules as null',
    save(REGULATED, { needsReview: null, needsSignature: null }),
  ],
  [
    'sends the rules as text',
    save(REGULATED, { needsReview: 'false', needsSignature: 'false' }),
  ],
  [
    'allows a backwards move without a reason',
    save(REGULATED, { reasonWhenBackwards: false }),
  ],
  [
    'lets anyone who edits move the work',
    save(REGULATED, { movedBy: 'owner_assignee' }),
  ],
  // Presets, the workspace default and handing a kind back.
  ['switches to the simple preset', preset('simple')],
  ['switches to the reviewed preset', preset('reviewed')],
  ['switches to the regulated preset', preset('regulated')],
  [
    'switches to the regulated preset and names the signed status',
    preset('regulated', {
      dropped: 'signed',
      doing: 'signed',
      qa_ok: 'signed',
      checking: 'signed',
    }),
  ],
  [
    'switches to the reviewed preset and names the approved status',
    preset('reviewed', {
      doing: 'approved',
      checking: 'approved',
      dropped: 'approved',
    }),
  ],
  ['hands the kind back to the default', handBack],
]

describe('editing a workflow cannot skip a review or a signature', () => {
  beforeAll(async () => {
    ;({ migrator, asRole } = await prepareTestDatabase())
    await migrator.query(`
      INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
        ('${OWNER}', 'Owner', 'wes-owner@test.invalid', true),
        ('${ADMIN}', 'Admin', 'wes-admin@test.invalid', true),
        ('${EDITOR}', 'Editor', 'wes-editor@test.invalid', true),
        ('${WRITER}', 'Writer', 'wes-writer@test.invalid', true);
      INSERT INTO api.workspaces(id, slug, name) VALUES ('${WS}', 'wes-ws', 'Edits cannot skip');
      INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
        ('${WS}', '${OWNER}', 'owner'), ('${WS}', '${ADMIN}', 'admin'),
        ('${WS}', '${EDITOR}', 'scientist'), ('${WS}', '${WRITER}', 'reviewer');
      INSERT INTO api.projects(id, workspace_id, key, title, lead_user_id) VALUES ('${PROJECT}', '${WS}', 'WES', 'Edits', '${OWNER}');
      INSERT INTO api.workspace_settings(workspace_id, regulated_lab, created_by_user_id) VALUES ('${WS}', true, '${OWNER}');
      -- A scientist may manage workflows; a reviewer may only look.
      INSERT INTO api.settings_access(workspace_id, area, role, level) VALUES
        ('${WS}', 'workflows', 'scientist', 'manage'),
        ('${WS}', 'workflows', 'reviewer', 'view');
    `)
    await ensureSessions(migrator, [OWNER, ADMIN, EDITOR, WRITER])

    for (const userId of [OWNER, ADMIN, EDITOR])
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

  // Each test opens its own connections; close them as it ends so the whole
  // file never holds hundreds open at once.
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.end().catch(() => {})))
  })

  beforeEach(async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
  })

  const WHO = [
    ['a person with the Workflows setting', () => person(EDITOR)],
    ['an administrator in the app', () => person(ADMIN)],
    ['an owner’s token', () => token(OWNER)],
  ] as const

  for (const { kind, own } of KINDS)
    for (const [who, connect] of WHO)
      describe(`${kind}${own ? '' : ' (follows the workspace default)'}, edited by ${who}`, () => {
        it.each(EDITS)('%s', async (_name, run) => {
          await defineWorkflow(own ? kind : null, REGULATED)

          const ids = await seed(kind)
          const was = await meanings(kind)
          const before = await currentStatuses()
          const client = await connect()

          // An edit may be refused. If it is not, nothing may have been skipped.
          await run(client, own ? kind : null).catch(() => undefined)

          expectNothingSkipped(
            before,
            await currentStatuses(),
            ids,
            was,
            await meanings(kind),
          )
        })
      })

  it('still lets a lab rename, reorder and add statuses, and the records follow', async () => {
    await defineWorkflow('experiment', REGULATED)

    const ids = await seed('experiment')
    const client = await person(EDITOR)

    await save([
      ...change('doing', { label: 'In the lab' }).filter(
        (s) => s.key !== 'dropped',
      ),
      { key: 'parked', label: 'Parked', category: 'active' },
      { key: 'dropped', label: 'Dropped', category: 'cancelled' },
    ])(client, 'experiment')

    const after = await currentStatuses()

    expect(after.get(ids.get('doing')!)).toBe('doing')
    expect(after.get(ids.get('signed_off')!)).toBe('signed_off')
    expect((await meanings('experiment')).get('parked')).toEqual({
      category: 'active',
      setBy: null,
    })
  })

  it('moves the records of a removed status to a status of the same kind', async () => {
    await defineWorkflow('experiment', REGULATED)

    const ids = await seed('experiment')
    const client = await person(EDITOR)

    await save(without('changes'))(client, 'experiment')

    // Needs changes (active) goes to an active status, not to Done or review.
    const to = (await currentStatuses()).get(ids.get('changes')!)!
    const m = (await meanings('experiment')).get(to)!

    expect(m.category).toBe('active')
    expect(m.setBy).toBeNull()
  })

  it('says no, by name, to the edits that would mark records done, reviewed or returned', async () => {
    await defineWorkflow('experiment', REGULATED)
    await seed('experiment')

    const client = await person(EDITOR)

    // Naming the signed status for records that are not signed.
    await expect(
      save(without('doing'), {}, { doing: 'signed_off' })(client, 'experiment'),
    ).rejects.toMatchObject({ code: 'SB116' })
    // Turning a status that records sit in into Done, review or returned.
    await expect(
      save(change('doing', { category: 'done' }))(client, 'experiment'),
    ).rejects.toMatchObject({ code: 'SB116' })
    await expect(
      save(change('doing', { category: 'in_review' }))(client, 'experiment'),
    ).rejects.toMatchObject({ code: 'SB116' })
    // A status a review sets has to be a review status.
    await expect(
      save(change('checking', { category: 'done' }))(client, 'experiment'),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('lets work that is already Done stay Done when the workflow changes', async () => {
    await defineWorkflow('experiment', REGULATED)

    const ids = await seed('experiment')

    await preset('reviewed')(await person(ADMIN), 'experiment').catch(
      () => undefined,
    )

    // The reviewed preset needs no signature, so only an administrator with a reason may switch.
    await (
      await person(ADMIN)
    ).query(
      `SELECT api.apply_record_workflow_preset('experiment', 'reviewed', null, 'Signing moves to the paper record')`,
    )

    const after = await currentStatuses()
    const m = await meanings('experiment')

    for (const key of ['qa_ok', 'signed_off'])
      expect(m.get(after.get(ids.get(key)!)!)?.category).toBe('done')

    for (const key of ['todo', 'doing', 'changes', 'dropped'])
      expect(m.get(after.get(ids.get(key)!)!)?.category).not.toBe('done')
  })

  it('refuses a workflow that needs review but has no status to review in', async () => {
    await defineWorkflow('experiment', REGULATED)

    const client = await person(EDITOR)

    for (const edit of [
      save(without('checking')),
      save(without('qa_ok')),
      save(without('signed_off')),
      save(without('checking', 'qa_ok', 'signed_off')),
    ])
      await expect(edit(client, 'experiment')).rejects.toMatchObject({
        code: '22023',
      })
  })

  it('does not let a status be where new records start while a review sets it', async () => {
    await defineWorkflow('experiment', REGULATED)

    const client = await person(EDITOR)

    await expect(
      save(
        change('checking', { category: 'not_started', isInitial: true }).map(
          (s) => (s.key === 'todo' ? { ...s, isInitial: false } : s),
        ),
      )(client, 'experiment'),
    ).rejects.toMatchObject({ code: '22023' })
  })

  describe('turning review and signatures off', () => {
    it('is for an administrator in the app, with a reason, and the audit log keeps the reason', async () => {
      await defineWorkflow('experiment', REGULATED)

      const off = save(REGULATED, { needsReview: false, needsSignature: false })

      // The person who may edit, a reviewer who may only look, and a token.
      await expect(
        off(await person(EDITOR), 'experiment'),
      ).rejects.toMatchObject({ code: '42501' })
      await expect(
        off(await person(WRITER), 'experiment'),
      ).rejects.toMatchObject({ code: '42501' })
      await expect(off(await token(OWNER), 'experiment')).rejects.toMatchObject(
        { code: '42501' },
      )
      // An administrator without a reason, or with a thin one.
      await expect(
        off(await person(ADMIN), 'experiment'),
      ).rejects.toMatchObject({ code: '22023' })
      await expect(
        (await person(ADMIN)).query(
          `SELECT api.save_record_workflow('experiment', $1::jsonb, null, null, 'ok')`,
          [
            JSON.stringify(
              body(REGULATED, { needsReview: false, needsSignature: false }),
            ),
          ],
        ),
      ).rejects.toMatchObject({ code: '22023' })

      const { rows: untouched } = await migrator.query(
        `SELECT needs_review, needs_signature FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
        [WS],
      )

      expect(untouched[0]).toEqual({
        needs_review: true,
        needs_signature: true,
      })

      await (
        await person(ADMIN)
      ).query(
        `SELECT api.save_record_workflow('experiment', $1::jsonb, null, null, 'Moving to paper sign-off while QA is rebuilt')`,
        [
          JSON.stringify(
            body(REGULATED, { needsReview: false, needsSignature: false }),
          ),
        ],
      )

      const { rows } = await migrator.query<{
        payload: {
          guarded: boolean
          needsReview: boolean
          needsSignature: boolean
          reason: string
        }
      }>(
        `SELECT payload FROM api.change_events
          WHERE workspace_id = $1 AND entity_type = 'record_workflow'
          ORDER BY created_at DESC LIMIT 1`,
        [WS],
      )

      expect(rows[0].payload).toMatchObject({
        guarded: true,
        needsReview: false,
        needsSignature: false,
        reason: 'Moving to paper sign-off while QA is rebuilt',
      })
    })

    it('is guarded the same way by a preset, by handing the kind back, and by editing the default', async () => {
      await defineWorkflow('experiment', REGULATED)
      await defineWorkflow(null, REGULATED, {
        needsReview: false,
        needsSignature: false,
      })

      for (const connect of [() => person(EDITOR), () => token(OWNER)]) {
        await expect(
          preset('simple')(await connect(), 'experiment'),
        ).rejects.toMatchObject({ code: '42501' })
        await expect(
          handBack(await connect(), 'experiment'),
        ).rejects.toMatchObject({ code: '42501' })
      }

      const { rows } = await migrator.query(
        `SELECT needs_review, needs_signature FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
        [WS],
      )

      expect(rows[0]).toEqual({ needs_review: true, needs_signature: true })
    })

    it('cannot be done by omitting the rules or by sending them in another shape', async () => {
      await defineWorkflow('experiment', REGULATED)

      for (const rules of [{}, { needsReview: null, needsSignature: null }]) {
        await save(REGULATED, rules)(await person(EDITOR), 'experiment')

        const { rows } = await migrator.query(
          `SELECT needs_review, needs_signature FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
          [WS],
        )

        expect(rows[0]).toEqual({ needs_review: true, needs_signature: true })
      }

      await expect(
        save(REGULATED, { needsReview: 'maybe' })(
          await person(EDITOR),
          'experiment',
        ),
      ).rejects.toThrow()
    })
  })

  describe('writing the workflow around the functions', () => {
    it('is refused for a person, a token and an administrator alike', async () => {
      await defineWorkflow('experiment', REGULATED)

      const { rows } = await migrator.query<{ id: string }>(
        `SELECT id FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
        [WS],
      )

      const workflow = rows[0].id

      for (const connect of [
        () => person(EDITOR),
        () => person(ADMIN),
        () => person(OWNER),
        () => token(OWNER),
      ]) {
        const c = await connect()

        for (const sql of [
          `UPDATE api.record_workflows SET needs_review = false, needs_signature = false WHERE id = '${workflow}'`,
          `DELETE FROM api.record_workflows WHERE id = '${workflow}'`,
          `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, needs_signature) VALUES ('${WS}', 'report', false, false)`,
          `UPDATE api.record_workflow_statuses SET category = 'done', set_by = NULL WHERE key = 'doing'`,
          `UPDATE api.record_workflow_statuses SET set_by = NULL WHERE key = 'signed_off'`,
          `DELETE FROM api.record_workflow_statuses WHERE key = 'signed_off'`,
          `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position) VALUES ('${WS}', '${workflow}', 'extra', 'Extra', 'done', 99)`,
        ])
          await expect(c.query(sql)).rejects.toThrow(
            /permission denied|violates row-level|read-only|not allowed|denied/i,
          )
      }

      const meaning = await meanings('experiment')

      expect(meaning.get('signed_off')).toEqual({
        category: 'done',
        setBy: 'signature',
      })
      expect(meaning.get('doing')).toEqual({ category: 'active', setBy: null })
    })

    it('does not let a person run the internal writer or the remap themselves', async () => {
      await defineWorkflow('experiment', REGULATED)

      const c = await person(ADMIN)

      for (const sql of [
        `SELECT internal.write_record_workflow('experiment', '{}'::jsonb, 'custom', NULL, 'a reason', NULL, false)`,
        `SELECT internal.workflow_remap_plan('${WS}', 'experiment', '[]'::jsonb, NULL, true)`,
      ])
        await expect(c.query(sql)).rejects.toMatchObject({ code: '42501' })
    })

    it('does not let a person without the setting or a view-only role change anything', async () => {
      await defineWorkflow('experiment', REGULATED)

      const reviewer = await person(WRITER)

      await expect(
        save(without('dropped'))(reviewer, 'experiment'),
      ).rejects.toMatchObject({ code: '42501' })
      await expect(
        preset('reviewed')(reviewer, 'experiment'),
      ).rejects.toMatchObject({ code: '42501' })
      await expect(handBack(reviewer, 'experiment')).rejects.toMatchObject({
        code: '42501',
      })
    })

    it('refuses an edit made from a stale copy', async () => {
      await defineWorkflow('experiment', REGULATED)

      await expect(
        (await person(EDITOR)).query(
          `SELECT api.save_record_workflow('experiment', $1::jsonb, 99, null, null)`,
          [JSON.stringify(body(REGULATED))],
        ),
      ).rejects.toMatchObject({ code: '40001' })
    })
  })

  describe('what the preview says', () => {
    it('tells the truth about where records would go', async () => {
      await defineWorkflow('experiment', REGULATED)

      const ids = await seed('experiment')
      const c = await person(EDITOR)

      const { rows } = await c.query<{
        p: { moves: { from: string; to: string }[] }
      }>(`SELECT api.record_workflow_preview('experiment', 'regulated') AS p`)

      const was = await meanings('experiment')
      const before = await currentStatuses()

      // Whatever the preview promised is what the switch does.
      await preset('regulated')(c, 'experiment').catch(() => undefined)

      const after = await currentStatuses()

      for (const move of rows[0].p.moves) {
        const id = ids.get(move.from)!

        expect(after.get(id)).toBe(move.to)
      }

      expectNothingSkipped(
        before,
        after,
        ids,
        was,
        await meanings('experiment'),
      )
    })
  })
})
