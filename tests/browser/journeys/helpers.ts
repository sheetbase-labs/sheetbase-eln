import { config } from 'dotenv'
import { Client } from 'pg'
import { expect } from 'playwright/test'
import type { Browser, Locator, Page } from 'playwright/test'

import { signInAsDesignUser } from '../../visual/sign-in'

config({ path: ['.env.local', '.env'] })

/** Gareth owns the seeded design workspace the journeys run against. */
export const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

/** A name no seeded row uses, so a journey finds exactly what it created. */
export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}`
}

/**
 * Wait until React has attached to the server-rendered page. A fill or click
 * that lands before hydration is lost (the form resets, the click is inert),
 * so every journey navigates through `open` rather than `page.goto`.
 */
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

/**
 * Load a page, and load it again if the app's service worker answered with its
 * offline page. The worker gives up when the server takes over five seconds to
 * respond, and a development server compiling a route for the first time can
 * be that slow once. The server keeps working after the worker gives up, so
 * the next load is quick.
 */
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

/** Reload and wait for the page to be interactive. */
export async function reload(page: Page): Promise<void> {
  await loadServed(page, () => page.reload())
}

/**
 * Wait for the toast that follows pressing Cite. Citing is a chain of requests
 * (read the notebook, compose the analysis, insert the block, freeze it, record
 * the citation) and the toast only shows after the last one, so the first run
 * of each route on a cold dev server can outlast the default 5 second wait.
 * Wait for either outcome with room for that, so a real refusal fails at once
 * with its own toast instead of looking like a missing success toast.
 */
export async function expectCited(page: Page): Promise<void> {
  const cited = page.getByText('Cited in a notebook').first()
  const refused = page.getByText('Couldn’t cite').first()
  await expect(cited.or(refused)).toBeVisible({ timeout: 30_000 })
  await expect(cited).toBeVisible()
}

/** Navigate and wait for the page to be interactive. */
export async function open(page: Page, url: string): Promise<void> {
  await loadServed(page, () => page.goto(url))
}

export async function signIn(page: Page): Promise<void> {
  await signInAsDesignUser(page, DESIGN_USER)
}

/**
 * Choose a row in a record picker: click the field, then the row, matched by
 * its text, by its record id, or `first` for whichever the picker lists first.
 */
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

/**
 * Open a tab by its name. In a narrow panel (the inspector) the tabs that do
 * not fit sit in a More menu, so the tab is chosen from there when it is not
 * in the row.
 */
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

/** Create a project through the New project dialog and return its page URL. */
/** Split the focused pane to the right through its more-actions menu. */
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

/** Create a blank draft experiment in a project and land on its page. */
export async function createExperiment(
  page: Page,
  projectPath: string,
  title: string,
): Promise<string> {
  const projectId = projectPath.split('/').pop() ?? ''
  await open(page, `/experiments/new?project=${projectId}`)
  // The title is typed once: the box stays closed until the page is live, and
  // Create draft opens once the project lists are read.
  await page.getByLabel(/^title/i).fill(title)
  await expect(page.getByRole('button', { name: /create draft/i })).toBeEnabled(
    { timeout: 30_000 },
  )
  await page.getByRole('button', { name: /create draft/i }).click()
  // Creating a draft is a server round trip that compiles its handlers on first
  // use under the dev server, so it can outlast the default 5s assertion.
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/, {
    timeout: 30_000,
  })
  return new URL(page.url()).pathname.split('/')[2] ?? ''
}

/**
 * Give a design protocol an effective version, which the seed leaves out (its
 * one frozen version is in review), so a journey can start an experiment from
 * it. Idempotent: an existing version is left alone.
 */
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

/** A Button-styled link is announced as a button; a plain link as a link. */
export function action(page: Page, name: RegExp | string): Locator {
  return page
    .getByRole('link', { name })
    .or(page.getByRole('button', { name }))
    .first()
}

/** A database connection that bypasses row security, for fixtures only. */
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

/** Create a signed-in-able account that belongs to no workspace yet. */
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

/**
 * An empty workspace with one owner, the state a founder signs up into. Lab
 * setup opens on it until `setUp` marks it done.
 */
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

/** Sign a fixture user in as the browser's session. */
export async function signInAs(page: Page, user: FixtureUser): Promise<void> {
  await signInAsDesignUser(page, user.id)
}

/**
 * A published model in the design workspace whose one field is optional, so a
 * single promoted column can fill a dataset built on it. A model whose other
 * fields are required cannot take a promotion of one column.
 */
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

/**
 * A reviewer who can sign: a member of the design workspace with a signing
 * password, verified independently by the workspace owner and certified. The
 * account and password are fixtures; verification and certification go
 * through the real screens.
 */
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
