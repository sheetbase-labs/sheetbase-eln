import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'

const ROOT = process.cwd()
const ROOTS = ['src', 'scripts', 'tests', 'perf']
const EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.mjs'])

const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  '.output',
  'docs-site',
  'drizzle',
])

const BANNED =
  /(?:oxlint|eslint|react-doctor)-(?:disable|enable)|@ts-(?:expect-error|ignore|nocheck)|(?:table|date-format|copy)-ignore-next-line/

function filesIn(path) {
  const stat = statSync(path)

  if (!stat.isDirectory()) return EXTENSIONS.has(extname(path)) ? [path] : []

  return readdirSync(path).flatMap((name) =>
    SKIP.has(name) ? [] : filesIn(join(path, name)),
  )
}

const found = []

for (const root of ROOTS) {
  for (const file of filesIn(join(ROOT, root))) {
    if (relative(ROOT, file).startsWith('scripts/check-')) continue
    const name = relative(ROOT, file)

    if (name.includes('routeTree.gen') || name.includes('.gen.')) continue
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (BANNED.test(line))
          found.push(`${name}:${index + 1}: ${line.trim()}`)
      })
  }
}

if (found.length) {
  console.error(found.join('\n'))
  console.error(
    `\n${found.length} suppression(s). Fix the code or the rule; do not suppress.`,
  )
  process.exit(1)
}

console.log('✓ No lint or type suppressions.')
