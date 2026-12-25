import { randomUUID } from 'node:crypto'

import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import { DESIGN_USER_IDS } from '../../visual/design-states'
import { signInAsDesignUser } from '../../visual/sign-in'
import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  waitForSettled,
  withAdminDb,
} from '../journeys/helpers'
import {
  KEYBOARD_PX,
  PHONE,
  SAFE_AREA,
  emulateInstalledApp,
  emulatePhone,
  findOverflow,
  setKeyboard,
  visibleArea,
} from './phone'

test.use({ ...PHONE })
test.setTimeout(180_000)

test.describe.configure({ mode: 'parallel' })

const LIST_PAGES = [
  '/',
  '/inbox',
  '/schedule',
  '/search',
  '/projects',
  '/experiments',
  '/requests',
  '/reports',
  '/samples',
  '/materials',
  '/registry',
  '/instruments',
  '/shipments',
  '/incidents',
  '/datasets',
  '/analysis',
  '/pipelines',
  '/protocols',
  '/templates',
  '/models',
  '/settings',
  '/experiments/new',
]

async function detailPages(): Promise<string[]> {
  return withAdminDb(async (db) => {
    const one = async (sql: string) =>
      (await db.query<{ id: string }>(sql)).rows[0]?.id
    const experiment = await one(
      `SELECT id FROM api.records WHERE kind = 'experiment'
        AND deleted_at IS NULL AND identifier LIKE 'EXP-%'
        ORDER BY identifier LIMIT 1`,
    )
    const project = await one(
      `SELECT id FROM api.projects ORDER BY created_at LIMIT 1`,
    )
    const sample = await one(
      `SELECT id FROM api.records WHERE kind = 'sample' AND deleted_at IS NULL
        ORDER BY identifier LIMIT 1`,
    )
    const dataset = await one(
      `SELECT id FROM api.datasets ORDER BY created_at LIMIT 1`,
    )
    return [
      experiment && `/experiments/${experiment}/notebook`,
      experiment && `/experiments/${experiment}/summary`,
      experiment && `/experiments/${experiment}/history`,
      project && `/projects/${project}`,
      sample && `/samples/${sample}`,
      dataset && `/datasets/${dataset}`,
    ].filter((p): p is string => Boolean(p))
  })
}

async function openPage(page: Page, path: string) {
  await page.goto(path)
  await waitForHydration(page)
  await emulateInstalledApp(page)

  await page
    .locator('[aria-busy="true"]')
    .first()
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined)
  await waitForSettled(page, { maxMs: 800 })
}

async function underSystemBars(page: Page): Promise<string[]> {
  return page.evaluate((safe) => {
    const out: string[] = []
    const height = window.innerHeight
    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [role="tab"]',
      ),
    )) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue

      let pinned: boolean | null = null
      for (let n: HTMLElement | null = el; n; n = n.parentElement) {
        const cs = getComputedStyle(n)
        if (cs.position === 'fixed') {
          pinned = true
          break
        }
        if (
          /auto|scroll/.test(cs.overflowY) &&
          n.scrollHeight > n.clientHeight + 1
        ) {
          pinned = false
          break
        }
      }
      if (pinned === null) {
        const doc = document.scrollingElement ?? document.documentElement
        pinned = doc.scrollHeight <= window.innerHeight + 1
      }
      if (!pinned) continue
      const name =
        el.getAttribute('aria-label') ??
        (el.textContent ?? '').trim().slice(0, 30)
      if (r.top < safe.top - 0.5 && r.bottom > 0)
        out.push(`"${name}" under the status bar (top ${Math.round(r.top)})`)
      if (r.bottom > height - safe.bottom + 0.5 && r.top < height)
        out.push(
          `"${name}" under the home indicator (bottom ${Math.round(r.bottom)})`,
        )
    }
    return out
  }, SAFE_AREA)
}

