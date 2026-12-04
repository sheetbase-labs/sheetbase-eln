import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { z } from 'zod'

const DESIGN = resolve('docs/knowledge/design/ui-system-v3')
const CANVAS = join(DESIGN, 'canvas')
const OUT = resolve('tests/visual/design-reference')
const THEMES = ['light', 'dark'] as const

const RENDER_CONCURRENCY = 4

const FONTS = [
  { family: 'Inter', pkg: 'inter' },
  { family: 'Instrument Sans', pkg: 'instrument-sans' },
  { family: 'JetBrains Mono', pkg: 'jetbrains-mono' },
]

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json'],
  ['.woff2', 'font/woff2'],
])

function resolveAsset(pathname: string): string | null {
  const path = decodeURIComponent(pathname)

  if (path === '/support.js') return join(DESIGN, 'runtime', 'dc-runtime.js')

  if (path.startsWith('/ds/sheetbase/components/')) {
    return join(DESIGN, 'design-system', 'components', path.slice(25))
  }

  if (path.startsWith('/fonts/')) {
    const [, , pkg, ...rest] = path.split('/')

    if (!FONTS.some((font) => font.pkg === pkg)) return null

    return join(
      resolve('node_modules/@fontsource-variable'),
      pkg,
      'files',
      rest.join('/'),
    )
  }

  const file = normalize(join(CANVAS, path))

  return file.startsWith(CANVAS + sep) ? file : null
}

async function fontCss(base: string): Promise<string> {
  const parts = await Promise.all(
    FONTS.map(async ({ family, pkg }) => {
      const css = await readFile(
        resolve('node_modules/@fontsource-variable', pkg, 'index.css'),
        'utf8',
      )

      return css
        .replace(/font-family: '[^']+';/g, `font-family: '${family}';`)
        .replace(/url\(\.\/files\//g, `url(${base}/fonts/${pkg}/`)
    }),
  )

  return parts.join('\n')
}

async function main() {
  const canvas = z
    .object({
      boards: z.record(
        z.string(),
        z.object({ w: z.number().positive(), h: z.number().positive() }),
      ),
    })
    .parse(JSON.parse(await readFile(join(CANVAS, 'canvas.json'), 'utf8')))

  const wanted = new Set(
    process.argv.slice(2).filter((arg) => !arg.startsWith('--')),
  )

  const boards = Object.entries(canvas.boards)
    .map(([file, board]) => ({ name: file.replace(/\.dc\.html$/, ''), board }))
    .filter(({ name }) => wanted.size === 0 || wanted.has(name))

  if (boards.length === 0) throw new Error('No matching design screens')

  const server = createServer((req, res) => {
    const file = resolveAsset(new URL(req.url ?? '/', 'http://x').pathname)

    if (!file) {
      res.writeHead(404).end()

      return
    }

    readFile(file).then(
      (body) => {
        res.writeHead(200, {
          'content-type':
            TYPES.get(extname(file)) ?? 'application/octet-stream',
        })
        res.end(body)
      },
      () => res.writeHead(404).end(),
    )
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = z.object({ port: z.number() }).parse(server.address())
  const base = `http://127.0.0.1:${address.port}`
  const fonts = await fontCss(base)

  await mkdir(OUT, { recursive: true })

  const hash = createHash('sha256')

  for (const dir of [
    CANVAS,
    join(DESIGN, 'design-system'),
    join(DESIGN, 'runtime'),
  ]) {
    const names = (await readdir(dir, { recursive: true })).sort()

    for (const name of names) {
      const path = join(dir, name)
      const info = await stat(path).catch(() => undefined)

      if (!info?.isFile()) continue
      hash.update(`${path}:${info.size}`)
    }
  }

  hash.update(await readFile(new URL(import.meta.url)))
  const renderHash = hash.digest('hex')
  const marker = join(OUT, '.render-hash')

  if (process.argv.includes('--if-stale')) {
    const current = await readFile(marker, 'utf8').catch(() => '')

    const expected = boards.flatMap(({ name }) =>
      THEMES.map((theme) => join(OUT, `${name}-${theme}.png`)),
    )

    const present = (
      await Promise.all(
        expected.map((path) =>
          stat(path).then(
            (info) => info.size > 0,
            () => false,
          ),
        ),
      )
    ).every(Boolean)

    if (current.trim() === renderHash && present) {
      console.log(`References are current (${expected.length} images)`)
      server.close()

      return
    }
  }

  const browser = await chromium.launch()
  let failures = 0

  try {
    for (const theme of THEMES) {
      const context = await browser.newContext({
        colorScheme: theme,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'en-GB',
        timezoneId: 'Europe/London',
      })

      await context.addInitScript((value) => {
        localStorage.setItem('sheetbase-theme', value)
        localStorage.setItem('sheetbase.theme', value)
      }, theme)
      await context.route('https://fonts.googleapis.com/**', (route) =>
        route.fulfill({ contentType: 'text/css', body: fonts }),
      )
      await context.route('https://fonts.gstatic.com/**', (route) =>
        route.abort(),
      )

      const pages = await Promise.all(
        Array.from({ length: RENDER_CONCURRENCY }, () => context.newPage()),
      )

      let nextBoard = 0
      await Promise.all(
        pages.map(async (page) => {
          const errors: string[] = []
          page.on('pageerror', (error) => errors.push(error.message))

          for (;;) {
            const index = nextBoard++
            const entry = boards.at(index)

            if (!entry) return
            const { name, board } = entry
            errors.length = 0
            await page.setViewportSize({ width: board.w, height: board.h })
            await page.goto(`${base}/${name}.dc.html`, {
              waitUntil: 'networkidle',
            })
            await page.evaluate(() => document.fonts.ready)

            const fontFaults = await page.evaluate(() => {
              const faults: string[] = []

              for (const face of document.fonts) {
                if (face.status === 'error') {
                  faults.push(`${face.family} ${face.weight} failed`)
                }
              }

              if (!document.fonts.check("16px 'Inter'")) {
                faults.push('Inter is not loaded')
              }

              return faults
            })

            errors.push(...fontFaults)
            await page.waitForTimeout(250)
            await page.screenshot({
              path: join(OUT, `${name}-${theme}.png`),
              clip: { x: 0, y: 0, width: board.w, height: board.h },
              animations: 'disabled',
            })

            if (name === 'States') {
              await page.screenshot({
                path: join(OUT, `States-filter-builder-${theme}.png`),
                clip: { x: 557, y: 1089, width: 360, height: 126 },
                animations: 'disabled',
              })
            }

            if (errors.length > 0) {
              failures += 1
              console.error(`${name} (${theme}): ${errors.join('; ')}`)
            }
          }
        }),
      )
      await context.close()
    }
  } finally {
    await browser.close()
    server.close()
  }

  if (failures === 0) await writeFile(marker, renderHash)
  console.log(
    `Rendered ${boards.length} screens × ${THEMES.length} themes to ${OUT}`,
  )

  if (failures > 0) process.exitCode = 1
}

await main()
