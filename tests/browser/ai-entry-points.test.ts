/**
 * One way into the AI, and a shell that says each thing once.
 *
 * The AI's separate buttons (Brief me, Plan with AI, Explain this, the Agents
 * button on Pipelines) are gone: each is now a suggested question in the
 * assistant on its own page, and the agent proposals and policies are reached
 * from Settings › AI. Every test walks the person's route and asserts what the
 * assistant was actually asked, and what the page shows at each step.
 *
 * The model is scripted (see assistant-conversations.test.ts); the app and the
 * database are real.
 */
import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { startMockModel, BROWSER_MODEL_PORT } from '../api/assistant/mock-model'
import type { MockModel } from '../api/assistant/mock-model'
import { signInAsDesignUser } from '../visual/sign-in'
import { open } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })

const USER_ID = '00000000-0000-4000-8000-000000000310'
const WORKSPACE_ID = '00000000-0000-4000-8000-000000000300'
const DATASET_ID = '00000000-0000-4000-8000-0000000003f6'

/** Held while a spec owns the workspace's AI settings (see ai-assistant.test.ts). */
const AI_SETTINGS_LOCK = 735700100

let admin: Client
let model: MockModel
let original: Record<string, unknown> | undefined

test.beforeAll(async () => {
  test.setTimeout(600_000)
  model = await startMockModel(BROWSER_MODEL_PORT)
  admin = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL })
  await admin.connect()
  await admin.query('select pg_advisory_lock($1)', [AI_SETTINGS_LOCK])
  original = (
    await admin.query(
      `select ai_enabled, ai_provider_profile, ai_cloud_egress_enabled, ai_model,
              ai_max_tokens_per_call, ai_max_cost_microusd_per_call
         from api.workspace_settings where workspace_id = $1`,
      [WORKSPACE_ID],
    )
  ).rows[0]
  await admin.query(
    `update api.workspace_settings
        set ai_enabled = true, ai_provider_profile = 'scripted',
            ai_model = 'sheetbase-assist-1',
            ai_max_tokens_per_call = 200000,
            ai_max_cost_microusd_per_call = 5000000
      where workspace_id = $1`,
    [WORKSPACE_ID],
  )
})

test.afterAll(async () => {
  if (original) {
    await admin.query(
      `update api.workspace_settings
          set ai_enabled = $2, ai_provider_profile = $3,
              ai_cloud_egress_enabled = $4, ai_model = $5,
              ai_max_tokens_per_call = $6, ai_max_cost_microusd_per_call = $7
        where workspace_id = $1`,
      [
        WORKSPACE_ID,
        original.ai_enabled,
        original.ai_provider_profile,
        original.ai_cloud_egress_enabled,
        original.ai_model,
        original.ai_max_tokens_per_call,
        original.ai_max_cost_microusd_per_call,
      ],
    )
  }

  await admin.end()
  await model.stop()
})

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, USER_ID)
})

/** Home may open the first-visit lab setup over itself; set it aside. */
async function openHome(page: Page) {
  await open(page, '/')
  // It appears once the page's reads land, so give it time to, and carry on
  // when it never does.
  const dialog = page.getByRole('dialog')
  const showed = await dialog
    .waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => true)
    .catch(() => false)

  if (showed) {
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }
}

/** Open the assistant from the top bar, the one way in. */
async function openAssistant(page: Page) {
  await page.getByTestId('assistant-trigger').click()
  await expect(page.getByTestId('assistant-panel')).toBeVisible()

  return page.getByTestId('assistant-panel')
}

/**
 * Press a suggested question in the panel and follow it through: the person's
 * message appears, the assistant is sent the question, and its answer shows.
 */
async function askSuggestion(page: Page, suggestion: string, answer: string) {
  model.use(() => ({ text: answer }))
  const before = model.requests.length
  const panel = await openAssistant(page)
  await panel.getByRole('button', { name: suggestion }).click()
  await expect(panel.getByText(suggestion).first()).toBeVisible()
  await expect(panel.getByTestId('assistant-answer').last()).toContainText(
    answer,
  )
  expect(model.requests.length).toBeGreaterThan(before)
  expect(model.requests[model.requests.length - 1].question).toBe(suggestion)
}

