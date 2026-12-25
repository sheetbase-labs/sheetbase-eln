import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../../visual/sign-in'
import { DESIGN_USER, open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(180_000)

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

interface Made {
  live: string
  other: string
  archived: string
  deleted: string
  title: string
}

async function makeRecords(): Promise<Made> {
  const title = uniqueName('Address host')

  return withAdminDb(async (db) => {
    const project = (
      await db.query<{ project_id: string }>(
        `select project_id from api.project_access
          where user_id = $1 and can_view and workspace_id = $2 limit 1`,
        [DESIGN_USER, WORKSPACE],
      )
    ).rows[0]?.project_id

    if (!project) throw new Error('the design user can view no project')

    const add = async (suffix: string, extra: string, name: string) =>
      (
        await db.query<{ id: string }>(
          `insert into api.records
             (workspace_id, project_id, kind, identifier, title, created_by_user_id ${extra})
           values ($1, $2, 'experiment', $3, $4, $5 ${extra ? ', now()' : ''})
           returning id`,
          [
            WORKSPACE,
            project,
            `ADR-${suffix}-${Date.now().toString(36)}`,
            name,
            DESIGN_USER,
          ],
        )
      ).rows[0].id

    const live = await add('L', '', title)
    const other = await add('O', '', `${title} neighbour`)
    const archived = await add('A', ', archived_at', `${title} archived`)
    const deleted = await add('D', ', deleted_at', `${title} deleted`)

    await db.query(
      `insert into api.record_links
         (source_record_id, target_record_id, target_kind, target_identifier, link_type, created_by_user_id)
       select $1::uuid, id, 'experiment', identifier, 'general', $3
         from api.records where id = $2`,
      [live, other, DESIGN_USER],
    )

    return { live, other, archived, deleted, title }
  })
}

async function makeToken(
  page: Page,
  name: string,
  scope: string,
): Promise<string> {
  await open(page, '/settings/account/api')

  await page
    .getByRole('button', { name: /New personal token|Create personal token/ })
    .first()
    .click()

  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('checkbox', { name: scope }).check()
  await dialog.getByRole('button', { name: 'Create token' }).click()
  await expect(page.getByText(`Copy the token for ${name}`)).toBeVisible()

  const secret = (
    await page
      .locator('code')
      .filter({ hasText: /^sb[a-z]?_[A-Za-z0-9_-]{16,}$/ })
      .first()
      .innerText()
  ).trim()

  const exchanged = await page.request.post('/api/token', {
    data: { credential: secret, scopes: [scope] },
  })

  expect(exchanged.status()).toBe(200)

  // SAFETY: the token route answers { token }.
  return ((await exchanged.json()) as { token: string }).token
}

function asData(page: Page, token: string | null, path: string) {
  const headers = token
    ? { accept: 'application/ld+json', authorization: `Bearer ${token}` }
    : { accept: 'application/ld+json' }

  return page.request.get(path, { headers, maxRedirects: 0 })
}

test('a record address is a page for a person and JSON-LD for a tool, with the same access rules', async ({
  browser,
  page,
}) => {
  const made = await makeRecords()
  await signIn(page)

  await test.step('signed out, the address asks for a sign-in and brings the person back', async () => {
    const stranger = await browser.newPage()
    await stranger.goto(`/records/${made.live}`)
    await expect(stranger).toHaveURL(/\/sign-in/)
    expect(new URL(stranger.url()).searchParams.get('next')).toBe(
      `/records/${made.live}`,
    )

    await signInAsDesignUser(stranger, DESIGN_USER)
    await stranger.goto(`/records/${made.live}`)
    await expect(stranger).toHaveURL(new RegExp(made.live))
    await expect(stranger.getByText(made.title).first()).toBeVisible({
      timeout: 30_000,
    })
    await stranger.close()
  })

  await test.step('signed in, the address opens the record', async () => {
    await open(page, `/records/${made.live}`)
    await expect(page).toHaveURL(new RegExp(made.live))
    await expect(page.getByText(made.title).first()).toBeVisible({
      timeout: 30_000,
    })
  })

  const token = await makeToken(page, 'Record address', 'projects:read')

  await test.step('a tool with a token gets JSON-LD and can follow a link', async () => {
    const response = await asData(page, token, `/records/${made.live}`)

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/ld+json')

    // SAFETY: the address answers the record document.
    const doc = (await response.json()) as {
      '@id': string
      title: string
      links: { address: string }[]
    }

    expect(doc.title).toBe(made.title)
    expect(doc['@id']).toMatch(new RegExp(`/records/${made.live}$`))

    const next = new URL(doc.links[0].address).pathname
    expect(next).toBe(`/records/${made.other}`)

    const followed = await asData(page, token, next)

    expect(followed.status()).toBe(200)
    // SAFETY: the address answers the record document.
    expect(((await followed.json()) as { title: string }).title).toBe(
      `${made.title} neighbour`,
    )
  })

  await test.step('an archived record still answers and says so', async () => {
    const response = await asData(page, token, `/records/${made.archived}`)

    expect(response.status()).toBe(200)
    // SAFETY: the address answers the record document.
    expect(((await response.json()) as { archived: boolean }).archived).toBe(
      true,
    )
  })

  await test.step('a deleted record answers without details', async () => {
    const response = await asData(page, token, `/records/${made.deleted}`)

    expect(response.status()).toBe(410)

    // SAFETY: the address answers a JSON object.
    expect(Object.keys((await response.json()) as object).sort()).toEqual([
      'address',
      'deletedAt',
      'id',
      'status',
    ])
  })

  await test.step('nothing is public and a record that is not there looks the same as one you may not see', async () => {
    const missing = '00000000-0000-4000-8000-0000000000aa'

    expect((await asData(page, null, `/records/${made.live}`)).status()).toBe(
      401,
    )

    const never = await asData(page, token, `/records/${missing}`)

    expect(never.status()).toBe(404)
  })

  await test.step('a token without the records scope reads nothing through the address', async () => {
    const narrow = await makeToken(page, 'No records', 'plugins:dev')

    expect((await asData(page, narrow, `/records/${made.live}`)).status()).toBe(
      401,
    )
  })
})

test('the codes printed for plates, shipments, stocktakes, templates and statistics open their own page', async ({
  page,
}) => {
  await signIn(page)

  for (const [code, address, title] of [
    ['PLR-0001', /\/plates\?.*run=/, 'Capsid ELISA plate 4, filtrate titre'],
    ['SHP-0004', /\/shipments\/[0-9a-f-]{36}$/, 'SHP-0004'],
    ['ST-0001', /\/stocktake\/[0-9a-f-]{36}$/, 'Cell bank box 1'],
    ['TPL-0001', /\/templates\/[0-9a-f-]{36}/, 'TPL-0001'],
    ['AN-0004', /\/analysis\/[0-9a-f-]{36}/, 'ELISA standard curve 4PL'],
  ] as const) {
    await page.goto(`/r/${code}`)
    await expect(page, code).toHaveURL(address)
    await expect(page.getByText(title).first(), code).toBeVisible()
  }
})
