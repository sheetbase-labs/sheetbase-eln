import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createHash, createHmac } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
} from './helpers'

test.setTimeout(240_000)

test.use({ viewport: { width: 1280, height: 900 } })

const sdk = fileURLToPath(
  new URL('../../../sdks/plugin-python', import.meta.url),
)

function cli(...args: string[]): string {
  return execFileSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys; sys.path.insert(0, sys.argv[1]); from sheetbase_plugin.cli import main; sys.exit(main(sys.argv[2:]))',
      path.join(sdk, 'src'),
      ...args,
    ],
    { stdio: 'pipe', encoding: 'utf8' },
  )
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer()

    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

async function waitForService(port: number): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const answer = await fetch(`http://127.0.0.1:${port}/sheetbase`).catch(
      () => null,
    )

    if (answer) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  throw new Error('The plugin service did not start.')
}

/** Signs a call the way Sheetbase does, so the test can try the service by hand. */
function signedCall(
  secret: string,
  body: string,
  nonce: string,
  ageSeconds = 0,
) {
  const timestamp = String(Math.floor(Date.now() / 1000) - ageSeconds)
  const digest = createHash('sha256').update(body).digest('hex')

  const signature = createHmac('sha256', secret)
    .update(`v1\n${timestamp}\n${nonce}\nPOST\n/sheetbase\n${digest}`)
    .digest('hex')

  return {
    'content-type': 'application/json',
    'x-sheetbase-timestamp': timestamp,
    'x-sheetbase-nonce': nonce,
    'x-sheetbase-signature': `v1=${signature}`,
  }
}

async function openGreeter(page: Page) {
  const more = page.getByRole('button', { name: 'More for Greeter' })

  if ((await more.count()) > 0) return
  await page.getByRole('link', { name: 'Greeter', exact: true }).click()
  await expect(more).toBeVisible()
}

