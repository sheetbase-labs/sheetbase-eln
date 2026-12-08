import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn } from './journeys/helpers'

test.setTimeout(90_000)

const scrollTopOfList = (page: Page) =>
  page.evaluate(() => {
    const scrollers = Array.from(document.querySelectorAll('.mx-pane *'))
      .filter(
        (el) =>
          el.scrollHeight > el.clientHeight + 50 &&
          /auto|scroll/.test(getComputedStyle(el).overflowY),
      )
      .sort((a, b) => b.scrollHeight - a.scrollHeight)

    return scrollers[0]?.scrollTop ?? -1
  })

for (const list of ['/experiments', '/samples']) {
  test(`${list} keeps its place when you come back`, async ({ page }) => {
    await signIn(page)
    await open(page, list)
    await expect(
      page.locator(`.mx-pane a[href^="${list}/"]:visible`).nth(8),
    ).toBeVisible()

    const box = await page.locator('.mx-pane').first().boundingBox()

    if (!box) throw new Error('no pane')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 400)
    await expect.poll(() => scrollTopOfList(page)).toBeGreaterThan(100)
    const left = await scrollTopOfList(page)
    await page.waitForTimeout(500)

    // Click a record that is on screen, not a fixed point: a group heading or
    // spacer can sit at the centre of the pane depending on the data.
    await page.locator(`.mx-pane a[href^="${list}/"]:visible`).evaluateAll(
      (links, paneBox) => {
        const inView = links.find((link) => {
          const rect = link.getBoundingClientRect()

          return (
            rect.top > paneBox.y + 120 &&
            rect.bottom < paneBox.y + paneBox.height - 20 &&
            rect.height > 0
          )
        })

        if (!(inView instanceof HTMLElement))
          throw new Error('no record in view')
        inView.click()
      },
      { y: box.y, height: box.height },
    )
    await page.waitForURL((url) => url.pathname !== list)
    await page.goBack()

    await expect.poll(() => scrollTopOfList(page), { timeout: 8000 }).toBe(left)
  })
}
