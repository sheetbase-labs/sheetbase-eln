/**
 * Guard the agent documentation tree.
 *
 * The tree is deliberately small: hand-written feature/domain pages, one page
 * per cross-cutting aspect, and a generated index. A page may describe several
 * feature folders; `features:` in its frontmatter is the mechanical coverage
 * map. Every `src/features/<name>` must appear exactly once, so a new feature
 * cannot land without a home and a page cannot claim a feature that is gone.
 *
 *   pnpm check:docs
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = process.cwd()
const FEATURES = join(ROOT, 'docs/features')
const ASPECTS = join(ROOT, 'docs/aspects')
const INDEX = join(ROOT, 'docs/README.md')

const BUDGETS = { page: 6_000, aspect: 8_000, index: 20_000 }

const problems = []
const fail = (message) => problems.push(message)

function filesIn(dir) {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.md') && file !== 'README.md')
    .sort()
}

function frontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---/.exec(text)?.[1]

  if (!block) return null

  return Object.fromEntries(
    block
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        const index = line.indexOf(':')

        return [
          line.slice(0, index).trim(),
          line
            .slice(index + 1)
            .trim()
            .replace(/^["']|["']$/g, ''),
        ]
      }),
  )
}

/** The feature folders that declare themselves. */
const features = readdirSync(join(ROOT, 'src/features'), {
  withFileTypes: true,
})
  .filter(
    (entry) =>
      entry.isDirectory() &&
      existsSync(join(ROOT, 'src/features', entry.name, 'feature.ts')),
  )
  .map((entry) => entry.name)
  .sort()

const claimed = new Map()

for (const file of filesIn(FEATURES)) {
  const path = join(FEATURES, file)
  const text = readFileSync(path, 'utf8')
  const meta = frontmatter(text)

  if (!meta) {
    fail(`docs/features/${file} has no frontmatter.`)
    continue
  }

  if (!meta.title) fail(`docs/features/${file} has no title.`)

  if (!meta.description) fail(`docs/features/${file} has no description.`)

  const block = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  const list = /^features:\s*\n((?:\s+-\s+.+\n?)+)/m.exec(block)?.[1] ?? ''

  const names = [...list.matchAll(/^\s+-\s+(.+)$/gm)].map((match) =>
    match[1].trim(),
  )

  if (names.length === 0) fail(`docs/features/${file} lists no features.`)

  for (const name of names) {
    if (!features.includes(name))
      fail(`docs/features/${file} names ${name}, which has no feature.ts.`)

    if (claimed.has(name))
      fail(
        `${name} is claimed by both ${claimed.get(name)} and docs/features/${file}.`,
      )

    claimed.set(name, `docs/features/${file}`)
  }

  if (statSync(path).size > BUDGETS.page)
    fail(
      `docs/features/${file} is ${statSync(path).size} bytes; budget is ${BUDGETS.page}.`,
    )
}

for (const name of features)
  if (!claimed.has(name))
    fail(`src/features/${name} has no docs/features page claiming it.`)

for (const file of filesIn(ASPECTS)) {
  const path = join(ASPECTS, file)
  const text = readFileSync(path, 'utf8')
  const meta = frontmatter(text)

  if (!meta) fail(`docs/aspects/${file} has no frontmatter.`)
  else {
    if (!meta.title) fail(`docs/aspects/${file} has no title.`)

    if (!meta.description) fail(`docs/aspects/${file} has no description.`)
  }

  if (statSync(path).size > BUDGETS.aspect)
    fail(
      `docs/aspects/${file} is ${statSync(path).size} bytes; budget is ${BUDGETS.aspect}.`,
    )
}

/** Local links in a Markdown file, excluding URLs, anchors and the submodule. */
function linksIn(text) {
  return [...text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].flatMap((match) => {
    const target = match[1].split('#')[0]

    return target &&
      !/^(https?:|mailto:|#)/.test(target) &&
      !target.includes('.agent/design/')
      ? [target]
      : []
  })
}

if (!existsSync(INDEX)) fail('docs/README.md is missing.')
else {
  const text = readFileSync(INDEX, 'utf8')

  if (statSync(INDEX).size > BUDGETS.index)
    fail(
      `docs/README.md is ${statSync(INDEX).size} bytes; budget is ${BUDGETS.index}.`,
    )

  for (const target of linksIn(text)) {
    const resolved = resolve(dirname(INDEX), target)

    if (!existsSync(resolved))
      fail(`docs/README.md links to ${target}, which does not exist.`)
  }
}

// No roadmap, hand-off queue or ADR corpus is part of the documentation.
for (const path of [
  'docs/knowledge/NEXT.md',
  'docs/knowledge/ROADMAP.md',
  'docs/knowledge/decisions',
]) {
  if (existsSync(join(ROOT, path)))
    fail(
      `${path} exists. Feature and aspect pages replace it; git history keeps it.`,
    )
}

for (const entry of readdirSync(join(ROOT, 'docs/knowledge')))
  if (entry.startsWith('roadmap-') || entry === 'decisions')
    fail(`docs/knowledge/${entry} exists. Delete it.`)

/** Every Markdown file under docs/. */
function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return markdownFiles(path)

    return entry.name.endsWith('.md') ? [path] : []
  })
}

for (const path of markdownFiles(join(ROOT, 'docs'))) {
  const text = readFileSync(path, 'utf8')
  const relativePath = relative(ROOT, path)

  if (/\broadmap/i.test(text))
    fail(`${relativePath} refers to a roadmap. Describe the feature or aspect.`)

  if (/\bADR-\d|\bdecision record\b/i.test(text))
    fail(
      `${relativePath} refers to an ADR. Describe the rule and where it is enforced.`,
    )

  for (const target of linksIn(text)) {
    const resolved = resolve(dirname(path), target)

    if (!existsSync(resolved))
      fail(`${relativePath} links to ${target}, which does not exist.`)
  }
}

if (problems.length) {
  console.error(problems.map((problem) => `✗ ${problem}`).join('\n'))
  process.exit(1)
}

console.log(
  `✓ Docs: ${features.length} features across ${filesIn(FEATURES).length} pages, ${filesIn(ASPECTS).length} aspects, links resolve.`,
)