test('Home: no Brief me button; the brief is the first question in the assistant', async ({
  page,
}) => {
  await openHome(page)
  await expect(page.getByRole('button', { name: 'Brief me' })).toHaveCount(0)
  // One spark in the top bar opens the assistant.
  await expect(page.getByTestId('assistant-trigger')).toHaveCount(1)

  const suggestion =
    'Brief me: what needs me today, and the next step for each of my projects'
  await askSuggestion(page, suggestion, 'Two reviews are waiting on you.')
})

test('Experiments: no Plan with AI button; planning is a question in the assistant', async ({
  page,
}) => {
  await open(page, '/experiments')
  await expect(
    page.getByRole('button', { name: 'New experiment' }),
  ).toBeVisible({
    timeout: 60_000,
  })
  await expect(page.getByRole('button', { name: 'Plan with AI' })).toHaveCount(
    0,
  )

  await askSuggestion(
    page,
    'Help me plan an experiment',
    'Tell me the aim and I will draft the steps.',
  )
})

test('New › Experiment from a plan: the plan is read first, then the experiment is made', async ({
  page,
}) => {
  const title = `Plan journey ${Date.now().toString(36)}`

  model.use(() => ({
    text: JSON.stringify({
      summary: 'Read the plate after a short incubation.',
      experimentTitle: title,
      parts: [
        { title: 'Seed the cells', day: 0, handsOnMinutes: 30 },
        { title: 'Read the plate', day: 1, handsOnMinutes: 20 },
      ],
    }),
  }))

  await open(page, '/experiments')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  // The old Plan with AI button is gone from the page; the New menu has it.
  await expect(page.getByRole('button', { name: 'Plan with AI' })).toHaveCount(
    0,
  )
  await page.getByTestId('new-experiment-from-plan').click()

  const dialog = page.getByRole('dialog', { name: 'Experiment from a plan' })
  await expect(dialog).toBeVisible()
  await dialog
    .getByPlaceholder('Describe the experiment')
    .fill('Read a plate after one day')
  // A project the signed-in person can add experiments to.
  await dialog
    .getByLabel('Project')
    .selectOption({ label: 'AAV9 process transfer' })
  await dialog.getByRole('button', { name: 'Draw up a plan' }).click()

  // Step 2: the plan is shown to read; nothing exists yet.
  await expect(
    page.getByRole('dialog', { name: 'Read the plan' }),
  ).toBeVisible()
  await expect(page.getByText('Seed the cells')).toBeVisible()
  await expect(page.getByText('Read the plate').first()).toBeVisible()
  expect(
    (
      await admin.query(
        `select 1 from api.records where workspace_id = $1 and title = $2`,
        [WORKSPACE_ID, title],
      )
    ).rowCount,
  ).toBe(0)

  // Step 3: Create experiment makes it, and opens it.
  await page.getByRole('button', { name: 'Create experiment' }).click()
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}/, {
    timeout: 60_000,
  })

  const made = await admin.query<{ id: string }>(
    `select id from api.records where workspace_id = $1 and title = $2`,
    [WORKSPACE_ID, title],
  )
  expect(made.rowCount).toBe(1)
  await expect(page).toHaveURL(new RegExp(made.rows[0].id))
})

test('Dataset: no Explain this button; the assistant offers to explain the dataset', async ({
  page,
}) => {
  await open(page, `/datasets/${DATASET_ID}`)
  await expect(page.getByTestId('explain-this-dataset')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Explain this' })).toHaveCount(
    0,
  )

  await askSuggestion(
    page,
    'Explain this dataset: the overall picture, any trend, outliers, and what the data can’t tell me',
    'The titre rises across the harvest window.',
  )
})

