/**
 * Journey BACKUP-OFFSITE: an admin sends backups off-site from Settings, the
 * whole flow with its state at each step: the same-database warning, saving
 * and testing a bucket (sealed secret, nothing left behind), a backup that
 * lands in the bucket and downloads byte for byte, a failing bucket that
 * raises one alert and not a second, and the target removed again.
 *
 * The bucket is a small S3-compatible server run by the test; the app talks to
 * it exactly as it would to R2, B2 or MinIO.
 */
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  reload,
  signInAs,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

const SECRET = 'e2e-secret-key-never-shown'

interface FakeBucket {
  url: string
  objects: Map<string, Buffer>
  /** While true every write is refused, like a key that lost its permission. */
  refuseWrites: boolean
  close: () => Promise<void>
}

async function startBucket(): Promise<FakeBucket> {
  const objects = new Map<string, Buffer>()
  const state = { refuseWrites: false }

  const server: Server = createServer((request, response) => {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0])
    const chunks: Buffer[] = []

    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const send = (status: number, body = '', headers = {}) => {
        response.writeHead(status, headers)
        response.end(body)
      }

      const error = (status: number, code: string) =>
        send(status, `<Error><Code>${code}</Code></Error>`, {
          'content-type': 'application/xml',
        })

      if (request.method === 'PUT') {
        if (state.refuseWrites) return error(403, 'AccessDenied')
        objects.set(path, Buffer.concat(chunks))

        return send(200, '', { etag: '"x"' })
      }

      const found = objects.get(path)

      if (request.method === 'DELETE') {
        objects.delete(path)

        return send(204)
      }

      if (!found) return error(404, 'NoSuchKey')

      if (request.method === 'HEAD')
        return send(200, '', { 'content-length': String(found.length) })

      response.writeHead(200, { 'content-length': String(found.length) })
      response.end(found)
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${port}`,
    objects,
    get refuseWrites() {
      return state.refuseWrites
    },
    set refuseWrites(value: boolean) {
      state.refuseWrites = value
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

test('an admin sends backups off-site and hears when one fails', async ({
  page,
}) => {
  const bucket = await startBucket()
  const owner = await createUser(uniqueName('Backup admin'))
  const workspaceId = await createWorkspace(owner, uniqueName('Backup lab'), {
    setUp: true,
  })

  try {
    await signInAs(page, owner)
    await open(page, '/settings/workspace/backups')

    // 1. Out of the box a copy sits with the data, and the page says so.
    await expect(page.getByText(/would be lost with it/)).toBeVisible()
    await expect(page.getByText('Off-site copy', { exact: true })).toBeVisible()

    // 2. Saving a bucket tests it: write, read back, delete.
    await page
      .getByRole('textbox', { name: 'Bucket', exact: true })
      .fill('e2e-backups')
    await page.getByRole('textbox', { name: /^Endpoint/ }).fill(bucket.url)
    await page
      .getByRole('textbox', { name: 'Access key ID', exact: true })
      .fill('AKIAE2E')
    await page.getByRole('textbox', { name: /^Secret access key/ }).fill(SECRET)
    await page.getByRole('textbox', { name: /^Folder/ }).fill('lab')
    await page.getByRole('button', { name: 'Save and test' }).click()
    await expect(
      page.getByText('Off-site copy saved and working'),
    ).toBeVisible()
    await expect(
      page.getByText(/wrote, read back and deleted a file/),
    ).toBeVisible()
    await expect(page.getByText(/would be lost with it/)).toHaveCount(0)
    expect(bucket.objects.size).toBe(0)

    const stored = await withAdminDb((db) =>
      db.query(
        `select secret_sealed, last_test_error from internal.workspace_backup_targets where workspace_id = $1`,
        [workspaceId],
      ),
    )

    expect(stored.rows[0].secret_sealed).not.toContain(SECRET)
    expect(stored.rows[0].last_test_error).toBeNull()
    // The key is never sent back to the page.
    await expect(
      page.getByRole('textbox', { name: /^Secret access key/ }),
    ).toHaveValue('')
    await expect(page.locator('body')).not.toContainText(SECRET)

    // 3. A backup now goes to the bucket and is recorded as done.
    await page.getByRole('button', { name: 'Back up now' }).click()
    await expect(page.getByText('Backup finished')).toBeVisible()

    const done = await withAdminDb((db) =>
      db.query(
        `select id, destination, status, sha256, byte_size, storage_key
           from internal.workspace_backups where workspace_id = $1`,
        [workspaceId],
      ),
    )

    expect(done.rows).toHaveLength(1)
    expect(done.rows[0]).toMatchObject({
      destination: 's3',
      status: 'succeeded',
    })

    const copy = bucket.objects.get(
      `/e2e-backups/lab/${done.rows[0].storage_key}`,
    )

    expect(copy).toBeDefined()
    expect(createHash('sha256').update(copy!).digest('hex')).toBe(
      done.rows[0].sha256,
    )

    // 4. The page downloads the very same bytes back out of the bucket.
    const download = await page.request.get(
      `/api/export/workspace-backup/${done.rows[0].id}`,
      {
        headers: {
          cookie: (await page.context().cookies())
            .map(({ name, value }) => `${name}=${value}`)
            .join('; '),
        },
      },
    )

    expect(download.status()).toBe(200)
    expect(
      createHash('sha256')
        .update(await download.body())
        .digest('hex'),
    ).toBe(done.rows[0].sha256)

    // 5. The bucket starts refusing the key: the backup fails, once, loudly.
    bucket.refuseWrites = true

    const failedRuns = () =>
      withAdminDb(async (db) =>
        Number(
          (
            await db.query(
              `select count(*) as n from internal.workspace_backups where workspace_id = $1 and status = 'failed'`,
              [workspaceId],
            )
          ).rows[0].n,
        ),
      )

    for (const count of [1, 2]) {
      await page.getByRole('button', { name: 'Back up now' }).click()
      await expect.poll(failedRuns).toBe(count)
      await expect(
        page.getByRole('button', { name: 'Back up now' }),
      ).toBeEnabled()
    }

    await expect(
      page.getByText('Failed', { exact: true }).first(),
    ).toBeVisible()

    await expect
      .poll(async () =>
        withAdminDb(async (db) => {
          const alerts = await db.query(
            `select title, body from internal.notifications
              where workspace_id = $1 and user_id = $2 and event_type = 'backup_alert'`,
            [workspaceId, owner.id],
          )

          return alerts.rows.length
        }),
      )
      .toBe(1)

    const failed = await withAdminDb((db) =>
      db.query(
        `select (select count(*) from internal.workspace_backups where workspace_id = $1 and status = 'failed') as failed,
                (select count(*) from api.change_events where workspace_id = $1 and payload->>'effect' = 'backup_failed') as events`,
        [workspaceId],
      ),
    )

    expect(Number(failed.rows[0].failed)).toBe(2)
    // One announcement for the same problem, though it failed twice.
    expect(Number(failed.rows[0].events)).toBe(1)

    // The alert reaches the bell, with a way to the page.
    await reload(page)
    await page.getByRole('button', { name: /^Notifications/ }).click()
    await expect(page.getByText('A backup failed').first()).toBeVisible()
    await expect(page.getByText(/refused these keys/).first()).toBeVisible()
    await page.keyboard.press('Escape')

    // 6. Mending the bucket and testing again shows it working.
    bucket.refuseWrites = false
    await page.getByRole('button', { name: 'Test again' }).click()
    await expect(
      page.getByText(/wrote, read back and deleted a file/),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Back up now' }).click()
    await expect(page.getByText('Backup finished').last()).toBeVisible()

    const clear = await withAdminDb((db) =>
      db.query(
        `select last_alert_kind from internal.workspace_backup_settings where workspace_id = $1`,
        [workspaceId],
      ),
    )

    expect(clear.rows[0].last_alert_kind).toBeNull()

    // 7. Removing the target puts copies back with the data, and says so.
    await page.getByRole('button', { name: 'Remove' }).click()
    await expect(page.getByText('Off-site copy removed')).toBeVisible()
    await expect(page.getByText(/would be lost with it/)).toBeVisible()
  } finally {
    await bucket.close()
  }
})
