import { test, expect } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'

const user = '00000000-0000-4000-8000-000000000310'

const project = '00000000-0000-4000-8000-000000000320'
const filesTab = `/projects/${project}/files`

const legacyShell = 'aside[aria-label="Application navigation"]'
const mainNavs = 'nav[aria-label="Main"]'
const sideNav = 'nav[aria-label="Main"].w-nav'
const iconRail = 'nav[aria-label="Main"].w-12'

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, user)
})

test('the project files tab keeps the icon rail at 1024', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto(filesTab)

  await expect(page.locator(legacyShell)).toHaveCount(0)

  await expect(page.locator(iconRail)).toBeVisible()
  await expect(page.locator(sideNav)).toBeHidden()
  await expect(page.locator(`${mainNavs}:visible`)).toHaveCount(1)
})

test('the project files tab opens the sidebar as a drawer at 390', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(filesTab)

  await expect(page.locator(legacyShell)).toHaveCount(0)

  await expect(page.locator(iconRail)).toBeHidden()
  await expect(page.locator(sideNav)).toBeHidden()
  const drawer = page.getByRole('dialog')

  await expect(async () => {
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(drawer).toBeVisible({ timeout: 2_000 })
  }).toPass()

  for (const label of ['Home', 'Inbox', 'Projects', 'Settings']) {
    await expect(drawer.getByRole('link', { name: label })).toBeVisible()
  }
})

test('the project files tab keeps its section navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(filesTab)

  const sections = page.locator('nav[aria-label="Project sections"]')
  await expect(sections).toBeVisible()
  for (const label of ['Overview', 'Milestones', 'Files', 'Settings']) {
    await expect(sections.getByRole('link', { name: label })).toBeVisible()
  }
})

test('the recorded internal reference route renders no product shell', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto('/foundations')

  await expect(page.locator(legacyShell)).toHaveCount(0)
  await expect(page.locator(mainNavs)).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Visual rules and semantic tokens' }),
  ).toBeVisible()
})
