import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()

const BUDGETS = {
  'AGENTS.md': 1_000,
  'CLAUDE.md': 300,
  'docs/knowledge/agent': 12_000,
  '.commandcode/taste/taste/taste.md': 3_000,
}

const SKILL_BUDGET = 4_000
const SKILL_DESCRIPTION_BUDGET = 320

const PROBLEMS = []

function bytes(path) {
  return statSync(join(ROOT, path)).size
}

function problem(message) {
  PROBLEMS.push(message)
}

function filesUnder(dir) {
  return readdirSync(join(ROOT, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(dir, entry.name)

      return entry.isDirectory() ? filesUnder(path) : [path]
    })
    .sort((a, b) => a.localeCompare(b))
}

for (const [path, budget] of Object.entries(BUDGETS)) {
  if (!existsSync(join(ROOT, path))) continue

  const size = statSync(join(ROOT, path)).isDirectory()
    ? filesUnder(path).reduce((total, file) => total + bytes(file), 0)
    : bytes(path)

  const measured = statSync(join(ROOT, path)).isDirectory()
    ? `${filesUnder(path).length} files`
    : path

  if (size > budget)
    problem(
      `${path} (${measured}) is ${size} bytes; budget is ${budget}. Delete a restatement or move the rule into a check.`,
    )
}

for (const file of filesUnder('.agents/skills')) {
  if (!file.endsWith('/SKILL.md')) continue

  const size = bytes(file)
  const folder = file.split('/').at(-2)
  const text = readFileSync(join(ROOT, file), 'utf8')
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? ''
  const name = /^name:\s*(.+)$/m.exec(front)?.[1]?.trim()

  const description = /^description:\s*([\s\S]+?)(?:\n[a-z]+:|\n?$)/m.exec(
    front,
  )?.[1]

  if (size > SKILL_BUDGET)
    problem(`${file} is ${size} bytes; skill budget is ${SKILL_BUDGET}.`)

  if (name !== folder)
    problem(
      `${file}: frontmatter name "${name}" does not match folder ${folder}.`,
    )

  if (
    !description ||
    description.replace(/\s+/g, ' ').length > SKILL_DESCRIPTION_BUDGET
  )
    problem(
      `${file}: description must be one short paragraph (<= ${SKILL_DESCRIPTION_BUDGET} characters).`,
    )
}

const LINK = /\[[^\]]*\]\(([^)]+)\)/g

for (const [, target] of readFileSync(join(ROOT, 'AGENTS.md'), 'utf8').matchAll(
  LINK,
)) {
  if (/^(https?:|mailto:|#)/.test(target)) continue

  if (target.startsWith('.agent/design/')) continue

  const path = target.split('#')[0]

  if (path && !existsSync(join(ROOT, path)))
    problem(`AGENTS.md links to ${target}, which does not exist.`)
}

for (const [link, target] of [
  ['PRODUCT.md', 'docs/knowledge/PRODUCT.md'],
  ['DESIGN.md', 'docs/knowledge/DESIGN.md'],
]) {
  const path = join(ROOT, link)

  if (!existsSync(path)) {
    problem(`${link} is missing.`)
    continue
  }

  if (!lstatSync(path).isSymbolicLink())
    problem(`${link} must be a symlink to ${target}, not an independent copy.`)
  else {
    try {
      statSync(path)
    } catch {
      problem(`${link} is a dangling symlink; it must resolve to ${target}.`)
    }
  }
}

for (const path of [
  'src/routeTree.gen.ts',
  'docs/api/openapi/external-api-v0.json',
  'sdks/python/src/sheetbase/_generated/rpc.py',
  'src/features/index.gen.ts',
]) {
  try {
    execFileSync('git', ['check-ignore', '-q', path], { cwd: ROOT })
  } catch {
    problem(`${path} must be git-ignored; it is generated.`)
  }
}

if (PROBLEMS.length) {
  console.error(PROBLEMS.map((entry) => `✗ ${entry}`).join('\n'))
  process.exit(1)
}

const total = Object.entries(BUDGETS)
  .filter(([path]) => existsSync(join(ROOT, path)))
  .map(([path]) => {
    const size = statSync(join(ROOT, path)).isDirectory()
      ? filesUnder(path).reduce((sum, file) => sum + bytes(file), 0)
      : bytes(path)

    return `${path} ${size}/${BUDGETS[path]}`
  })
  .join(', ')

console.log(`✓ Agent text within budget: ${total}.`)
