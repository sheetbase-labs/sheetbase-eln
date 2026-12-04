import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const SCANNED = ['src']
const IGNORE = 'test-global-ignore-next-line'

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
