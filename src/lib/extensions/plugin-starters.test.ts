// @vitest-environment node
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { buildPluginPackage } from './package'
import { buildPluginJsonSchema } from './plugin-schema'
import { EXTENSION_SWITCH_POINTS } from './points'

const helper = path.resolve(__dirname, '../../../sdks/plugin-python/src')
const work = mkdtempSync(path.join(tmpdir(), 'starters-'))
const schema = z.fromJSONSchema(buildPluginJsonSchema())

afterAll(() => rmSync(work, { recursive: true, force: true }))

function init(kind: string, folder: string) {
  execFileSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys; sys.path.insert(0, sys.argv[1]); from sheetbase_plugin.cli import main; sys.exit(main(sys.argv[2:]))',
      helper,
      'init',
      folder,
      '--kind',
      kind,
    ],
    { stdio: 'pipe' },
  )
}

function readFolder(root: string, dir = ''): Map<string, string> {
  const files = new Map<string, string>()

  for (const name of readdirSync(path.join(root, dir))) {
    const relative = dir ? `${dir}/${name}` : name

    if (statSync(path.join(root, relative)).isDirectory())
      for (const [name2, text] of readFolder(root, relative))
        files.set(name2, text)
    else if (
      /\.(json|py|html|js|md)$/.test(name) &&
      !name.startsWith('package')
    )
      files.set(relative, readFileSync(path.join(root, relative), 'utf8'))
  }

  return files
}

describe('the starter for every kind of plugin', () => {
  it.each([...EXTENSION_SWITCH_POINTS])(
    '%s makes a plugin the app and the schema both accept',
    (point) => {
      const folder = path.join(work, `my-${point}`)

      init(point, folder)

      // The package holds plugin.json, python/ and ui/; the sources and the
      // build files beside them stay on the author's machine.
      const files = Object.fromEntries(
        [...readFolder(folder)].filter(
          ([name]) =>
            name === 'plugin.json' ||
            name === 'README.md' ||
            name.startsWith('python/') ||
            name.startsWith('ui/'),
        ),
      )

      const built = buildPluginPackage(files)

      expect(Object.keys(built.manifest.contributions)).toEqual([point])

      const manifest = z.looseObject({}).parse(JSON.parse(files['plugin.json']))
      const checked = schema.safeParse(manifest)

      expect(checked.success ? [] : checked.error.issues.slice(0, 3)).toEqual(
        [],
      )
    },
    30_000,
  )

  it('names the plugin after its folder', () => {
    const folder = path.join(work, 'Retest Tracker')

    init('operation', folder)

    const manifest = z
      .looseObject({ id: z.string(), name: z.string() })
      .parse(JSON.parse(readFileSync(path.join(folder, 'plugin.json'), 'utf8')))

    expect(manifest.id).toBe('local.retest-tracker')
    expect(manifest.name).toBe('Retest Tracker')
  })
})
