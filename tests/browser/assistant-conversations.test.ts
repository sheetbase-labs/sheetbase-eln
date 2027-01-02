import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page, Request } from 'playwright/test'

import { startMockModel, BROWSER_MODEL_PORT } from '../api/assistant/mock-model'
import type { MockModel } from '../api/assistant/mock-model'
import { signInAsDesignUser } from '../visual/sign-in'
import { open, waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

test.setTimeout(180_000)

const USER_ID = '00000000-0000-4000-8000-000000000310'
const WORKSPACE_ID = '00000000-0000-4000-8000-000000000300'

const AI_SETTINGS_LOCK = 735700100

const RUN = Date.now().toString(36)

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

async function openAgent(page: Page) {
  await page.goto('/agent')
  await waitForHydration(page)
  await expect(page.getByTestId('assistant-question')).toBeVisible()
}

async function ask(page: Page, question: string) {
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
  // A click that lands before the answer's link handler is attached does
  // nothing, so click again until the pane has left the agent page.
  await expect(async () => {
    if (/\/agent/.test(page.url())) await link.click({ timeout: 2_000 })
    await expect(page).toHaveURL(/\/experiments\//, { timeout: 4_000 })
  }).toPass({ timeout: 40_000 })

  await expect(page.getByText('Open external link?')).toHaveCount(0)
  await expect(page.getByText(experiment.title).first()).toBeVisible({
    timeout: 60_000,
  })
})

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

    await expect.poll(fromBottom).toBeLessThan(24)
    await expect(page.getByTestId('assistant-scroll-latest')).toHaveCount(0)

    await ask(page, 'And again')
    await expect(page.getByTestId('assistant-answer')).toHaveCount(2)
    await expect(page.getByTestId('assistant-answer').last()).toContainText(
      'Line 40',
    )

    await expect(list).toHaveAttribute('data-following', 'true')
    await expect.poll(fromBottom).toBeLessThan(24)

    await expect(page).toHaveURL(/[?&]c=/)

    await list.hover()
    await page.mouse.wheel(0, -800)
    await expect.poll(fromBottom).toBeGreaterThan(200)
    const button = page.getByTestId('assistant-scroll-latest')
    await expect(button).toBeVisible()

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

  test(`a page refresh that ends while the person reads leaves the chat where it is (${device})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    model.use(() => ({ text: LONG_ANSWER }))

    await openAgent(page)

    const scroller = page.getByTestId('conversation').locator('> div').first()
    const scrollTop = () => scroller.evaluate((el) => el.scrollTop)

    const isShellRead = (request: Request) =>
      request.url().includes('/_serverFn/') && request.method() === 'GET'

    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    let holding = false
    let held = 0
    let read = 0
    let finished = 0

    await page.route('**/_serverFn/**', async (route) => {
      if (holding && isShellRead(route.request())) {
        held += 1
        await released
      }

      await route.continue()
    })
    page.on('request', (request) => {
      if (isShellRead(request)) read += 1
    })
    page.on('requestfinished', (request) => {
      if (isShellRead(request)) finished += 1
    })

    await ask(page, 'Tell me a lot')
    await expect(page.getByTestId('assistant-answer').last()).toContainText(
      'Line 40',
    )
    await expect(page).toHaveURL(/[?&]c=/)
    await expect.poll(() => read > 0 && finished === read).toBe(true)
    await expect.poll(scrollTop).toBeGreaterThan(400)

    await page.getByTestId('conversation').hover()
    await page.mouse.wheel(0, -100)
    await expect(page.getByTestId('assistant-scroll-latest')).toBeVisible()

    // Every save refreshes the page around the chat a moment later. Ask for
    // that refresh now, and let it end only once the person reads further up.
    holding = true
    await page.evaluate(() =>
      window.dispatchEvent(new Event('sheetbase:shell-refresh')),
    )
    await expect.poll(() => held).toBeGreaterThan(0)

    const before = await scrollTop()
    await page.mouse.wheel(0, -400)
    await expect.poll(scrollTop).toBeLessThan(before)

    let reading = -1
    await expect
      .poll(async () => {
        const now = await scrollTop()
        const settled = now === reading
        reading = now

        return settled
      })
      .toBe(true)

    release()
    await expect.poll(() => finished === read).toBe(true)
    await page.waitForTimeout(500)
    expect(await scrollTop()).toBe(reading)
  })
}

const DATASET_ID = '00000000-0000-4000-8000-0000000003f6'

async function openHome(page: Page) {
  await open(page, '/')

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

async function openAssistant(page: Page) {
  await expect(async () => {
    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('assistant-panel')).toBeVisible({
      timeout: 1_000,
    })
  }).toPass({ timeout: 20_000 })

  return page.getByTestId('assistant-panel')
}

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

  await expect(page.getByRole('button', { name: 'Plan with AI' })).toHaveCount(
    0,
  )
  await page.getByTestId('new-experiment-from-plan').click()

  const dialog = page.getByRole('dialog', { name: 'Experiment from a plan' })
  await expect(dialog).toBeVisible()
  await dialog
    .getByPlaceholder('Describe the experiment')
    .fill('Read a plate after one day')

  await dialog
    .getByLabel('Project')
    .selectOption({ label: 'AAV9 process transfer' })
  await dialog.getByRole('button', { name: 'Draw up a plan' }).click()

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
