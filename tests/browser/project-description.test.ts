import { randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

/** The design's workspace owner, who leads and manages the seeded projects. */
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

/** Waits for the description write the page makes, and returns what it sent. */
function descriptionWrite(page: Page) {
  return page.waitForResponse(
    (result) =>
      result.url().includes('/api/db/rpc/set_project_description') &&
      result.request().method() === 'POST',
  )
}

test('a project is described from creation, edited in place with Undo, cleared and added again', async ({
  page,
}) => {
  await signInAsDesignUser(page, DESIGN_USER)
  const title = `Description journey ${randomUUID()}`
  let projectId: string | undefined

  try {
    // 1. Written in the create form: the project starts with it.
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

    // 2. It is on the Overview, read as Markdown.
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}`))
    const text = page.getByTestId('project-description')
    await expect(text.locator('[data-streamdown="strong"]')).toHaveText('AAV9')
    await expect(text.getByRole('listitem')).toHaveCount(2)

    // 3. Edited where it stands: leaving the field saves, nothing to press.
    await page
      .getByRole('button', { name: 'Edit description', exact: true })
      .click()
    const field = page.getByRole('textbox', { name: 'Project description' })
    await expect(field).toHaveValue(FIRST)
    await field.fill(SECOND)
    const edited = descriptionWrite(page)
    await page.getByRole('heading', { level: 1 }).first().click()
    expect((await edited).ok()).toBe(true)
    await expect(text).toHaveText(SECOND)
    expect(await stored(projectId!)).toBe(SECOND)

    // 4. Undo puts the first text back, on screen and in the database.
    const undone = descriptionWrite(page)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    expect((await undone).ok()).toBe(true)
    await expect(text.locator('[data-streamdown="strong"]')).toHaveText('AAV9')
    expect(await stored(projectId!)).toBe(FIRST)

    // 5. Escape discards what was typed.
    await page
      .getByRole('button', { name: 'Edit description', exact: true })
      .click()
    await page
      .getByRole('textbox', { name: 'Project description' })
      .fill('Never saved')
    await page.keyboard.press('Escape')
    await expect(text.locator('[data-streamdown="strong"]')).toHaveText('AAV9')
    expect(await stored(projectId!)).toBe(FIRST)

    // 6. Emptying it clears it, and the page invites a new one.
    await page
      .getByRole('button', { name: 'Edit description', exact: true })
      .click()
    await page.getByRole('textbox', { name: 'Project description' }).fill('')
    const cleared = descriptionWrite(page)
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    expect((await cleared).ok()).toBe(true)
    expect(await stored(projectId!)).toBeNull()
    const add = page.getByRole('button', {
      name: 'Add a description',
      exact: true,
    })
    await expect(add).toBeVisible()

    // 7. Added again, it survives a reload and reads back through the API.
    await add.click()
    await page
      .getByRole('textbox', { name: 'Project description' })
      .fill(SECOND)
    const added = descriptionWrite(page)
    await page.keyboard.press('Control+Enter')
    expect((await added).ok()).toBe(true)
    await page.reload()
    await expect(page.getByTestId('project-description')).toHaveText(SECOND)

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