async function pageTabProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const tabs = document.querySelector<HTMLElement>('[data-page-tabs]')
    const header = document.querySelector<HTMLElement>('[data-page-header]')
    if (!tabs || tabs.getBoundingClientRect().height === 0) return []
    const out: string[] = []
    const current = tabs.querySelector<HTMLElement>('[aria-current="page"]')
    if (!current) out.push('no tab is marked as the current one')
    else {
      const colour = getComputedStyle(current).borderBottomColor

      const mark = current.parentElement?.querySelector<HTMLElement>(
        ':scope > .sb-tab-indicator',
      )
      const markBox = mark?.getBoundingClientRect()
      const tabBox = current.getBoundingClientRect()
      const markUnder =
        mark !== null &&
        mark !== undefined &&
        markBox !== undefined &&
        getComputedStyle(mark).opacity !== '0' &&
        markBox.height > 0 &&
        Math.abs(markBox.left - tabBox.left) <= 1 &&
        Math.abs(markBox.width - tabBox.width) <= 1 &&
        Math.abs(markBox.bottom - tabBox.bottom) <= 1
      if (/rgba\(0, 0, 0, 0\)|transparent/.test(colour) && !markUnder)
        out.push(
          `the current tab "${current.textContent?.trim()}" shows no underline`,
        )
    }
    if (header) {
      const gap =
        header.getBoundingClientRect().bottom -
        tabs.getBoundingClientRect().bottom
      if (Math.abs(gap) > 1)
        out.push(`${Math.round(gap)}px gap under the tab strip`)
    }
    return out
  })
}

async function squashedActionProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []

    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-page-actions] [data-slot=button]',
      ),
    )) {
      const box = el.getBoundingClientRect()

      if (box.width === 0 || box.height === 0) continue

      const range = document.createRange()
      range.selectNodeContents(el)
      const text = range.getBoundingClientRect()

      // A button with no room beside its label is squashed.
      if (text.width > 0 && box.width < text.width + 12)
        out.push(
          `button "${(el.textContent ?? '').trim()}" is squashed to ${Math.round(box.width)}px`,
        )
    }

    return out
  })
}

async function oneRowProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const rails = document.querySelectorAll<HTMLElement>(
      '[data-tabs], [data-page-meta]',
    )
    for (const rail of Array.from(rails)) {
      if (rail.getBoundingClientRect().height === 0) continue
      const name = rail.getAttribute('aria-label') ?? rail.tagName
      const items = Array.from(rail.children).filter(
        (c): c is HTMLElement =>
          c instanceof HTMLElement &&
          !c.classList.contains('sb-tab-indicator') &&
          c.getBoundingClientRect().height > 0,
      )
      const tops = items.map((c) => Math.round(c.offsetTop))
      // Items of different heights centre on one line a few pixels apart; a
      // second row is a whole line below.
      if (Math.max(...tops) - Math.min(...tops) > 8)
        out.push(`"${name}" wraps onto ${new Set(tops).size} rows`)
      const current = rail.querySelector<HTMLElement>(
        ':scope > [aria-current="page"], :scope > [data-active]',
      )
      if (current) {
        const r = rail.getBoundingClientRect()
        const c = current.getBoundingClientRect()
        if (c.left < r.left - 1 || c.right > r.right + 1)
          out.push(`"${name}": current tab is out of view`)
      }
    }
    return out
  })
}

/**
 * A tab strip that scrolls sideways showed "Histor" cut mid-word, and nothing
 * said there was more. On a phone a strip shows whole tabs and tucks the rest
 * under More, so no visible tab may cross the strip's edge.
 */
async function clippedTabProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    for (const rail of Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-tabs="strip"], [data-page-tabs]',
      ),
    )) {
      const box = rail.getBoundingClientRect()
      if (box.height === 0) continue
      const name = rail.getAttribute('aria-label') ?? 'tab strip'
      // A strip that fades its hidden edge says there is more; a page's own
      // tab row must show whole tabs.
      if (
        rail.hasAttribute('data-fade-end') &&
        !rail.closest('[data-page-tabs]')
      )
        continue
      const view = {
        left: Math.max(box.left, 0),
        right: Math.min(box.right, window.innerWidth),
      }
      for (const tab of Array.from(
        rail.querySelectorAll<HTMLElement>(
          ':scope > a, :scope > button, :scope > [role="tab"], :scope > * > a, :scope > * > [role="tab"]',
        ),
      )) {
        const r = tab.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) continue
        if (r.right > view.right + 1 || r.left < view.left - 1)
          out.push(
            `"${name}": tab "${(tab.textContent ?? '').trim().slice(0, 24)}" is cut off at the edge`,
          )
      }
    }
    return out
  })
}

