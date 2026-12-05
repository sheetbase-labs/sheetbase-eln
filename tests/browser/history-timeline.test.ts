import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import axe from 'axe-core'
import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import { DESIGN_USER_IDS } from '../visual/design-states'
import { signInAsDesignUser } from '../visual/sign-in'

const ROUTE = '/datasets/DS-0298?view=history'

const FIRST_PAGE = 50

test.use({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  locale: 'en-GB',
})

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER_IDS.gareth!)
})

function surface(page: Page): Locator {
  return page.locator('[data-slot="history-timeline"]')
}

function rows(page: Page): Locator {
  return page.locator('[data-slot="timeline-item"]')
}

async function openHistory(page: Page): Promise<Locator> {
  await page.goto(ROUTE)
  const panel = surface(page)
  await expect(panel).toBeVisible({ timeout: 20_000 })
  await expect(rows(page).first()).toBeVisible({ timeout: 20_000 })
  return panel
}

async function shot(
  target: Locator,
  testInfo: { outputPath: (name: string) => string },
  name: string,
) {
  const configured = process.env.HISTORY_SHOTS
  const file = configured
    ? join(configured, `${name}.png`)
    : testInfo.outputPath(`${name}.png`)
  await mkdir(dirname(file), { recursive: true })
  await target.screenshot({ path: file, animations: 'disabled' })
  return file
}

async function axeViolations(page: Page, selector: string) {
  await page.addScriptTag({ content: axe.source })
  return page.evaluate(async (target: string) => {
    const element = document.querySelector(target)
    if (!element) throw new Error(`no ${target}`)

    const runner = (
      globalThis as {
        axe?: {
          run: (context: Element) => Promise<{
            violations: Array<{
              id: string
              impact: string | null
              nodes: Array<{ html: string }>
            }>
          }>
        }
      }
    ).axe
    if (!runner) throw new Error('axe was not injected')
    const results = await runner.run(element)
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => node.html).slice(0, 3),
    }))
  }, selector)
}

test('renders the change stream with relative and absolute time', async ({
  page,
}, testInfo) => {
  const panel = await openHistory(page)

  await expect
    .poll(async () => rows(page).count())
    .toBeGreaterThanOrEqual(FIRST_PAGE)

  const first = rows(page).first()
  const time = first.locator('time[datetime]')
  await expect(time).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/)
  await expect(time).toHaveText(/^(just now|\d+[mhdw] ago|\d{1,2} \w{3})$/)
  await expect(first).toContainText(/\d{1,2} \w{3} \d{4}, \d{2}:\d{2}/)

  await shot(panel, testInfo, 'dataset-history-light')
})

test('shows the captured change chips and the canonical deep link', async ({
  page,
}) => {
  const panel = await openHistory(page)

  const changes = panel.locator('[data-slot="timeline-content"]')
  await expect(changes.first()).toBeVisible()
  await expect(changes.first()).toContainText('set to')

  const link = panel.getByRole('link', { name: 'Open dataset' }).first()
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', /^\/datasets/)
})

test('folds the raw event behind a disclosure that opens by keyboard', async ({
  page,
}) => {
  const panel = await openHistory(page)

  const triggers = panel.getByRole('button', { name: 'Raw event' })
  expect(await triggers.count()).toBeGreaterThan(0)
  const trigger = triggers.first()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(
    panel.getByRole('group', { name: 'Raw event payload' }),
  ).toHaveCount(0)

  await trigger.focus()
  await page.keyboard.press('Enter')

  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const payload = panel.getByRole('group', { name: 'Raw event payload' })
  await expect(payload).toHaveCount(1)
  await expect(payload.locator('pre')).toContainText('"operation"')
})

test('loads the rest of the list as it scrolls, with no button', async ({
  page,
}) => {
  const panel = await openHistory(page)

  await expect.poll(async () => rows(page).count()).toBeGreaterThan(FIRST_PAGE)
  await expect(panel.getByRole('button', { name: 'Load more' })).toHaveCount(0)
})

test('has no axe violations, with colour contrast on', async ({ page }) => {
  await openHistory(page)
  const violations = await axeViolations(page, '[data-slot="history-timeline"]')
  expect(violations).toEqual([])
})

test('renders in the dark theme on tokens alone', async ({
  page,
}, testInfo) => {
  await page
    .context()
    .addCookies([
      { name: 'sb-theme', value: 'dark', domain: '127.0.0.1', path: '/' },
    ])
  const panel = await openHistory(page)
  await expect(page.locator('html')).toHaveClass(/dark/)

  const violations = await axeViolations(page, '[data-slot="history-timeline"]')
  expect(violations).toEqual([])

  await shot(panel, testInfo, 'dataset-history-dark')
})
