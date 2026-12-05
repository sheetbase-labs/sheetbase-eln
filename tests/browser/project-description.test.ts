import { randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

const FIRST =
  'Make **AAV9** at scale.\n\n- Transfer the process\n- Qualify the run'
const SECOND = 'Hand the process to the plant team.'

async function stored(projectId: string): Promise<string | null> {
  const database = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await database.connect()

  try {
    const { rows } = await database.query<{ description: string | null }>(
      'SELECT description FROM api.projects WHERE id=$1',
      [projectId],
    )

    return rows[0]?.description ?? null
  } finally {
    await database.end()
  }
}

function descriptionWrite(page: Page) {
  return page.waitForResponse(
    (result) =>
      result.url().includes('/api/db/rpc/set_project_description') &&
      result.request().method() === 'POST',
  )
}

test('a project is described from creation, written in the notebook editor with Undo, cleared and typed again', async ({
  page,
}) => {
  await signInAsDesignUser(page, DESIGN_USER)
  const title = `Description journey ${randomUUID()}`
  let projectId: string | undefined

  try {
    await page.goto('/projects')
    await waitForHydration(page)
    await page.getByRole('button', { name: 'New project', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'New project' })
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(title)
    await dialog
      .getByRole('textbox', { name: 'Description', exact: true })
      .fill(FIRST)
    const created = page.waitForResponse(
      (result) =>
        result.url().includes('/api/db/rpc/create_project') &&
        result.request().method() === 'POST',
    )
    const described = descriptionWrite(page)

    await dialog
      .getByRole('button', { name: 'Create project', exact: true })
      .click()
    projectId = (await (await created).json()).id
    expect((await described).ok()).toBe(true)
    expect(await stored(projectId!)).toBe(FIRST)

    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}`))
    const box = page.getByTestId('project-description')
    const editor = box.getByRole('textbox')
    await expect(editor.locator('strong')).toHaveText('AAV9')
    await expect(editor.getByRole('listitem')).toHaveCount(2)
    await expect(
      page.getByRole('button', { name: /edit description/i }),
    ).toHaveCount(0)

    await editor.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type(SECOND)
    const edited = descriptionWrite(page)

    await page.getByRole('heading', { level: 1 }).first().click()
    expect((await edited).ok()).toBe(true)
    await expect(editor).toHaveText(SECOND)
    expect(await stored(projectId!)).toBe(SECOND)

    const undone = descriptionWrite(page)

    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    expect((await undone).ok()).toBe(true)
    await expect(editor.locator('strong')).toHaveText('AAV9')
    expect(await stored(projectId!)).toBe(FIRST)

    await editor.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.press('Delete')
    const cleared = descriptionWrite(page)

    await page.getByRole('heading', { level: 1 }).first().click()
    expect((await cleared).ok()).toBe(true)
    expect(await stored(projectId!)).toBeNull()
    await expect(box.locator('[data-placeholder]')).toBeVisible()

    await editor.click()

    const rested = descriptionWrite(page)

    await page.keyboard.type(SECOND)
    expect((await rested).ok()).toBe(true)
    await page.reload()
    await expect(page.getByTestId('project-description')).toContainText(SECOND)

    const summary = await page.evaluate(async (id) => {
      const response = await fetch('/api/db/rpc/project_list_summary', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      const rows: Array<{ id: string; description: string | null }> =
        await response.json()

      return rows.find((row) => row.id === id)?.description ?? null
    }, projectId!)

    expect(summary).toBe(SECOND)
  } finally {
    if (projectId) {
      const database = new Client({
        connectionString: process.env.MIGRATION_DATABASE_URL,
      })

      await database.connect()

      try {
        await database.query('DELETE FROM api.projects WHERE id=$1', [
          projectId,
        ])
      } finally {
        await database.end()
      }
    }
  }
})
