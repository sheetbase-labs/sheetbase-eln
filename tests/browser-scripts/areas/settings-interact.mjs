import { check, discover, done, go, launch } from '../helpers.mjs'

const ids = await discover()
const { browser, page, errors } = await launch()

const sections = [
  ['General', '/settings/workspace'],
  ['Members and roles', '/settings/workspace/members'],
  ['Electronic signatures', '/settings/workspace/signatures'],
  ['Instruments and parsers', '/settings/lab/instruments'],
  ['Integrations', '/settings/workspace/integrations'],
  ['Project access', '/settings/workspace/access'],
  ['Audit and retention', '/settings/workspace/audit'],
  ['API and SDK', '/settings/account/api'],
  ['Profile', '/settings/account/profile'],
  ['Notifications', '/settings/account/notifications'],
]
for (const [label, path] of sections) {
  await go(page, path)
  check(
    (await page.getByRole('heading', { level: 1 }).count()) === 1,
    `settings ${label} shows one h1`,
  )
}

await go(page, '/settings/workspace/members')
const invite = page.getByRole('button', { name: /Invite people/i })
if (await invite.count()) {
  await invite.first().click()
  await page.waitForTimeout(600)
  check(
    (await page.getByRole('dialog').count()) > 0,
    'members invite dialog opens',
  )
  await page.keyboard.press('Escape')
}

await go(page, '/settings/workspace/audit')
const opFilter = page.getByLabel('Operation')
if (await opFilter.count()) {
  const options = await opFilter.locator('option').count()
  if (options > 2) {
    let narrowed = false
    for (let i = 1; i < options && !narrowed; i++) {
      await opFilter.selectOption({ index: i })
      await page.waitForTimeout(800)
      narrowed =
        (await page.getByText(/\d+ entries/i).count()) > 0 ||
        (await page.getByText(/No audit entries match/i).count()) > 0
    }
    check(narrowed, 'audit operation filter reports a narrowed count')
  } else {
    check(options > 1, 'audit operation filter is present')
  }
}

await go(page, '/settings/workspace/access')
const grant = page.getByRole('button', { name: /Grant access/i })
if (await grant.count()) {
  await grant.first().click()
  await page.waitForTimeout(600)
  check(
    (await page.getByRole('dialog').count()) > 0,
    'access grant dialog opens',
  )
  await page.keyboard.press('Escape')
}

await done(browser, errors, 'settings')