/**
 * A pane that keeps 80px of padding outside a scroll area leaves a dead strip
 * under it (the Settings members list ended 80px above the screen bottom, and
 * its last row was cut in half). A scroll area must reach the bottom of the
 * visible screen unless something real is pinned under it.
 */
async function deadStripProblems(page: Page): Promise<string[]> {
  const area = await visibleArea(page)
  return page.evaluate((a) => {
    const out: string[] = []
    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>('main *'),
    )) {
      const cs = getComputedStyle(el)
      if (!/auto|scroll/.test(cs.overflowY)) continue
      if (el.scrollHeight <= el.clientHeight + 1) continue
      // A list capped on purpose (max-h) is not a pane that should fill.
      if (cs.maxHeight !== 'none') continue
      const r = el.getBoundingClientRect()
      if (r.height < 120 || r.width < 200) continue
      const gap = a.bottom - r.bottom
      if (gap <= 8) continue
      // Something real under the area (a footer bar) is not a dead strip; the
      // padding of a wrapper that holds the area is.
      const below = document.elementFromPoint(
        (r.left + r.right) / 2,
        r.bottom + Math.min(gap, 16) / 2,
      )
      const covered = !below || !below.contains(el)
      if (!covered)
        out.push(
          `a scroll area stops ${Math.round(gap)}px above the bottom of the screen`,
        )
    }
    return out
  }, area)
}

/**
 * The Details button floated over the bottom-right of the page and hid text
 * (the notebook Objective, Home's schedule). It belongs with the page's other
 * actions, so no inspector trigger may float.
 */
async function floatingButtonProblems(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('[data-local-inspector-trigger]'),
    )
      .filter((el) => el.getBoundingClientRect().width > 0)
      .filter((el) => /fixed|absolute/.test(getComputedStyle(el).position))
      .map(
        () =>
          'the Details button floats over the page instead of sitting with its actions',
      ),
  )
}

async function recordHeaderProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const meta = document.querySelector<HTMLElement>('[data-page-meta]')
    if (meta && meta.getBoundingClientRect().height > 0) {
      const rail = meta.getBoundingClientRect()
      if (meta.scrollWidth > meta.clientWidth + 1)
        out.push('the header facts scroll sideways')
      for (const item of Array.from(meta.children)) {
        const r = item.getBoundingClientRect()
        if (r.width === 0) continue
        if (r.right > rail.right + 1)
          out.push(
            `header fact "${(item.textContent ?? '').trim().slice(0, 24)}" is cut off at the right edge`,
          )
      }
    }
    const actions = document.querySelector<HTMLElement>('[data-page-actions]')
    if (actions && actions.getBoundingClientRect().height > 0) {
      const items = Array.from(
        actions.querySelectorAll<HTMLElement>('a, button'),
      ).filter((e) => e.getBoundingClientRect().width > 0)
      const tops = new Set(
        items.map((e) => Math.round(e.getBoundingClientRect().top / 4)),
      )
      if (tops.size > 1) out.push('the header actions wrap onto two rows')
      const boxes = items.map((e) => e.getBoundingClientRect())
      const left = Math.min(...boxes.map((r) => r.left))
      const top = Math.min(...boxes.map((r) => r.top))
      const facts = meta?.getBoundingClientRect()

      // The actions end the ID line. On a row of their own under it they start
      // at the left margin, so no gap opens before them.
      if (facts && facts.height > 0 && top >= facts.bottom - 1 && left > 24)
        out.push(
          `the header actions start ${Math.round(left)}px in, not at the left margin`,
        )

      if (items.some((e) => e.getBoundingClientRect().right > innerWidth))
        out.push('a header action runs off the right edge')
    }
    return out
  })
}

async function tableScrollProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    for (const table of Array.from(document.querySelectorAll('main table'))) {
      for (
        let node: Element | null = table.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        if (
          /auto|scroll/.test(getComputedStyle(node).overflowX) &&
          node.scrollWidth > node.clientWidth + 1
        ) {
          out.push(
            `a table scrolls sideways (${node.scrollWidth}px of content in ${node.clientWidth}px)`,
          )
          break
        }
      }
    }
    return out
  })
}

const POPUP =
  '[data-slot="dropdown-menu-content"], [data-slot="popover-content"], [role="dialog"], [role="listbox"]'

