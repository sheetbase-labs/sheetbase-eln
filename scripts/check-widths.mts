import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

// Page content fills its column. A max-width on a description, a linked list
// or a section leaves half the page empty; dialogs, menus, form inputs and
// the chat column keep sensible widths. Allowlist a file only with a reason.
const ROOT = process.cwd()
const SRC = join(ROOT, 'src')

const SKIP = [
  /\.(test|stories)\.tsx?$/,
  /^src\/components\/assist\//,
  /^src\/routes\/docs\//,
  /^src\/routes\/foundations\.tsx$/,
  /^src\/routes\/-sheetbase-components-page\.tsx$/,
  /^src\/components\/pipelines\/simple\/token\.tsx$/,
  /^src\/components\/ui\/empty-state\.tsx$/,
]

const CAP = /\bmax-w-\[\d+ch\]/ // line-length caps on prose
const EXEMPT_LINE = /Dialog|Popover|Menu|Tooltip|truncate|Toast/

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)

    if (statSync(path).isDirectory()) walk(path, out)
    else if (entry.endsWith('.tsx')) out.push(path)
  }

  return out
}

// A list's title row and tabs come from ListHeader (inventory/list.tsx), so
// every list gets the same padding and actions placement. A hand-rolled
// header is spotted by its desktop-hidden title.

const OWN_HEADER = /<h1[^>]*md:sr-only/

const HEADER_ALLOWED = new Set([
  'src/components/inventory/list.tsx',
  // A calendar toolbar with date steppers, not a list header.
  'src/routes/-schedule-page.tsx',
])

const findings: string[] = []

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file)

  if (SKIP.some((re) => re.test(rel))) continue

  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, index) => {
      if (OWN_HEADER.test(line) && !HEADER_ALLOWED.has(rel)) {
        findings.push(`${rel}:${index + 1} (use ListHeader)`)
      }

      if (CAP.test(line) && !EXEMPT_LINE.test(line)) {
        findings.push(`${rel}:${index + 1}`)
      }
    })
}

if (findings.length) {
  console.error('Width caps on page content (let it fill the column):')

  for (const f of findings) console.error(`  ${f}`)

  process.exit(1)
}
