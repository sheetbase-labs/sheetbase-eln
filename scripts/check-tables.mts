/**
 * Fail on a hand-built table.
 *
 * Every table in the app is the shared one in `#/components/ui/table`
 * (`Table`, `TableBox`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`,
 * `TableCell`), so rows, headers, spacing, hover and selection look and
 * behave the same on every page. This check finds the ways round it:
 *
 * - a raw `<table>`, `<thead>`, `<tbody>`, `<tfoot>`, `<tr>`, `<th>` or `<td>`
 *   anywhere outside the modules that implement a table;
 * - a `role="table"` or `role="grid"` on another element.
 *
 * A picture of positions rather than a list of records (a plate map, a
 * freezer box, a timeline lane) may carry the grid role. It takes
 * `// table-ignore-next-line -- <why>` on the line above.
 *
 * Run with `pnpm check:tables` (part of `pnpm check`).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')

/** The modules that are tables: the shared primitives and the two grid engines. */
const ALLOWED = [
  'src/components/ui/table.tsx',
  'src/components/ui/sheet-grid.tsx',
  'src/components/reui/data-grid/',
  // Storybook fixtures put a component in the row context it is built for.
  'src/stories/',
]

const RAW = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'])
const ROLES = new Set(['table', 'grid', 'treegrid'])

function files(dir: string): Array<string> {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)

    if (statSync(path).isDirectory()) return files(path)

    return name.endsWith('.tsx') && !/\.(test|spec)\.tsx$/.test(name)
      ? [relative(ROOT, path)]
      : []
  })
}

function scan(file: string) {
  const text = readFileSync(join(ROOT, file), 'utf8')
  const lines = text.split('\n')

  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )

  const found: Array<{ line: number; what: string }> = []

  const report = (node: ts.Node, what: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line
    const above = lines.slice(Math.max(0, line - 3), line).join('\n')

    if (above.includes('table-ignore-next-line')) return

    found.push({ line: line + 1, what })
  }

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source)

      if (RAW.has(tag)) report(node, `<${tag}>`)

      for (const attr of node.attributes.properties) {
        if (
          ts.isJsxAttribute(attr) &&
          attr.name.getText(source) === 'role' &&
          attr.initializer &&
          ts.isStringLiteral(attr.initializer) &&
          ROLES.has(attr.initializer.text)
        )
          report(attr, `role="${attr.initializer.text}"`)
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(source)

  return found
}

const findings: Array<{ file: string; line: number; what: string }> = []

for (const file of files(SRC)) {
  if (
    ALLOWED.some((a) => file === a || (a.endsWith('/') && file.startsWith(a)))
  )
    continue

  for (const f of scan(file)) findings.push({ file, ...f })
}

if (findings.length > 0) {
  console.error(
    'Hand-built tables (use Table, TableBox, TableRow, TableHead and TableCell from #/components/ui/table):\n',
  )

  for (const f of findings) console.error(`  ${f.file}:${f.line}  ${f.what}`)
  console.error(`\n${findings.length} found.`)
  process.exit(1)
}

console.log('check:tables: every table is the shared Table.')
