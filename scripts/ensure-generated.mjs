import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { generateFeatures } from './generate-features.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const ROUTE_TREE = `${ROOT}src/routeTree.gen.ts`
const OPENAPI = `${ROOT}docs/api/openapi/external-api-v0.json`
const SDK = `${ROOT}sdks/python/src/sheetbase/_generated/rpc.py`

const API_SOURCES = readdirSync(`${ROOT}src/lib`)
  .filter(
    (name) =>
      /^public-api-.*\.ts$/.test(name) ||
      name === 'lab-api-surface.ts' ||
      name === 'event-catalogue.ts',
  )
  .map((name) => `src/lib/${name}`)
  .concat('scripts/generate-public-openapi.ts')

const EVENTS = [
  `${ROOT}docs/api/openapi/events.json`,
  `${ROOT}sdks/typescript/src/resources/event-names.gen.ts`,
  `${ROOT}sdks/python/src/sheetbase/_generated/events.py`,
]

const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' })

function newest(path) {
  if (!existsSync(path)) return 0

  const stat = statSync(path)

  if (!stat.isDirectory()) return stat.mtimeMs

  return Math.max(
    0,
    ...readdirSync(path).map((name) => newest(join(path, name))),
  )
}

function stale(target, sources) {
  if (!existsSync(target)) return true

  const built = statSync(target).mtimeMs

  return sources.some((source) => newest(join(ROOT, source)) > built)
}

export function ensureGenerated({ force = false } = {}) {
  generateFeatures()

  if (
    force ||
    stale(ROUTE_TREE, ['src/routes', 'scripts/generate-routes.mjs'])
  ) {
    run('node', ['scripts/generate-routes.mjs'])
  }

  if (
    force ||
    stale(OPENAPI, API_SOURCES) ||
    !existsSync(SDK) ||
    EVENTS.some((path) => !existsSync(path))
  ) {
    run('node_modules/.bin/tsx', ['scripts/generate-public-openapi.ts'])

    run('node_modules/.bin/prettier', [
      '--ignore-path',
      '.prettierignore',
      '--write',
      'docs/api/openapi/external-api-v0.json',
    ])
    run('python3', ['sdks/python/scripts/generate.py'])
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  ensureGenerated({ force: process.argv.includes('--force') })
}
