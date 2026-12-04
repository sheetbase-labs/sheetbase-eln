/**
 * Write `docs/README.md` from the frontmatter of the feature and aspect pages.
 *
 * The pages are hand-written. Only the index is generated, from the `title`
 * and `description` each page already carries, so the index cannot drift from
 * the files it lists.
 *
 *   node scripts/generate-docs-index.mjs          write
 *   node scripts/generate-docs-index.mjs --check  fail if stale
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const FEATURES = join(ROOT, 'docs/features')
const ASPECTS = join(ROOT, 'docs/aspects')
const INDEX = join(ROOT, 'docs/README.md')
const CHECK = process.argv.includes('--check')

/** `title` and `description` from a page's frontmatter. */
function meta(path) {
  const text = readFileSync(path, 'utf8')
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''

  const field = (name) =>
    new RegExp(`^${name}:\\s*(.+)$`, 'm')
      .exec(front)?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, '') ?? ''

  return {
    title: field('title') || path,
    description: field('description'),
  }
}

const pages = (dir) =>
  readdirSync(dir)
    .filter((file) => file.endsWith('.md') && file !== 'README.md')
    .sort()
    .map((file) => ({ file, ...meta(join(dir, file)) }))

const features = pages(FEATURES)
const aspects = pages(ASPECTS)

const lines = [
  '# Sheetbase documentation',
  '',
  'Agent-facing documentation. Open the page for the area you are changing.',
  'Feature pages describe what an area owns, its non-obvious invariants, where',
  'the code is and which tests prove it. Aspect pages cover a concern that',
  'crosses features.',
  '',
  `## Features and domains (${features.length})`,
  '',
  ...features.map(
    (page) =>
      `- [${page.title}](features/${page.file})${page.description ? ` — ${page.description}` : ''}`,
  ),
  '',
  '## Aspects',
  '',
  ...aspects.map(
    (page) =>
      `- [${page.title}](aspects/${page.file})${page.description ? ` — ${page.description}` : ''}`,
  ),
  '',
  '## Reference',
  '',
  '- [Public API and MCP reference](api/external-api.md) — every allowlisted',
  '  table and action.',
  '- [Development](development/conventions.md) — setup, conventions, migrations,',
  '  testing and component guidance.',
  '- [Operations](operations/self-hosting.md) — run, configure, deploy, back up',
  '  and recover an installation.',
  '- [Trust](trust/README.md) — security, SSO and validation evidence.',
  '- [Decisions](knowledge/decisions/0001-record-architectural-decisions.md) —',
  '  accepted ADRs. Read the one that governs the contract you touch.',
  '- [Product](knowledge/PRODUCT.md) and [design](knowledge/DESIGN.md) — the',
  '  durable product boundary and visual language.',
  '',
  '## How this documentation is kept true',
  '',
  '- `scripts/check-docs.mjs` fails when a feature has no page, appears on two',
  '  pages, is missing from a page, or a local link is broken.',
  '- `node scripts/generate-docs-index.mjs --check` fails when this index is',
  '  stale. Regenerate it with `pnpm docs:generate`.',
  '- A page describes its area; it does not restate operation or event lists',
  '  that the declarations already carry.',
  '',
]

const contents = lines.join('\n')

if (CHECK) {
  const current = readFileSync(INDEX, 'utf8')

  if (current !== contents) {
    console.error('✗ docs/README.md is stale. Run `pnpm docs:generate`.')
    process.exit(1)
  }

  console.log('✓ The docs index is current.')
} else {
  writeFileSync(INDEX, contents)
  console.log(
    `✓ Wrote docs/README.md from ${features.length + aspects.length} pages.`,
  )
}
