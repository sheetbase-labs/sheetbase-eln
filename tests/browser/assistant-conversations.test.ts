/**
 * The assistant, as a person uses it: ask on the Agent page, read the answer,
 * press Apply on its cards one after another, and open what it made.
 *
 * The model is scripted (a real server speaking the provider protocol on a
 * fixed port the app server is told about, see playwright.config.ts); the app,
 * the database and every card's change are real. Each test asserts what the
 * person sees and what the database holds afterwards.
 */
import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { startMockModel, BROWSER_MODEL_PORT } from '../api/assistant/mock-model'
import type { MockModel } from '../api/assistant/mock-model'
import { signInAsDesignUser } from '../visual/sign-in'
import { open, waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

test.setTimeout(180_000)

const USER_ID = '00000000-0000-4000-8000-000000000310'
const WORKSPACE_ID = '00000000-0000-4000-8000-000000000300'

/** Held while a spec owns the workspace's AI settings (see ai-assistant.test.ts). */
const AI_SETTINGS_LOCK = 735700100

/** Keeps names unique so a test can be run again against the same database. */
const RUN = Date.now().toString(36)

let admin: Client
let model: MockModel
let original: Record<string, unknown> | undefined

test.beforeAll(async () => {
  test.setTimeout(600_000)
  model = await startMockModel(BROWSER_MODEL_PORT)
  admin = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL })
  await admin.connect()
  // ai-assistant.test.ts turns the same workspace's AI off and on, and may run
  // in another worker at the same time: whoever holds the lock has the
  // settings to itself until its connection closes.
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

async function openAgent(page: Page) {
  await page.goto('/agent')
  await waitForHydration(page)
  await expect(page.getByTestId('assistant-question')).toBeVisible()
}

async function ask(page: Page, question: string) {
  // Enter sends; the dev tools button floats over the Ask button.
  const box = page.getByTestId('assistant-question')
  await box.fill(question)
  await box.press('Enter')
}

test('a record in an answer opens in the app, not as an external link', async ({
  page,
}) => {
  const experiment = (
    await admin.query<{ id: string; identifier: string; title: string }>(
      `select id, identifier, title from api.records
        where workspace_id = $1 and kind = 'experiment' and deleted_at is null
        order by identifier limit 1`,
      [WORKSPACE_ID],
    )
  ).rows[0]

  model.use(() => ({
    text: `Have a look at [${experiment.identifier}](/experiments/${experiment.id}) and at https://example.org/protocol for the outside view.`,
  }))

  await openAgent(page)
  await ask(page, 'Which experiment should I look at?')

  const answer = page.getByTestId('assistant-answer').last()
  await expect(answer).toContainText('Have a look at')

  const link = answer.getByRole('link', { name: experiment.identifier })
  await expect(link).toBeVisible()
  await link.click()

  // It opened the record (in a pane), and no "Open external link?" check came up.
  await expect(page.getByText('Open external link?')).toHaveCount(0)
  await expect(page.getByText(experiment.title).first()).toBeVisible({
    timeout: 60_000,
  })
})

/** An experiment with an empty notebook, in a project of its own. */
async function makeExperiment(name: string) {
  const project = (
    await admin.query<{ id: string }>(
      `insert into api.projects(workspace_id, key, title, lead_user_id)
       values ($1, $2, $3, $4) returning id`,
      [
        WORKSPACE_ID,
        `e2e-${name}`.toLowerCase().replaceAll(' ', '-'),
        name,
        USER_ID,
      ],
    )
  ).rows[0]

  const experiment = (
    await admin
      .query<{ id: string; identifier: string }>(
        `select id, identifier from api.create_record($1, 'experiment', $2)`,
        [project.id, `${name} experiment`],
      )
      .catch(async () => ({
        rows: (
          await admin.query<{ id: string; identifier: string }>(
            `insert into api.records(workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
           values ($1, $2, 'experiment', 'EXP-' || (9000 + floor(random() * 999))::int, $3, 'draft', $4)
           returning id, identifier`,
            [WORKSPACE_ID, project.id, `${name} experiment`, USER_ID],
          )
        ).rows,
      }))
  ).rows[0]

  return { project, experiment }
}

test('three notebook text cards apply one after another and the notebook shows them', async ({
  page,
}) => {
  const { experiment } = await makeExperiment(`Cards in a row ${RUN}`)

  const texts = [
    'Milestone 1: prepare and filter the buffers.',
    'Milestone 2: load the samples onto the plate.',
    'Milestone 3: read the plate and export the data.',
  ]

  model.use((request) =>
    request.step === 0
      ? {
          calls: texts.map((text, index) => ({
            name: 'sheetbase.notebook_block.insert',
            arguments: {
              title: `Text for milestone ${index + 1}`,
              summary: 'Write what the milestone involves',
              recordId: experiment.id,
              text,
            },
          })),
        }
      : { text: 'Here is the text for each milestone.' },
  )

  await openAgent(page)
  await ask(page, 'Write the text for each milestone')

  const cards = page.getByTestId('assistant-proposal')
  await expect(cards).toHaveCount(3, { timeout: 60_000 })

  for (let index = 0; index < 3; index += 1) {
    await cards
      .nth(index)
      .getByRole('button', { name: 'Apply', exact: true })
      .click()
    await expect(cards.nth(index)).toHaveAttribute('data-state', 'applied', {
      timeout: 60_000,
    })
  }

  await expect
    .poll(async () =>
      (
        await admin.query<{ payload: unknown }>(
          `select payload from api.blocks where record_id = $1`,
          [experiment.id],
        )
      ).rows
        .map((row) => JSON.stringify(row.payload))
        .join(' '),
    )
    .toContain(texts[2])

  // The first visit compiles the notebook route in the dev server, and the dev
  // server may reload the page once it has optimised a dependency: load it
  // again until every block is there.
  await expect(async () => {
    await page.goto(`/experiments/${experiment.id}/notebook`, {
      waitUntil: 'domcontentloaded',
    })

    for (const text of texts)
      await expect(page.getByText(text).first()).toBeVisible({
        timeout: 20_000,
      })
  }).toPass({ timeout: 120_000 })
})

test('a plan creates a project and a reagent in it, and the project opens from the card', async ({
  page,
}) => {
  model.use((request) =>
    request.step === 0
      ? {
          calls: [
            {
              name: 'sheetbase.plan.propose',
              arguments: {
                title: 'Project and reagent',
                summary: 'Create Browser Plan Project and add a reagent to it',
                steps: [
                  {
                    title: 'Create the project',
                    tool: 'sheetbase.project.create',
                    arguments: {
                      title: 'Create the project',
                      summary: 'A new project',
                      projectName: `Browser plan ${RUN}`,
                    },
                  },
                  {
                    title: 'Add the reagent',
                    tool: 'sheetbase.record.create',
                    arguments: {
                      title: 'Add the reagent',
                      summary: 'A new reagent',
                      kind: 'material',
                      name: `Browser plan reagent ${RUN}`,
                      project: `Browser plan ${RUN}`,
                    },
                  },
                ],
              },
            },
          ],
        }
      : { text: 'I have prepared a plan.' },
  )

  await openAgent(page)
  await ask(
    page,
    `Create a project called Browser plan ${RUN} and add a reagent to it`,
  )

  const plan = page.getByTestId('assistant-plan')
  await expect(plan).toBeVisible({ timeout: 90_000 })
  await plan.getByRole('button', { name: 'Approve plan' }).click()
  await expect(plan).toHaveAttribute('data-state', 'done', { timeout: 60_000 })

  const rows = (
    await admin.query<{ project: string }>(
      `select p.title as project from api.records r
         join api.projects p on p.id = r.project_id
        where r.workspace_id = $1 and r.title = $2`,
      [WORKSPACE_ID, `Browser plan reagent ${RUN}`],
    )
  ).rows

  expect(rows).toEqual([{ project: `Browser plan ${RUN}` }])
})

const LONG_ANSWER = Array.from(
  { length: 40 },
  (_, line) => `Line ${line + 1}: a long answer that fills the screen.`,
).join('\n\n')

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`the chat stays on the newest message and offers a way back (${device})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    model.use(() => ({ text: LONG_ANSWER }))

    await openAgent(page)

    // Not getByRole('log'): other live regions (toasts) share that role, and one
    // appearing first would be measured instead of the chat.
    const list = page.getByTestId('conversation')
    const scroller = list.locator('> div').first()

    const fromBottom = () =>
      scroller.evaluate(
        (el) => el.scrollHeight - el.scrollTop - el.clientHeight,
      )

    await ask(page, 'Tell me a lot')
    await expect(page.getByTestId('assistant-answer').last()).toContainText(
      'Line 40',
    )
    // The list followed the answer to its end without anyone scrolling.
    await expect.poll(fromBottom).toBeLessThan(24)
    await expect(page.getByTestId('assistant-scroll-latest')).toHaveCount(0)

    await ask(page, 'And again')
    await expect(page.getByTestId('assistant-answer')).toHaveCount(2)
    await expect(page.getByTestId('assistant-answer').last()).toContainText(
      'Line 40',
    )
    // Following means the list never let go; if this fails the person-only
    // release fired by itself, and the distance below is the symptom.
    await expect(list).toHaveAttribute('data-following', 'true')
    await expect.poll(fromBottom).toBeLessThan(24)

    // The first save puts the chat's id in the address, and the page reloads
    // its data when that lands, which can be well after the answer on a busy
    // runner. Let it finish before reading, so it cannot move the list under
    // the person's wheel.
    await expect(page).toHaveURL(/[?&]c=/)

    // Scrolling up to read stops the following and shows the way back.
    await list.hover()
    await page.mouse.wheel(0, -800)
    await expect.poll(fromBottom).toBeGreaterThan(200)
    const button = page.getByTestId('assistant-scroll-latest')
    await expect(button).toBeVisible()
    // The position settles where the wheel left it and stays there.
    let held = -1
    await expect
      .poll(async () => {
        const now = await fromBottom()
        const settled = now === held
        held = now

        return settled
      })
      .toBe(true)
    await page.waitForTimeout(500)
    expect(await fromBottom()).toBe(held)

    await button.click()
    await expect.poll(fromBottom).toBeLessThan(24)
    await expect(button).toHaveCount(0)
  })
}

// --- One way into the AI: the buttons became suggested questions ---------

const DATASET_ID = '00000000-0000-4000-8000-0000000003f6'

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

/** Open the assistant from the keyboard, the way in beside the Agent page. */
async function openAssistant(page: Page) {
  // ⌘J opens it once the workspace's AI settings have loaded.
  await expect(async () => {
    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('assistant-panel')).toBeVisible({
      timeout: 1_000,
    })
  }).toPass({ timeout: 20_000 })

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
  await page.getByTestId('new-primary').click({ button: 'right' })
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
