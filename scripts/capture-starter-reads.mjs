/**
 * Writes src/lib/starter-reads.json: the reads each main page makes, taken from
 * a tour of a running app (see src/lib/starter-reads.ts for what they are for).
 *
 * Usage: node scripts/capture-starter-reads.mjs [baseUrl]   (default http://localhost:3000)
 *
 * Opens each page in a fresh browser as the app's own person, waits for the page
 * to settle, and takes the reads the warm start learned (browser storage). The
 * person's and lab's ids become marks, and a read that names any other id or a
 * date is dropped, so what stays is what every person's page asks for. Run it
 * against an app with the demo data after a page's reads change; a stale entry
 * only costs a wasted read, which the page drops.
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const baseUrl = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

export const PAGES = [
  '/',
  '/inbox',
  '/schedule',
  '/projects',
  '/experiments',
  '/requests',
  '/reports',
  '/samples',
  '/materials',
  '/registry',
  '/instruments',
  '/datasets',
  '/analysis',
  '/pipelines',
  '/protocols',
  '/templates',
  '/models',
]

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const DATE = /20\d\d-\d\d-\d\d|20\d\d%2D\d\d/

/** The reads of one learned page, with the ids marked and the unshareable ones gone. */
export function starterFrom(reads, ids) {
  const mark = (text) =>
    text
      .split(ids.user)
      .join('__USER_ID__')
      .split(ids.workspace)
      .join('__WORKSPACE_ID__')

  const out = []

  for (const read of reads) {
    const path = mark(read.path)
    const body = read.body === undefined ? undefined : mark(read.body)
    const text = `${path}\n${body ?? ''}`

    if (UUID.test(text) || DATE.test(text)) continue
    const starterRead = { method: read.method, path, headers: read.headers }

    if (body !== undefined) starterRead.body = body
    out.push(starterRead)
  }

  return out
}

async function main() {
  const browser = await chromium.launch()

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })

  const page = await context.newPage()
  let ids = null

  for (const path of PAGES) {
    await page.goto(baseUrl + path, { waitUntil: 'load' })
    await page.waitForTimeout(7000)
    ids ??= await page.evaluate(() => window.__sheetbaseStarterIds ?? null)
  }

  const stored = await page.evaluate(() =>
    localStorage.getItem('sheetbase.warm-start.v1'),
  )

  await browser.close()

  if (!stored) throw new Error('the app learned no reads')

  if (!ids)
    throw new Error(
      'the page left no starter ids; open it as a signed-in person',
    )

  const { templates } = JSON.parse(stored)
  const pages = {}

  for (const path of PAGES) {
    const reads = starterFrom(templates[path] ?? [], ids)

    if (reads.length > 0) pages[path] = reads
  }

  const file = new URL('../src/lib/starter-reads.json', import.meta.url)

  writeFileSync(file, `${JSON.stringify({ pages }, null, 2)}\n`)
  // The repository formats its JSON, and its checks refuse a file that is not.
  execFileSync('node_modules/.bin/prettier', ['--write', file.pathname])
  process.stdout.write(
    `${Object.entries(pages)
      .map(([p, r]) => `${p}: ${r.length}`)
      .join('\n')}\n`,
  )
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
