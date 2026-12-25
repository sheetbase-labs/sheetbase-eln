import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Browser, Locator, Page } from 'playwright/test'

import { signInAsDesignUser } from '../../visual/sign-in'

config({ path: ['.env.local', '.env'] })

export const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

/**
 * Journeys that swap the shared workspace's experiment workflow hold this
 * lock for the whole file, and a journey that needs the built-in experiment
 * statuses holds it while it runs, so a shard never mixes the two.
 */
const EXPERIMENT_WORKFLOW_LOCK = 735700200

async function lockExperimentWorkflow(): Promise<Client> {
  const lock = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })
  await lock.connect()
  await lock.query('select pg_advisory_lock($1)', [EXPERIMENT_WORKFLOW_LOCK])

  return lock
}

/** Call at the top of a file that changes the experiment workflow. */
export function holdExperimentWorkflow(): void {
  let lock: Client | undefined

  test.beforeAll(async () => {
    test.setTimeout(900_000)
    lock = await lockExperimentWorkflow()
  })

  test.afterAll(async () => {
    await lock?.end()
  })
}

/** Runs work while no journey has the experiment workflow swapped. */
export async function withBuiltInExperimentWorkflow<T>(
  work: () => Promise<T>,
): Promise<T> {
  const lock = await lockExperimentWorkflow()
  try {
    return await work()
  } finally {
    await lock.end()
  }
}