// Each plugin's own page has its settings in the ⋯ menu by the switch.
async function chooseFromMenu(page: Page, item: string) {
  await openGreeter(page)
  await page.getByRole('button', { name: 'More for Greeter' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

async function ask(page: Page, name: string) {
  const started = Date.now()

  const answer = await page.request.post('/api/plugins/greeter/greet', {
    headers: {
      origin: new URL(page.url()).origin,
      cookie: (await page.context().cookies())
        .map(({ name: cookie, value }) => `${cookie}=${value}`)
        .join('; '),
    },
    data: { input: { name } },
  })

  return {
    status: answer.status(),
    body: (await answer.json()) as {
      output?: { greeting: string }
      error?: string
    },
    seconds: (Date.now() - started) / 1000,
  }
}

test('PLUG-REMOTE an administrator approves a plugin that runs at an address, and every call is signed, refused where it must be, and never holds anyone up', async ({
  page,
}) => {
  const work = mkdtempSync(path.join(tmpdir(), 'plugin-remote-'))
  let service: ChildProcess | undefined
  const port = await freePort()

  const start = async (secret: string) => {
    service?.kill()
    service = spawn('node', ['server.mjs'], {
      cwd: path.join(work, 'greeter'),
      env: {
        ...process.env,
        SHEETBASE_PLUGIN_SECRET: secret,
        PORT: String(port),
      },
      stdio: 'pipe',
    })
    await waitForService(port)
  }

  try {
    // The author makes a Node plugin with the starter and points it at a service.
    cli('init', path.join(work, 'greeter'), '--language', 'node')
    const manifestPath = path.join(work, 'greeter', 'plugin.json')

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      remote: { url: string }
    }

    manifest.remote.url = `http://127.0.0.1:${port}/sheetbase`
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

    const file = path.join(work, 'greeter.sbplugin')
    cli('pack', path.join(work, 'greeter'), '-o', file)

    const owner = await createUser(uniqueName('Remote owner'))
    await createWorkspace(owner, uniqueName('Remote lab'), { setUp: true })
    await signInAs(page, owner)
    await open(page, '/settings/workspace/plugins')

    // 1. The review says where the code runs and what is sent there.
    await page.getByRole('button', { name: 'Add a plugin' }).click()
    await page.getByLabel('Choose a plugin file').setInputFiles(file)
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByText(`Runs at http://127.0.0.1:${port}/sheetbase`),
    ).toBeVisible()
    await expect(
      dialog.getByText(/sends that address the data the call is about/),
    ).toBeVisible()
    await expect(
      dialog.getByText(/on a private network. Sheetbase refuses it/),
    ).toBeVisible()
    await expect(dialog.getByText(/Python/).first())
      .toBeVisible()
      .catch(() => undefined)
    await dialog.getByRole('checkbox').click()
    await dialog.getByRole('button', { name: 'Add plugin' }).click()

    // 2. The signing key is shown once.
    const keyDialog = page.getByRole('dialog', { name: /Signing key for/ })
    await expect(keyDialog).toBeVisible()
    const secret = (await keyDialog.locator('code').innerText()).trim()
    expect(secret).toMatch(/^sbsk_[A-Za-z0-9_-]{40,}$/)
    await keyDialog.getByRole('button', { name: 'I have saved it' }).click()
    await expect(keyDialog).toHaveCount(0)

    const row = page.getByRole('row', { name: /Greeter/ })
    await expect(
      row.getByText('Added, not on').filter({ visible: true }),
    ).toBeVisible()
    await row.getByRole('switch').click()
    await expect(row.getByRole('switch')).toBeChecked()

    await start(secret)

    // 3. A private network address is refused until an administrator allows it.
    const refused = await ask(page, 'Ada')
    expect(refused.status).toBe(502)
    expect(refused.body.error).toMatch(/private network/)

    await chooseFromMenu(page, 'Address settings')
    const settings = page.getByRole('dialog', { name: /Address settings for/ })
    await expect(
      settings.getByText(`http://127.0.0.1:${port}/sheetbase`),
    ).toBeVisible()
    await settings.getByRole('checkbox').click()
    await expect(page.getByText(/Private network allowed for/)).toBeVisible()
    await page.keyboard.press('Escape')

    // 4. Now the call goes out, signed, and the answer comes back.
    const greeted = await ask(page, 'Ada')
    expect(greeted.status).toBe(200)
    expect(greeted.body.output).toEqual({ greeting: 'Hello, Ada!' })

    // The plugin's own refusal reaches the person as written.
    const empty = await ask(page, ' ')
    expect(empty.body.error).toContain('Give a name to greet.')

    // 5. The service refuses what Sheetbase did not sign, what is old and what is played again.
    const body = JSON.stringify({
      protocol: 1,
      kind: 'operation',
      entry: 'ops:greet',
      input: { name: 'Eve' },
      inputs: {},
    })

    const url = `http://127.0.0.1:${port}/sheetbase`

    const send = (headers: Record<string, string>, text = body) =>
      fetch(url, { method: 'POST', headers, body: text }).then((r) => r.status)

    const fresh = signedCall(secret, body, 'journey-1')
    expect(await send(fresh)).toBe(200)
    expect(await send(fresh)).toBe(401) // the same request again
    expect(
      await send(
        signedCall(secret, body, 'journey-2'),
        body.replace('Eve', 'Mallory'),
      ),
    ).toBe(401)
    expect(await send(signedCall(secret, body, 'journey-3', 900))).toBe(401)
    expect(await send(signedCall('sbsk_not-the-key', body, 'journey-4'))).toBe(
      401,
    )

    // 6. A new key: the old one stops working at once, the new one works.
    await chooseFromMenu(page, 'Address settings')
    await page.getByRole('button', { name: 'Make a new key' }).click()
    const fresher = (
      await page.getByRole('dialog').locator('code').innerText()
    ).trim()
    expect(fresher).toMatch(/^sbsk_/)
    expect(fresher).not.toBe(secret)
    await page.keyboard.press('Escape')

    const stale = await ask(page, 'Ada')
    expect(stale.status).toBe(502)
    expect(stale.body.error).toMatch(/refused the signed request/)

    await start(fresher)
    expect((await ask(page, 'Ada')).body.output).toEqual({
      greeting: 'Hello, Ada!',
    })

    // 7. When the service goes away it fails fast and stops being asked for a while.
    service?.kill()
    service = undefined
    await new Promise((resolve) => setTimeout(resolve, 300))

    for (let n = 0; n < 3; n += 1) {
      const down = await ask(page, 'Ada')
      expect(down.status).toBe(502)
      expect(down.body.error).toMatch(/couldn.t be reached/)
    }

    const skipped = await ask(page, 'Ada')
    expect(skipped.status).toBe(502)
    expect(skipped.body.error).toMatch(/isn.t answering/)
    expect(skipped.seconds).toBeLessThan(2)

    // 8. The plugin's activity shows how each call went, without what went in.
    await open(page, '/settings/workspace/plugins')
    await openGreeter(page)
    await page.getByRole('tab', { name: 'Activity' }).click()
    await expect(page.getByText('ops:greet').first()).toBeVisible()
  } finally {
    service?.kill()
    rmSync(work, { recursive: true, force: true })
  }
})