async function popupProblems(page: Page, what: string): Promise<string[]> {
  const popup = page.locator(POPUP).filter({ visible: true }).last()
  if ((await popup.count()) === 0) return []
  await page.waitForTimeout(300)

  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  )
  const area = await visibleArea(page)
  const found = await popup.evaluate((el, a) => {
    const out: string[] = []
    const r = el.getBoundingClientRect()
    const edgeToEdge = r.top <= 1 || r.bottom >= window.innerHeight - 1
    if (!edgeToEdge) {
      if (r.top < a.top - 0.5)
        out.push(`top ${Math.round(a.top - r.top)}px off screen`)
      if (r.bottom > a.bottom + 0.5)
        out.push(`bottom ${Math.round(r.bottom - a.bottom)}px off screen`)
      if (r.left < a.left - 0.5 || r.right > a.right + 0.5)
        out.push('runs off the side')
      return out
    }
    const controls = () =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          'a[href], button, input, select, textarea, [role="option"], [role="menuitem"]',
        ),
      ).filter((c) => {
        const b = c.getBoundingClientRect()
        return b.width > 0 && b.height > 0
      })
    const first = controls()[0]
    if (first) {
      const b = first.getBoundingClientRect()
      if (b.top < a.top - 0.5)
        out.push(
          `first control "${first.getAttribute('aria-label') ?? first.textContent?.trim().slice(0, 30)}" under the status bar`,
        )
    }
    for (const node of [el, ...Array.from(el.querySelectorAll('*'))]) {
      if (node.scrollHeight > node.clientHeight + 1) node.scrollTop = 1e6
    }
    const list = controls()
    const last = list[list.length - 1]
    if (last) {
      const b = last.getBoundingClientRect()
      if (b.bottom > a.bottom + 0.5)
        out.push(
          `last control "${last.getAttribute('aria-label') ?? last.textContent?.trim().slice(0, 30)}" ${Math.round(b.bottom - a.bottom)}px under the bottom edge`,
        )
    }
    return out
  }, area)
  return found.map((p) => `${what}: ${p}`)
}

async function closePopups(page: Page) {
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator(POPUP).filter({ visible: true }).count()) === 0)
      return
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
  }
}

function popupTriggers(page: Page): Locator {
  return page
    .locator(
      'main [aria-haspopup]:not([aria-haspopup="false"]), header [aria-haspopup]:not([aria-haspopup="false"])',
    )
    .filter({ visible: true })
}

async function sweepPopups(page: Page, path: string): Promise<string[]> {
  const out: string[] = []
  const triggers = popupTriggers(page)
  const count = Math.min(await triggers.count(), 12)
  for (let i = 0; i < count; i += 1) {
    const trigger = triggers.nth(i)
    if (!(await trigger.isVisible().catch(() => false))) continue
    const name =
      (await trigger.getAttribute('aria-label')) ??
      ((await trigger.textContent()) ?? '').trim().slice(0, 30)
    const fromField = await trigger.evaluate(
      (el) =>
        el.getAttribute('role') === 'combobox' ||
        el.closest('form, [role="group"]') !== null,
    )
    await trigger.scrollIntoViewIfNeeded().catch(() => undefined)
    await trigger.click({ timeout: 3_000 }).catch(() => undefined)
    if (page.url().replace(/^https?:\/\/[^/]+/, '') !== path) {
      await openPage(page, path)
      continue
    }
    out.push(...(await popupProblems(page, `"${name}" popup`)))

    const typable = await page.evaluate((selector) => {
      const popups = Array.from(document.querySelectorAll(selector))
      const last = popups.at(-1)

      return !last || last.querySelector('[role="grid"]') === null
    }, POPUP)
    if (fromField && typable) {
      await setKeyboard(page, KEYBOARD_PX)
      out.push(...(await popupProblems(page, `"${name}" popup, keyboard open`)))
      await setKeyboard(page, 0)
    }
    await closePopups(page)
  }
  return out
}