export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}`
}

/**
 * Waits until the page has stopped changing: its text is the same for
 * `stableMs`, or `maxMs` has passed. A fixed sleep after a page opens always
 * costs its full length; this returns as soon as the page is quiet, and
 * waits no longer than the sleep it replaces when the page keeps changing.
 */
export async function waitForSettled(
  page: Page,
  { maxMs = 1500, stableMs = 300 }: { maxMs?: number; stableMs?: number } = {},
): Promise<void> {
  const started = Date.now()
  let last = ''
  let since = started

  while (Date.now() - started < maxMs) {
    const text = await page
      .locator('body')
      .innerText({ timeout: 2_000 })
      .catch(() => '')
    const busy = await page
      .locator('[aria-busy="true"]')
      .count()
      .catch(() => 0)

    if (text !== last || busy > 0) {
      last = text
      since = Date.now()
    } else if (Date.now() - since >= stableMs) {
      return
    }

    await page.waitForTimeout(100)
  }
}

export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('main *, [role="dialog"] *'))
        .slice(0, 200)
        .some((el) =>
          Object.keys(el).some((k) => k.startsWith('__reactProps')),
        ),
    undefined,
    { timeout: 30_000 },
  )
}

async function loadServed(page: Page, load: () => Promise<unknown>) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await load()
    const offline = await page
      .getByRole('heading', { name: 'You are offline' })
      .isVisible()
    if (!offline) break
  }
  await waitForHydration(page)
}

export async function reload(page: Page): Promise<void> {
  await loadServed(page, () => page.reload())
}

export async function expectCited(page: Page): Promise<void> {
  const cited = page.getByText('Cited in a notebook').first()
  const refused = page.getByText('Couldn’t cite').first()
  await expect(cited.or(refused)).toBeVisible({ timeout: 30_000 })
  await expect(cited).toBeVisible()
}

export async function open(page: Page, url: string): Promise<void> {
  await loadServed(page, () => page.goto(url))
}

export async function signIn(page: Page): Promise<void> {
  await signInAsDesignUser(page, DESIGN_USER)
}

export async function pickRecord(
  page: Page,
  field: Locator,
  option: string | RegExp | { id: string } | 'first',
  timeout?: number,
): Promise<string | null> {
  await field.click({ timeout })
  const list = page.getByRole('dialog').last()
  const row =
    option === 'first'
      ? list.getByRole('option').first()
      : typeof option === 'object' && !(option instanceof RegExp)
        ? list.locator(`[data-option-id="${option.id}"]`)
        : list.getByRole('option', { name: option }).first()
  const id = await row.getAttribute('data-option-id', { timeout })
  await row.click({ timeout })
  return id
}

export async function openTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true })
  const more = page.getByRole('button', { name: 'More tabs' })
  await tab.or(more).first().waitFor()
  if ((await tab.count()) > 0) {
    await tab.click()
    return
  }
  await more.click()
  await page.getByRole('menuitem', { name }).click()
}

export async function splitRight(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /^More actions for/ })
    .first()
    .click()
  await page.getByRole('menuitem', { name: /^Split right/ }).click()
}

export async function createProject(
  page: Page,
  title: string,
): Promise<string> {
  await open(page, '/projects?new=true')
  await waitForHydration(page)
  await page
    .getByLabel(/^title|^name/i)
    .first()
    .fill(title)
  await page.getByRole('button', { name: /^create/i }).click()
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/)
  return new URL(page.url()).pathname
}

export async function createExperiment(
  page: Page,
  projectPath: string,
  title: string,
): Promise<string> {
  const projectId = projectPath.split('/').pop() ?? ''
  await open(page, `/experiments/new?project=${projectId}`)

  await page.getByLabel(/^title/i).fill(title)
  await expect(page.getByRole('button', { name: /create draft/i })).toBeEnabled(
    { timeout: 30_000 },
  )
  await page.getByRole('button', { name: /create draft/i }).click()

  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/, {
    timeout: 30_000,
  })
  // The address changes while the old form is still on screen. A click in
  // that moment lands on the form's header, which is replaced a beat later
  // and the click is lost, so wait until the notebook itself is showing.
  await expect(
    page.getByRole('textbox', { name: 'Notebook title' }),
  ).toHaveValue(title, { timeout: 30_000 })
  return new URL(page.url()).pathname.split('/')[2] ?? ''
}

export async function ensureEffectiveProtocol(
  protocolRecordId: string,
): Promise<void> {
  const connectionString = process.env.MIGRATION_DATABASE_URL
  if (!connectionString) throw new Error('MIGRATION_DATABASE_URL is required')
  const client = new Client({ connectionString })
  await client.connect()
  try {
    await client.query(
      `insert into api.protocol_versions
         (id, workspace_id, protocol_record_id, version, status, reason,
          change_summary, effective_at, created_by_user_id, updated_by_user_id)
       select gen_random_uuid(), r.workspace_id, r.id, 1, 'effective',
              'Journey fixture', 'Journey fixture', now(), $2, $2
         from api.records r
        where r.id = $1
          and not exists (
            select 1 from api.protocol_versions v
             where v.protocol_record_id = r.id and v.status = 'effective')
        on conflict (protocol_record_id, version) do nothing`,
      [protocolRecordId, DESIGN_USER],
    )
  } finally {
    await client.end()
  }
}

export function action(page: Page, name: RegExp | string): Locator {
  return page
    .getByRole('link', { name })
    .or(page.getByRole('button', { name }))
    .first()
}

export async function withAdminDb<T>(
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const connectionString = process.env.MIGRATION_DATABASE_URL
  if (!connectionString) throw new Error('MIGRATION_DATABASE_URL is required')
  const client = new Client({ connectionString })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}

export interface FixtureUser {
  id: string
  name: string
}

export async function createUser(name: string): Promise<FixtureUser> {
  const id = `journey-${Math.random().toString(36).slice(2, 10)}`
  await withAdminDb((db) =>
    db.query(
      `insert into internal."user"(id, name, email, "emailVerified")
       values ($1, $2, $1 || '@sheetbase.test', true)`,
      [id, name],
    ),
  )
  return { id, name }
}

export async function createWorkspace(
  owner: FixtureUser,
  name: string,
  options: { setUp?: boolean } = {},
): Promise<string> {
  const workspaceId = crypto.randomUUID()
  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.workspaces(id, slug, name) values ($1::uuid, $1::uuid::text, $2)`,
      [workspaceId, name],
    )
    await db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role) values ($1, $2, 'owner')`,
      [workspaceId, owner.id],
    )
    await db.query(
      `insert into api.workspace_settings(workspace_id, timezone, created_by_user_id, setup_completed_at)
       values ($1, 'Europe/London', $2, case when $3::boolean then now() end)`,
      [workspaceId, owner.id, options.setUp ?? false],
    )
  })
  return workspaceId
}

export async function signInAs(page: Page, user: FixtureUser): Promise<void> {
  await signInAsDesignUser(page, user.id)
}

/**
 * Sign in as a new person who can do what the design user can, in the design
 * workspace. Specs that change what a list remembers (sort, filters, groups)
 * or run bulk work use this, so another journey signed in as the design user
 * can't save over their view or pick up their background tasks.
 */
export async function signInAsNewPerson(
  page: Page,
  name = 'Journey person',
): Promise<FixtureUser> {
  const user = await createUser(name)

  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role)
       values ('00000000-0000-4000-8000-000000000300',$1,'owner')`,
      [user.id],
    ),
  )
  // The same projects the design user is on, so the lists show the same
  // seeded records.
  await withAdminDb((db) =>
    db.query(
      `insert into api.project_access(workspace_id, project_id, user_id, access_level, granted_by_user_id,
                                      can_view, can_edit, can_review, client_portal, can_manage, project_role)
       select workspace_id, project_id, $1, access_level, granted_by_user_id,
              can_view, can_edit, can_review, client_portal, can_manage, project_role
         from api.project_access where user_id = $2 and group_id is null`,
      [user.id, DESIGN_USER],
    ),
  )
  await signInAs(page, user)

  return user
}

