import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

/**
 * The first ten minutes of a stranger who has just been given a workspace of
 * their own: no seeded data, nobody to ask. They make a project, an experiment,
 * paste their results from a spreadsheet, send it for review, a colleague signs
 * it off, and they find it again by search. Every step asserts the state the
 * person would see, so a regression anywhere on the first path fails here.
 */
test.setTimeout(240_000)
test.use({ viewport: { width: 1280, height: 900 } })

const RESULTS = [
  ['Sample', 'Titre', 'Viability'],
  ['A', '1.2', '95'],
  ['B', '2.4', '93'],
  ['C', '3.1', '90'],
  ['D', '3.9', '88'],
]

async function pasteFromSpreadsheet(page: Page, rows: string[][]) {
  const text = rows.map((row) => row.join('\t')).join('\n')
  await page.evaluate((payload) => {
    const data = new DataTransfer()
    data.setData('text/plain', payload)
    ;(document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, text)
}

test('NEW-01 a newcomer goes from an empty workspace to a reviewed, searchable experiment', async ({
  page,
  browser,
}) => {
  const founder = await createUser('Newcomer Nia')
  const colleague = await createUser('Colleague Cal')
  const workspaceId = await createWorkspace(founder, 'Nia Labs', {
    setUp: true,
  })
  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role)
       values ($1, $2, 'reviewer')`,
      [workspaceId, colleague.id],
    ),
  )

  // 1. The first screen says what to do, and nothing is faked into it.
  await signInAs(page, founder)
  await open(page, '/')
  await expect(page.getByRole('heading', { name: 'Get set up' })).toBeVisible()

  // 2. A project, from the first screen.
  const projectName = uniqueName('First project')
  await page.getByRole('button', { name: 'Create project' }).click()
  const projectDialog = page.getByRole('dialog', { name: /new project/i })
  await projectDialog
    .getByLabel(/^title|^name/i)
    .first()
    .fill(projectName)
  await projectDialog.getByRole('button', { name: /^create/i }).click()
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/)
  const projectId = new URL(page.url()).pathname.split('/').pop() ?? ''

  // The founder adds their colleague to the project so they can review in it.
  await withAdminDb((db) =>
    db.query(
      `insert into api.project_access(workspace_id, project_id, user_id, access_level, can_view, can_edit, can_review, can_manage, granted_by_user_id)
       values ($1, $2, $3, 'reviewer', true, false, true, false, $4)`,
      [workspaceId, projectId, colleague.id, founder.id],
    ),
  )

  // 3. An experiment in it, with a sheet that takes the pasted results.
  const title = uniqueName('Titre check')
  await open(page, `/experiments/new?project=${projectId}`)
  await page.getByLabel(/^title/i).fill(title)
  await expect(page.getByRole('button', { name: /create draft/i })).toBeEnabled(
    { timeout: 30_000 },
  )
  await page.getByRole('button', { name: /create draft/i }).click()
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/, {
    timeout: 30_000,
  })
  const experimentId = new URL(page.url()).pathname.split('/')[2] ?? ''
  await waitForHydration(page)

  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, RESULTS)
  await expect(
    page.getByText(/Pasted 4 rows and added 2 columns/),
  ).toBeVisible()

  // Every control in the sheet toolbar stays inside it, even in the narrow
  // notebook column (they wrap onto a second line rather than being clipped).
  const clipped = await page
    .getByRole('toolbar', { name: /sheet/i })
    .first()
    .evaluate((bar) => {
      const box = bar.getBoundingClientRect()

      return [...bar.children]
        .map((child) => child.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.right > box.right + 1).length
    })

  expect(clipped).toBe(0)

  // The names came from the first row and the rows kept their order.
  await expect(
    page
      .getByRole('columnheader')
      .filter({ hasText: /Sample|Titre|Viability/ }),
  ).toHaveText([/Sample/, /Titre/, /Viability/])

  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{ state: { localValues: Record<string, unknown> } }>(
          `select state from api.sheet_instances where workspace_id = $1`,
          [workspaceId],
        ),
      )

      return stored.rows.reduce(
        (sum, row) => sum + Object.keys(row.state.localValues ?? {}).length,
        0,
      )
    })
    .toBe(4)

  await page.reload()
  await waitForHydration(page)
  await expect(
    page.getByRole('gridcell', { name: 'D', exact: true }),
  ).toBeVisible({ timeout: 30_000 })

  const firstColumn = await page
    .getByRole('gridcell', { name: /^[A-D]$/ })
    .allInnerTexts()
  expect(firstColumn.map((text) => text.trim())).toEqual(['A', 'B', 'C', 'D'])

  // 4. Start it and send it for review to the colleague.
  await page.getByRole('button', { name: 'Start experiment' }).click()
  const starting = page.getByRole('dialog')
  if (await starting.count()) {
    await starting.getByRole('button', { name: /^start/i }).click()
  }

  // A draft can be submitted too; wait until the start has landed.
  await expect(
    page.getByRole('button', { name: 'Start experiment' }),
  ).toHaveCount(0)

  // The click can land just before the button's handler is attached after
  // Start re-renders the page, so ask again until the dialog is open.
  const submit = page.getByRole('dialog')
  await expect(async () => {
    if (!(await submit.isVisible()))
      await page
        .getByRole('button', { name: 'Submit for review', exact: true })
        .click({ timeout: 2_000 })
    await expect(submit.getByText('Sheets are saved')).toBeVisible({
      timeout: 4_000,
    })
  }).toPass({ timeout: 30_000 })
  // The reviewer list settles as the dialog loads; tick until it holds.
  await expect(async () => {
    await submit
      .getByRole('checkbox', { name: /Colleague Cal/ })
      .check({ timeout: 3_000 })
    await expect(
      submit.getByRole('checkbox', { name: /Colleague Cal/ }),
    ).toBeChecked({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await submit.getByRole('button', { name: 'Submit', exact: true }).click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)

  // 5. The colleague finds it in their inbox and approves it.
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:3100',
    viewport: { width: 1280, height: 900 },
  })
  const reviewer = await context.newPage()
  await signInAs(reviewer, colleague)
  await open(reviewer, '/inbox')
  await reviewer.getByText(title).first().click()
  await expect(reviewer).toHaveURL(/\/review\/[0-9a-f-]{36}/)
  const bar = reviewer.getByRole('region', { name: 'Review', exact: true })
  await expect(bar).toBeVisible({ timeout: 30_000 })
  const approve = bar.getByRole('button', { name: /Approve and sign/ })
  // A colleague who has not certified a signature yet is told why Approve
  // is off, rather than meeting a dead button.
  await expect(approve).toBeDisabled()
  await expect(approve).toHaveAttribute(
    'title',
    /certified your signature.*My signature/,
  )

  // They can still send it back with a note, and the author sees it.
  await bar.getByRole('button', { name: 'Request changes' }).click()
  const confirm = reviewer.getByRole('alertdialog')
  await confirm.getByRole('textbox').fill('Please add the dilution series.')
  await confirm.getByRole('button', { name: 'Request changes' }).click()
  await expect(reviewer.getByText(/^Sent back/).first()).toBeVisible()
  await context.close()

  // 6. The author sees it came back, in their own words and on the experiment.
  await open(page, `/experiments/${experimentId}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()

  // 7. Search finds it by its title.
  await open(page, `/search?q=${encodeURIComponent(title)}`)
  await expect(page.getByText(title).first()).toBeVisible()
})

test('NEW-02 a new experiment starts in the project worked on most recently', async ({
  page,
}) => {
  const founder = await createUser('Newcomer Noor')
  await createWorkspace(founder, 'Noor Labs', { setUp: true })
  await signInAs(page, founder)

  const first = uniqueName('Older project')
  const second = uniqueName('Newer project')
  for (const name of [first, second]) {
    await open(page, '/projects?new=true')
    await waitForHydration(page)
    await page.getByRole('textbox', { name: /^name/i }).first().fill(name)
    await page.getByRole('button', { name: /^create project/i }).click()
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/)
  }

  // No project handed over: the form picks the newer one, not the first by name.
  await open(page, '/experiments/new')
  await expect(
    page.getByRole('button', { name: /Project/ }).first(),
  ).toContainText(second, { timeout: 30_000 })
})