test('Pipelines has no Agents button; proposals and policies are reached from Settings › AI', async ({
  page,
}) => {
  await open(page, '/pipelines')
  await expect(
    page
      .getByRole('link', { name: 'New pipeline' })
      .or(page.getByRole('button', { name: 'New pipeline' }))
      .first(),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Agents', exact: true }),
  ).toHaveCount(0)

  await open(page, '/settings/workspace/ai')
  const link = page.getByTestId('settings-ai-agents-link')
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/\/pipelines\/agents/)
})

test('Inbox says nothing twice: no subtitle, no sort hint, no empty type chips', async ({
  page,
}) => {
  await open(page, '/inbox')
  await expect(page.getByRole('tab', { name: /^Needs action/ })).toBeVisible()
  await expect(
    page.getByText('Everything waiting on you, across projects'),
  ).toHaveCount(0)
  await expect(page.getByText(/Sorted by due date/)).toHaveCount(0)

  // Every chip offered has something behind it: its count is not 0. The
  // counts arrive after the rows, so wait until none still reads as unknown.
  const chips = page.getByRole('toolbar', { name: 'Filter by type' })
  await expect(chips).not.toContainText('—')
  const labels = await chips.getByRole('button').allInnerTexts()
  expect(labels.length).toBeGreaterThan(1)
  for (const label of labels.slice(1)) {
    expect(label.trim(), label).not.toMatch(/\s0$/)
  }
})

test('Search: saved searches sit beside Add filter, with no header band of their own', async ({
  page,
}) => {
  await open(page, '/search')
  const filters = page.getByRole('group', { name: 'Filters' })
  await expect(
    filters.getByRole('button', { name: 'Add filter' }),
  ).toBeVisible()
  await expect(
    filters.getByRole('button', { name: 'Saved searches' }),
  ).toBeVisible()

  // Typing a query still shows results with the same controls, once.
  await page.getByRole('searchbox').fill('EXP')
  await page.getByRole('searchbox').press('Enter')
  await expect(page).toHaveURL(/q=EXP/)
  await expect(
    page.getByRole('button', { name: 'Saved searches' }),
  ).toHaveCount(1)
})

test('Schedule: no Reviews due section; reviews live in the Inbox', async ({
  page,
}) => {
  await open(page, '/schedule')
  await expect(
    page
      .getByRole('heading', { name: 'Schedule' })
      .or(page.getByText(/Week of/))
      .first(),
  ).toBeVisible()
  await expect(page.getByText('Reviews due')).toHaveCount(0)
  await expect(page.getByText('No samples booked for today')).toHaveCount(0)
})

test('Shell: help on every page, one word for seen, a role written out, no duplicate Help or Settings', async ({
  page,
}) => {
  // The help button is there on Home, which had none.
  await openHome(page)
  const help = page.getByRole('button', { name: 'Help for this page' })
  await expect(help).toBeVisible()
  await help.click()
  await expect(
    page.getByRole('link', { name: 'Help and shortcuts' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')

  // The bell uses the Inbox's words.
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await expect(
    page.getByRole('button', { name: 'Mark all seen' }),
  ).toBeVisible()
  await expect(page.getByText('Mark all read')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The account menu writes the role out and doesn't repeat what the bar and
  // the sidebar already offer.
  await page.getByRole('button', { name: /^Account/ }).click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expect(menu.getByText(/^owner$/)).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: /Help and shortcuts/ }),
  ).toBeHidden()
  await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeHidden()
  await expect(menu.getByRole('menuitem', { name: /Sign out/ })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the top bar names the workspace, and Help and Settings are in the account menu', async ({
    page,
  }) => {
    await openHome(page)
    const switcher = page.getByRole('button', { name: /Switch workspace/ })
    const name = (await switcher.innerText()).trim()
    // Not initials that read as a language code.
    expect(name.length).toBeGreaterThan(2)
    await expect(
      page.getByRole('button', { name: 'Help for this page' }),
    ).toBeHidden()

    await page.getByRole('button', { name: /^Account/ }).click()
    await expect(
      page.getByRole('menuitem', { name: /Help and shortcuts/ }),
    ).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeVisible()
  })
})