test.describe('phone sweep', () => {
  test.beforeEach(async ({ page }) => {
    await emulatePhone(page)
    await signIn(page)
  })

  for (const path of LIST_PAGES) {
    test(`${path} fits a phone`, async ({ page }) => {
      await openPage(page, path)
      const problems = [
        ...(await findOverflow(page)),
        ...(await underSystemBars(page)),
        ...(await pageTabProblems(page)),
        ...(await oneRowProblems(page)),
        ...(await clippedTabProblems(page)),
        ...(await deadStripProblems(page)),
        ...(await floatingButtonProblems(page)),
        ...(await sweepPopups(page, path)),
      ]
      expect(problems, `${path} on a phone`).toEqual([])
    })
  }

  for (const path of [
    '/experiments',
    '/datasets',
    '/materials',
    '/pipelines',
  ]) {
    test(`${path} opens on its records`, async ({ page }) => {
      await openPage(page, path)
      const header = await page.evaluate(() => {
        const main = document.querySelector('main')
        const search = main?.querySelector<HTMLElement>('form[role="search"]')
        const actions = main?.querySelector<HTMLElement>('[data-list-actions]')
        const words = [
          ...(actions?.querySelectorAll<HTMLElement>('[data-slot="button"]') ??
            []),
        ].filter(
          (el) =>
            el.getBoundingClientRect().width > 0 &&
            !el.matches('[data-size^="icon"]'),
        )
        return {
          searchBottom: search?.getBoundingClientRect().bottom ?? Infinity,
          textButtons: words.length,
        }
      })
      expect(
        header.textButtons,
        `${path}: text buttons beside the title`,
      ).toBeLessThanOrEqual(1)

      expect(
        header.searchBottom,
        `${path}: where the records start`,
      ).toBeLessThan(300)
    })
  }

  test("a dataset's rows toolbar is a search box and one menu", async ({
    page,
  }) => {
    await open(page, '/datasets/DS-0311/rows')
    const search = page.getByRole('searchbox', { name: 'Search rows' })
    const more = page.getByRole('button', { name: 'More row options' })
    await expect(search).toBeVisible()
    const [a, b] = [await search.boundingBox(), await more.boundingBox()]
    expect(b!.x + b!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(Math.abs(a!.y + a!.height / 2 - b!.y - b!.height / 2)).toBeLessThan(
      2,
    )
    await more.click()
    await page
      .getByRole('menuitemcheckbox', { name: /Only flagged rows/ })
      .click()
    await expect(page).toHaveURL(/flagged/)
  })

  // One sheet for both widths: two tests making a project in the same moment
  // would give it the same key.
  test("a sheet's toolbar stays on one row and its buttons line up", async ({
    page,
  }) => {
    const project = await createProject(page, uniqueName('Phone sheet'))

    await open(page, `/sheets/new?project=${project.split('/').pop()}`)
    await page.getByRole('button', { name: /create blank sheet/i }).click()
    await expect(page).toHaveURL(/\/sheets\/[0-9a-f-]{36}/)
    await waitForHydration(page)
    await page.getByRole('button', { name: 'New column…' }).click()
    await page.getByPlaceholder('Column name').fill('Reading')
    await page.getByPlaceholder('Column name').press('Enter')
    await expect(
      page.getByRole('columnheader', { name: /Reading/ }),
    ).toBeVisible()
    await page.locator('.append-row').click()
    await page.keyboard.type('v0')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: /^Chart/ })).toBeVisible()

    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 })

      const layout = await page.evaluate(() => {
        const height = (el: Element | null | undefined) =>
          Math.round(el?.getBoundingClientRect().height ?? 0)

        const bar = document.querySelector('[role=toolbar]')
        const actions = document.querySelector('[data-page-actions]')

        return {
          toolbar: height(bar),
          tools: [...(bar?.children ?? [])]
            .filter((el) => el.tagName === 'BUTTON')
            .map(height),
          actions: [...(actions?.children ?? [])].map(height).filter(Boolean),
          title: height(document.querySelector('h1')),
        }
      })

      expect(layout.toolbar, `toolbar at ${width}px`).toBeGreaterThan(0)
      expect(layout.toolbar, `toolbar at ${width}px`).toBeLessThan(60)
      expect(layout.tools).toHaveLength(3)
      expect(new Set(layout.tools).size).toBe(1)
      expect(layout.actions).toHaveLength(2)
      expect(new Set(layout.actions).size).toBe(1)
      expect(layout.title).toBeLessThan(50)
    }

    await page
      .locator('[data-page-actions]')
      .getByRole('button', { name: /^More/ })
      .click()
    await expect(
      page.getByRole('menuitem', { name: 'Pin to the sidebar' }),
    ).toBeVisible()
    await page.keyboard.press('Escape')

    // A phone turning dark in the evening redraws the open sheet too.
    const lines = () =>
      page
        .locator('.grid-cell')
        .first()
        .evaluate((el) => getComputedStyle(el).borderBottomColor)

    await page.emulateMedia({ colorScheme: 'light' })
    const light = await lines()
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(lines).not.toBe(light)
  })

  test('the facts line shares a row with the actions when they fit', async ({
    page,
  }) => {
    const experiment = await withAdminDb(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM api.records WHERE kind = 'experiment'
              AND deleted_at IS NULL AND identifier = 'EXP-0142'
              ORDER BY identifier LIMIT 1`,
          )
        ).rows[0]?.id,
    )

    await openPage(page, `/experiments/${experiment}/summary`)
    await page.locator('[data-page-meta]').waitFor()
    const rows = await page.evaluate(() => {
      const actions = document.querySelector('[data-page-actions]')
      const meta = document.querySelector('[data-page-meta]')
      const header = document.querySelector('[data-page-header]')

      if (!actions || !meta || !header) return null
      const a = actions.getBoundingClientRect()
      const m = meta.getBoundingClientRect()

      return {
        children: actions.children.length,
        room: header.getBoundingClientRect().width - 32 - a.width,
        sameRow: Math.abs(a.top - m.top) < 24 && m.width > 0,
      }
    })

    expect(rows?.children).toBeGreaterThanOrEqual(3)
    if (rows && rows.room >= 150) expect(rows.sameRow).toBe(true)
  })

  test('a draft keeps Start beside its status and Submit in the menu', async ({
    page,
  }) => {
    const draft = await withAdminDb(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM api.records WHERE identifier = 'EXP-0145'`,
          )
        ).rows[0]?.id,
    )

    for (const tab of ['summary', 'history']) {
      await openPage(page, `/experiments/${draft}/${tab}`)
      const start = page.getByRole('button', { name: 'Start experiment' })
      const status = page.locator('[data-page-meta]')

      await expect(start).toBeVisible()
      await expect(start.getByText('Start', { exact: true })).toBeVisible()
      await expect(start.getByText('Start experiment')).toBeHidden()

      const startBox = await start.boundingBox()
      const statusBox = await status.boundingBox()

      expect(
        Math.abs((startBox?.y ?? 0) - (statusBox?.y ?? 999)),
        `${tab}: Start is on the status line`,
      ).toBeLessThan(24)

      await page
        .getByRole('button', { name: 'More experiment actions' })
        .click()
      await expect(
        page.getByRole('menuitem', { name: 'Submit for review' }),
      ).toHaveCount(1)
      await page.keyboard.press('Escape')
    }
  })

  test('a full notifications popup stays on the screen', async ({ page }) => {
    const tag = `Phone popup ${randomUUID().slice(0, 8)}`
    const user = DESIGN_USER_IDS.mei!

    await withAdminDb((db) =>
      db.query(
        `INSERT INTO internal.notifications
           (workspace_id, user_id, event_type, title, body)
         SELECT '00000000-0000-4000-8000-000000000300', $1, 'review_requested',
                $2 || ' ' || n, 'Two lines of text, so that every row is tall.'
           FROM generate_series(1, 12) AS n`,
        [user, tag],
      ),
    )

    try {
      await signInAsDesignUser(page, user)
      await openPage(page, '/samples')
      await page.getByRole('button', { name: /^Notifications/ }).click()
      await expect(page.getByText(`${tag} 12`).first()).toBeVisible()

      expect(await popupProblems(page, 'notifications')).toEqual([])
    } finally {
      await withAdminDb((db) =>
        db.query('DELETE FROM internal.notifications WHERE title LIKE $1', [
          `${tag}%`,
        ]),
      )
    }
  })

  test('opening a record from its list never blanks the screen', async ({
    page,
  }) => {
    for (const [list, name] of [
      ['/samples', 'sample'],
      ['/experiments', 'experiment'],
      ['/materials', 'lot'],
    ] as const) {
      await openPage(page, list)
      const row = page
        .locator(`main a[href^="${list}/"]:visible`)
        .filter({ hasNotText: /new/i })
        .first()

      await expect(row).toBeVisible()
      // A phone on lab wifi, where the gap is long enough to see.
      await page.route('**/*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 150))
        await route.continue().catch(() => undefined)
      })
      await page.evaluate(() => {
        const main = document.querySelector('main')
        let blankSince: number | null = null
        let longest = 0

        const look = (now: number) => {
          const blank = !main?.innerText.trim()

          if (blank) blankSince ??= now
          else blankSince = null
          if (blankSince !== null) longest = Math.max(longest, now - blankSince)
          document.body.dataset.longestBlank = String(Math.round(longest))
          requestAnimationFrame(look)
        }

        requestAnimationFrame(look)
      })
      await row.click()
      await expect(page).toHaveURL(new RegExp(`${list}/.+`))
      await expect(page.locator('[data-page-meta]').first()).toBeVisible()

      const longest = Number(
        await page.evaluate(() => document.body.dataset.longestBlank),
      )

      expect(
        longest,
        `ms with nothing on screen, opening a ${name}`,
      ).toBeLessThan(100)
      await page.unroute('**/*')
    }
  })

  test('a long message wraps inside the screen and shows one marker', async ({
    page,
  }) => {
    const sample = await withAdminDb(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM api.records WHERE kind = 'sample'
              AND deleted_at IS NULL AND archived_at IS NULL
              ORDER BY identifier LIMIT 1`,
          )
        ).rows[0]?.id,
    )
    const long =
      'This project is archived, so nothing in it can be changed until someone restores it from the project settings.'

    await page.route(/\/rpc\/edit_sample/, (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { category: 'permission_denied', message: long },
        }),
      }),
    )
    await openPage(page, `/samples/${sample}`)
    await page.getByRole('button', { name: 'More sample actions' }).click()
    await page.getByRole('menuitem', { name: /^Edit details/ }).click()
    const dialog = page.getByRole('dialog')

    await dialog.getByLabel(/^Reason for the change/).fill('Phone check')
    await dialog.getByRole('button', { name: /^Save/ }).click()

    const message = page.locator('[data-sonner-toast]').first()

    await expect(message).toBeVisible()
    await page.waitForTimeout(700)
    const fit = await message.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const icon = el.querySelector<HTMLElement>('[data-icon]')

      return {
        left: box.left,
        right: box.right,
        width: window.innerWidth,
        overflowing: el.scrollWidth > el.clientWidth,
        iconShown: icon ? getComputedStyle(icon).display !== 'none' : false,
        textRight: Math.max(
          ...[...el.querySelectorAll('[data-title], [data-content]')].map(
            (node) => node.getBoundingClientRect().right,
          ),
        ),
      }
    })

    expect(fit.left, 'left edge').toBeGreaterThanOrEqual(0)
    expect(fit.right, 'right edge').toBeLessThanOrEqual(fit.width)
    expect(fit.overflowing, 'text runs past the message').toBe(false)
    expect(fit.textRight, 'text inside the message').toBeLessThanOrEqual(
      fit.right,
    )
    expect(fit.iconShown, 'a second marker beside the dot').toBe(false)
  })

  test('a message during a dialog leaves its buttons free', async ({
    page,
  }) => {
    // A refused save reopens its dialog with a message. On a phone the dialog
    // is a sheet along the bottom, where messages normally appear.
    const sample = await withAdminDb(
      async (db) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM api.records WHERE kind = 'sample'
              AND deleted_at IS NULL AND archived_at IS NULL
              ORDER BY identifier LIMIT 1`,
          )
        ).rows[0]?.id,
    )

    expect(sample).toBeTruthy()
    await page.route(/\/rpc\/edit_sample/, (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { category: 'permission_denied', message: 'denied' },
        }),
      }),
    )
    await openPage(page, `/samples/${sample}`)
    await page.getByRole('button', { name: 'More sample actions' }).click()
    await page.getByRole('menuitem', { name: /^Edit details/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(/^Reason for the change/).fill('Phone check')
    await dialog.getByRole('button', { name: /^Save/ }).click()

    const message = page.locator('[data-sonner-toast]').first()
    await expect(message).toBeVisible()
    await expect(dialog.getByRole('button', { name: /^Save/ })).toBeVisible()
    // Where the message comes to rest, once it has slid in.
    let box = await message.boundingBox()

    await expect
      .poll(
        async () => {
          const before = box?.y
          box = await message.boundingBox()

          return box?.y === before
        },
        { intervals: [300] },
      )
      .toBe(true)

    const title = await page.locator('main h1').first().boundingBox()

    expect(
      box?.y ?? 0,
      'the message is below the title behind the sheet',
    ).toBeGreaterThanOrEqual((title?.y ?? 0) + (title?.height ?? 0))

    for (const name of [/^Save/, 'Cancel']) {
      const button = await dialog.getByRole('button', { name }).boundingBox()
      const apart =
        !box ||
        !button ||
        box.y + box.height <= button.y ||
        button.y + button.height <= box.y

      expect(apart, `the message covers ${String(name)}`).toBe(true)
    }
  })

  test("a list's other actions sit under More and still work", async ({
    page,
  }) => {
    await openPage(page, '/pipelines')
    const more = page.locator('main [data-list-more]')
    await more.click()
    const menu = page.locator('[data-slot="popover-content"]').filter({
      visible: true,
    })
    await expect(menu).toBeVisible()
    await menu.getByText('Parameter sets').click()

    await expect(menu).toHaveCount(0)
    await expect(page).toHaveURL(/\/pipelines\/parameter-sets/)
  })

  test('record pages fit a phone', async ({ page }) => {
    const problems: string[] = []
    for (const path of await detailPages()) {
      await openPage(page, path)
      for (const p of [
        ...(await findOverflow(page)),
        ...(await underSystemBars(page)),
        ...(await pageTabProblems(page)),
        ...(await oneRowProblems(page)),
        ...(await squashedActionProblems(page)),
        ...(await clippedTabProblems(page)),
        ...(await deadStripProblems(page)),
        ...(await floatingButtonProblems(page)),
        ...(await recordHeaderProblems(page)),

        ...(/^\/projects\/[^/]+$/.test(path)
          ? await tableScrollProblems(page)
          : []),
        ...(await sweepPopups(page, path)),
      ])
        problems.push(`${path}: ${p}`)
    }
    expect(problems).toEqual([])
  })
})

