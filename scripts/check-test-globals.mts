/**
 * Fail on a test that assigns a global directly instead of using
 * `vi.stubGlobal`.
 *
 * Unit test files share one environment per worker (`isolate: false`), so a
 * direct assignment to `globalThis` or `window` outlives the file that made it
 * unless the file restores it itself. `vi.stubGlobal` is undone by the shared
 * setup after every file, which is why AGENTS.md used to ask for it in prose.
 * This check replaces that paragraph.
 *
 * A rare test that must replace a global before its imports run may opt out:
 *
 *   // test-global-ignore-next-line -- installed before the module import
 *
 * Usage: tsx scripts/check-test-globals.mts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const SCANNED = ['src']
const IGNORE = 'test-global-ignore-next-line'

/** Every test file under the scanned directories. */
function testFiles(dir: string): Array<string> {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name)

    if (statSync(join(ROOT, path)).isDirectory()) return testFiles(path)

    return /\.test\.tsx?$/.test(name) ? [path] : []
  })
}

function isGlobal(node: ts.Expression): boolean {
  return (
    ts.isIdentifier(node) &&
    (node.text === 'globalThis' || node.text === 'window')
  )
}

const problems: Array<string> = []

for (const file of SCANNED.flatMap(testFiles).sort()) {
  const source = readFileSync(join(ROOT, file), 'utf8')

  const lines = source.split('\n')

  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )

  const visit = (node: ts.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const left = node.left

      const target =
        ts.isPropertyAccessExpression(left) && isGlobal(left.expression)
          ? left.name.text
          : ts.isElementAccessExpression(left) && isGlobal(left.expression)
            ? left.argumentExpression.getText(sf)
            : null

      // `window.window = window` is a fixture for code that reads `window`,
      // not shared global state.
      if (target !== null && target !== 'window') {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line

        if (!lines[line - 1]?.includes(IGNORE))
          problems.push(
            `${relative(ROOT, file)}:${line + 1}: assigns ${left.getText(sf)}; use vi.stubGlobal so the shared setup restores it.`,
          )
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sf)
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

console.log('✓ Tests stub globals with vi.stubGlobal.')
