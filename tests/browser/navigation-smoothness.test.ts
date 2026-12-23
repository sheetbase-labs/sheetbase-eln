import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn, waitForSettled } from './journeys/helpers'

test.setTimeout(120_000)

test.describe.configure({ mode: 'parallel' })

const LISTS = [
  '/',
  '/inbox',
  '/projects',
  '/experiments',
  '/samples',
  '/materials',
  '/registry',
  '/instruments',
  '/datasets',
  '/analysis',
  '/pipelines',
  '/protocols',
  '/templates',
  '/schedule',
  '/requests',
  '/reports',
  '/plates',
  '/shipments',
  '/incidents',
  '/agent',
  '/settings/workspace/members',

  '/experiments/00000000-0000-4000-8000-00000090012d',
  '/pipelines/agents',
  '/datasets/00000000-0000-4000-8000-000000000381',
]

const IGNORED = [
  /favicon/,
  /\.map(\?|$)/,
  /\/api\/auth\/passkey\//,
  /\/api\/auth\/get-session/,
  /service-worker|sw\.js/,
]

/**
 * Loading a page afresh abandons the one before it, and a fetch it still had
 * in flight rejects with "Failed to fetch" as it goes. That is the browser
 * leaving, not the app failing, so those errors are not counted for a moment
 * after the test starts a full load.
 */
const leaving = { until: 0 }

function leave() {
  leaving.until = Date.now() + 3_000
}

function watch(page: Page) {
  const problems: string[] = []

  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    if (Date.now() < leaving.until && /Failed to fetch/.test(message.text()))
      return
    problems.push(`console: ${message.text().slice(0, 200)}`)
  })
  page.on('response', (response) => {
    const url = response.url()

    if (response.status() >= 400 && !IGNORED.some((rx) => rx.test(url)))
      problems.push(
        `${response.status()} ${response.request().method()} ${new URL(url).pathname}`,
      )
  })

  return problems
}

const paneLinks = (page: Page) =>
  page.locator(
    '.mx-pane a[href^="/"]:not([download]):not([target="_blank"]):not([href^="/api"]):not([href^="/docs"]):not([href^="/sign-in"]):not([href^="/client-portal"])',
  )

for (const list of LISTS) {
  test(`links and data on ${list} behave`, async ({ page }) => {
    const problems = watch(page)

    await signIn(page)
    const reloaded: string[] = []

    leave()
    await open(page, list)
    await waitForSettled(page, { maxMs: 1500 })

    const hrefs = await paneLinks(page).evaluateAll((anchors) => {
      const shown = anchors.filter(
        (a) => a instanceof HTMLElement && a.offsetParent,
      )

      const bare = shown.filter((a) => {
        const props = Object.entries(a).find(([key]) =>
          key.startsWith('__reactProps'),
        )?.[1]

        return !props?.onClick
      })

      return [
        ...new Set(
          [...shown.slice(0, 4), ...bare.slice(0, 6)].map(
            (a) => a.getAttribute('href') ?? '',
          ),
        ),
      ]
    })

    for (const href of hrefs) {
      if (href === list) continue
      leave()
      await open(page, list)
      await waitForSettled(page, { maxMs: 800 })

      await page.keyboard.press('Escape')
      await page.evaluate(() => {
        document.documentElement.dataset.stillHere = 'yes'
      })
      const link = page.locator(`.mx-pane a[href="${href}"]:visible`).first()

      if (!(await link.isVisible())) continue
      await link.click({ timeout: 10_000 })
      await waitForSettled(page, { maxMs: 1200 })

      const stillHere = await page
        .evaluate(() => document.documentElement.dataset.stillHere === 'yes')
        .catch(() => false)

      if (!stillHere) reloaded.push(`${list} -> ${href}`)
    }

    expect(reloaded, 'links that reloaded the whole page').toEqual([])
    expect(problems, 'errors seen while clicking around').toEqual([])
  })
}