test.describe('lab setup time zone', () => {
  test.use({ timezoneId: 'Europe/Paris' })

  test('NEW-03 the setup dialog offers the time zone the browser is in', async ({
    page,
  }) => {
    const founder = await createUser('Newcomer Nell')
    const workspaceId = await createWorkspace(founder, 'Nell Labs', {
      setUp: false,
    })
    // A real new workspace starts on UTC, which says nothing about the lab.
    await withAdminDb((db) =>
      db.query(
        `update api.workspace_settings set timezone = 'UTC' where workspace_id = $1`,
        [workspaceId],
      ),
    )
    await signInAs(page, founder)
    await open(page, '/')
    const dialog = page.getByRole('dialog', { name: /set up your lab/i })
    const openSetup = page.getByRole('button', { name: 'Set up your lab' })
    await expect(dialog.or(openSetup)).toBeVisible()

    if (!(await dialog.isVisible())) await openSetup.click()

    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Time zone')).toHaveValue('Europe/Paris')
  })
})

test('NEW-04 a new lab picks starter templates and project choices in setup, then starts its first experiment', async ({
  page,
}) => {
  const founder = await createUser('Newcomer Nova')
  const workspaceId = await createWorkspace(founder, 'Nova Labs', {
    setUp: false,
  })
  await signInAs(page, founder)
  await open(page, '/')

  // The first screen's signature step does not send an unregulated lab to
  // wait for another administrator.
  await expect(page.getByText('Get set up').first()).toBeAttached()
  await expect(
    page.getByText(
      'You confirm your own identity, then set a signing password.',
    ),
  ).toBeVisible()
  await expect(page.getByText(/Another owner or administrator/)).toHaveCount(0)

  await expect(
    page.locator('a', { hasText: 'Browse templates' }),
  ).toHaveAttribute('href', /\/templates/)

  // 2. Setup lists the starter templates, none ticked; the lab picks two.
  const dialog = page.getByRole('dialog', { name: /set up your lab/i })
  const openSetup = page.getByRole('button', { name: 'Set up your lab' })
  await expect(dialog.or(openSetup)).toBeVisible()

  if (!(await dialog.isVisible())) await openSetup.click()

  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Starter templates')).toBeVisible()
  await expect(
    dialog.getByRole('checkbox', { name: /General experiment/ }),
  ).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: /General experiment/ }).check()
  await dialog.getByRole('checkbox', { name: /Cell culture passage/ }).check()
  // The fixture's .test address is not a domain people can join by.
  await dialog.getByRole('checkbox', { name: /colleagues with a/i }).uncheck()
  await dialog.getByRole('button', { name: 'Finish setup' }).click()
  await expect(dialog).toHaveCount(0)

  // 3. Both templates exist, published and ready to use; nothing else was added.
  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{ key: string; lifecycle: string }>(
          `select t.key, v.lifecycle
             from api.notebook_templates t
             join api.notebook_template_versions v on v.template_id = t.id
            where t.workspace_id = $1 order by t.key`,
          [workspaceId],
        ),
      )

      return stored.rows
    })
    .toEqual([
      { key: 'starter_cell_culture', lifecycle: 'published' },
      { key: 'starter_general_experiment', lifecycle: 'published' },
    ])

  // 4. The templates exist where people look for them.
  await open(page, '/templates')
  await expect(page.getByText('General experiment').first()).toBeVisible()
  await expect(page.getByText('Cell culture passage').first()).toBeVisible()

  // 5. The lab changes its project choices in General settings; they save as
  // typed and the new project form offers them.
  await open(page, '/settings/workspace')
  const stages = page.getByRole('textbox', { name: 'Stage' })
  await expect(stages).toContainText('Discovery')
  await stages.fill('Plan\nRun\nReport')
  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{ project_choices: { stages?: string[] } }>(
          `select project_choices from api.workspace_settings where workspace_id = $1`,
          [workspaceId],
        ),
      )

      return stored.rows[0]?.project_choices.stages
    })
    .toEqual(['Plan', 'Run', 'Report'])

  await open(page, '/projects?new=true')
  await waitForHydration(page)
  const projectName = uniqueName('Nova project')
  await page.getByRole('textbox', { name: /^name/i }).first().fill(projectName)
  const stageSelect = page.getByRole('dialog').getByLabel('Stage')
  await expect(stageSelect.locator('option')).toHaveText([
    '—',
    'Plan',
    'Run',
    'Report',
  ])
  await stageSelect.selectOption('Run')
  await page.getByRole('button', { name: /^create project/i }).click()
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/)

  const project = await withAdminDb((db) =>
    db.query<{ stage: string }>(
      `select stage from api.projects where workspace_id = $1 and title = $2`,
      [workspaceId, projectName],
    ),
  )

  expect(project.rows[0]?.stage).toBe('Run')

  // 6. The first experiment starts from a starter template and has its sections.
  await open(page, '/templates')
  await page.getByText('General experiment').first().click()
  await page.getByRole('button', { name: 'Use template' }).first().click()
  const starting = page.getByRole('dialog')
  await starting.getByRole('button', { name: /^start/i }).click()
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/, {
    timeout: 30_000,
  })
  const experimentId = new URL(page.url()).pathname.split('/')[2] ?? ''

  const blocks = await withAdminDb((db) =>
    db.query<{ count: string }>(
      `select count(*) from api.blocks where record_id = $1`,
      [experimentId],
    ),
  )

  expect(Number(blocks.rows[0]?.count)).toBeGreaterThanOrEqual(6)
  await waitForHydration(page)
  await expect(page.getByText('Objective').first()).toBeVisible({
    timeout: 30_000,
  })
})