export async function createPublishedModel(name: string): Promise<void> {
  await withAdminDb(async (db) => {
    const key = `journey_${Math.random().toString(36).slice(2, 10)}`
    const definition = await db.query<{ id: string }>(
      `insert into api.dataset_schema_definitions(workspace_id, key, name, lifecycle)
       values ('00000000-0000-4000-8000-000000000300', $1, $2, 'active') returning id`,
      [key, name],
    )
    const version = await db.query<{ id: string }>(
      `insert into api.dataset_schema_versions(schema_id, "version", lifecycle)
       values ($1, 1, 'draft') returning id`,
      [definition.rows[0]?.id],
    )
    await db.query(
      `insert into api.dataset_schema_version_fields
         (schema_version_id, field_id, key, label, logical_type, display_order)
       values ($1, gen_random_uuid(), 'note', 'Note', 'text', 1)`,
      [version.rows[0]?.id],
    )
    await db.query(
      `update api.dataset_schema_versions set lifecycle = 'active' where id = $1`,
      [version.rows[0]?.id],
    )
  })
}

export async function createCertifiedSigner(
  owner: Page,
  browser: Browser,
  baseURL: string | undefined,
  name: string,
  password: string,
): Promise<{ user: FixtureUser; page: Page; close: () => Promise<void> }> {
  const user = await createUser(name)

  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role)
       values ('00000000-0000-4000-8000-000000000300',$1,'member')`,
      [user.id],
    ),
  )

  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()

  await signInAs(page, user)
  await open(page, '/settings/account/signature')

  const cookies = await context.cookies()
  const { createAuth } = await import('#/lib/auth')
  const { drizzle } = await import('drizzle-orm/node-postgres')
  const schema = await import('#/db/schema')

  await withAdminDb((client) =>
    createAuth(drizzle(client, { schema })).api.setPassword({
      headers: new Headers({
        cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; '),
      }),
      body: { newPassword: password },
    }),
  )
  await page
    .getByRole('button', { name: 'Request identity verification', exact: true })
    .click()
  await expect(
    page.getByText('Awaiting independent admin verification.'),
  ).toBeVisible()

  await signIn(owner)
  await open(owner, '/settings/workspace/signatures')
  await owner.getByText(`Verify ${user.name} independently`).click()
  await owner
    .getByLabel('Independently verified email')
    .fill(`${user.id}@sheetbase.test`)
  await owner
    .getByRole('checkbox', { name: /I have independently confirmed/ })
    .check()
  await owner.getByRole('button', { name: 'Confirm verified identity' }).click()

  await open(page, '/settings/account/signature')
  await page
    .getByRole('checkbox', { name: 'I have read and agree to this statement' })
    .check()
  await page.getByLabel(/Enter your signing password to certify/).fill(password)
  await page.getByRole('button', { name: 'Certify signature' }).click()
  await expect(
    page.getByRole('button', { name: 'Try a practice signature' }),
  ).toBeVisible()

  return { user, page, close: () => context.close() }
}

/**
 * A test that deletes a whole workspace races the app's own background jobs
 * (the plugin reindex writes to records while the delete takes their locks),
 * and Postgres ends one of the two with a deadlock. The delete is a whole
 * transaction, so it is safe to run again once the other has finished.
 */
export async function retryOnDeadlock<T>(
  run: () => Promise<T>,
  attempts = 5,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run()
    } catch (error) {
      const deadlock =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '40P01'

      if (!deadlock || attempt >= attempts) throw error

      await new Promise((resolve) => setTimeout(resolve, 250 * attempt))
    }
  }
}
