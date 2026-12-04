import { expect, test } from 'playwright/test'

import { DESIGN_SCREEN_SIZES } from './design-states'
import { visitDesignState } from './state-driver'

for (const theme of ['light', 'dark'] as const) {
  test(`installed package matches States filter builder — ${theme}`, async ({
    page,
  }) => {
    await visitDesignState(page, {
      screen: 'States',
      route: '/sheetbase-components',
      user: 'gareth',
      theme,
      size: DESIGN_SCREEN_SIZES.States,
    })
    const builder = page.locator('.sb-filter-builder')
    await expect(builder).toBeVisible()
    const reference = `States-filter-builder-${theme}.png`

    await expect(builder).toHaveScreenshot(reference)

    await page.addStyleTag({
      content: '.sb-filter-builder { padding: 24px !important; }',
    })
    await expect(
      expect(builder).toHaveScreenshot(reference, { timeout: 1000 }),
    ).rejects.toThrow(/pixels .*are different/)
  })
}