test('a model’s records follow Group on a phone, and a row opens its record', async ({
  page,
}) => {
  await signIn(page)
  await emulatePhone(page)
  await page.goto('/models/aav_vector')
  await waitForHydration(page)

  const list = page.getByRole('list', { name: /AAV vector/ })

  await expect(list.locator('[data-phone-row]')).toHaveCount(5)
  await page.getByRole('button', { name: /^Group/ }).click()
  await page.getByRole('menuitem', { name: 'Serotype' }).click()
  await page.keyboard.press('Escape')
  await expect(
    list
      .getByRole('listitem')
      .filter({ hasNot: page.locator('[data-phone-row]') }),
  ).toHaveCount(3)

  await list.getByText('AAV9-CMV-EGFP').click()
  await expect(page).toHaveURL(/\/records\//)
})

test('search results on a phone end before Close in meaning starts', async ({
  page,
}) => {
  const setMeaning = (enabled: boolean) =>
    withAdminDb((db) =>
      db.query(
        `UPDATE api.workspace_settings
            SET semantic_search_enabled = $1, embeddings_profile = $2`,
        [enabled, enabled ? 'test' : null],
      ),
    )

  await setMeaning(true)

  try {
    await signIn(page)
    await emulatePhone(page)
    await page.goto('/search?q=AAV')
    await waitForHydration(page)

    const rows = page
      .getByRole('list', { name: 'Search results' })
      .getByRole('listitem')

    const meaning = page.getByTestId('search-by-meaning')

    await expect(meaning).toBeVisible()
    await expect.poll(() => rows.count()).toBeGreaterThan(8)

    const last = await rows.last().boundingBox()
    const next = await meaning.boundingBox()

    expect(last!.y + last!.height).toBeLessThanOrEqual(next!.y)
  } finally {
    await setMeaning(false)
  }
})

test('a model’s Usage tab says how many values each field holds on a phone', async ({
  page,
}) => {
  await signIn(page)
  await emulatePhone(page)
  await page.goto('/models/aav_vector/usage')
  await waitForHydration(page)
  await expect(
    page.getByRole('list', { name: 'Field usage' }).getByText('5 values'),
  ).toHaveCount(5)
})
