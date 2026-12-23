// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { unzipSync } from 'fflate'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { buildKit, handlePluginKit, kitFiles } from './kit.server'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const work = mkdtempSync(path.join(tmpdir(), 'kit-'))

afterAll(() => rmSync(work, { recursive: true, force: true }))

describe('the developer kit', () => {
  it('holds the helper, the schema, the screen tool and the docs', async () => {
    const names = [...(await kitFiles()).keys()]

    for (const expected of [
      'README.md',
      'sheetbase-plugin',
      'sheetbase_plugin/cli.py',
      'sheetbase_plugin/starters.py',
      'sheetbase_plugin/plugin.schema.json',
      'plugin-ui/build.mjs',
      'plugin-ui/sheetbase-ui.d.ts',
      'plugin-ui/bin/sheetbase-plugin-ui.mjs',
      'docs/plugin-reference.md',
      'examples/lab-rules/plugin.json',
    ])
      expect(names, expected).toContain(expected)
  })

  it('makes a plugin from an unzipped kit with no install', async () => {
    const kit = path.join(work, 'kit')

    for (const [file, bytes] of Object.entries(unzipSync(await buildKit()))) {
      const target = path.join(kit, file)

      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, bytes)
    }

    const run = (...args: string[]) =>
      execFileSync('python3', ['-m', 'sheetbase_plugin', ...args], {
        cwd: kit,
        env: { ...process.env, PYTHONPATH: kit },
        encoding: 'utf8',
      })

    run('init', path.join(work, 'mine'), '--kind', 'page')
    expect(run('validate', path.join(work, 'mine'))).toContain('✓')

    // The screen starter points at the kit's own build tool, and the manifest
    // at the kit's own schema, so an editor and `npm install` both find them.
    const ui = z
      .object({ devDependencies: z.record(z.string(), z.string()) })
      .parse(
        JSON.parse(
          readFileSync(path.join(work, 'mine/ui-src/package.json'), 'utf8'),
        ),
      )

    const tool = ui.devDependencies['@sheetbase-labs/plugin-ui'].replace(
      /^file:/,
      '',
    )

    expect(existsSync(path.join(work, 'mine/ui-src', tool, 'build.mjs'))).toBe(
      true,
    )

    const manifest = z
      .object({ $schema: z.string() })
      .parse(
        JSON.parse(readFileSync(path.join(work, 'mine/plugin.json'), 'utf8')),
      )

    expect(existsSync(path.join(work, 'mine', manifest.$schema))).toBe(true)
  })

  it('is for signed-in people only', async () => {
    const refused = await handlePluginKit(
      new Request('http://app/api/plugins/kit'),
      {
        getSession: async () => null,
      },
    )

    expect(refused.status).toBe(401)

    const answer = await handlePluginKit(
      new Request('http://app/api/plugins/kit'),
      {
        getSession: async () => ({ user: { id: 'u' } }),
      },
    )

    expect(answer.status).toBe(200)
    expect(answer.headers.get('content-disposition')).toContain('.zip')
    expect(
      Object.keys(unzipSync(new Uint8Array(await answer.arrayBuffer()))),
    ).toContain('sheetbase_plugin/cli.py')
  })

  it('has no link or path that points outside the kit', async () => {
    const files = await kitFiles()

    for (const [file, text] of files) {
      if (!file.startsWith('docs/')) continue

      expect(text, file).not.toContain('sdks/')
      expect(text, file).not.toMatch(/\]\(screenshots\//)

      for (const [, target] of text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)) {
        if (/^[a-z]+:/i.test(target)) continue

        expect(files.has(`docs/${target}`), `${file} links to ${target}`).toBe(
          true,
        )
      }
    }
  })

  it('ships examples that pass their own tests', async () => {
    const kit = path.join(work, 'examples-kit')

    for (const [file, bytes] of Object.entries(unzipSync(await buildKit()))) {
      const target = path.join(kit, file)

      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, bytes)
    }

    const run = spawnSync(
      'python3',
      ['-m', 'sheetbase_plugin', 'test', path.join(kit, 'examples/cell-count')],
      { cwd: kit, env: { ...process.env, PYTHONPATH: kit }, encoding: 'utf8' },
    )

    const out = `${run.stdout}${run.stderr}`

    expect(out).toMatch(/\d+ passed, 0 failed/)
  })
})
