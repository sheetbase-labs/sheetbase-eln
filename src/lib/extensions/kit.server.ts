import { strToU8, zipSync } from 'fflate'

import { getAppSession } from '#/lib/auth'
import { requestErrorResponse } from '../request-auth'
import { renderKitReference } from './plugin-reference-text'

// The developer kit: everything a person needs to write, check, build and pack
// a plugin on their own machine, taken from the app itself so it always matches
// the version they are running. Nothing here is published anywhere.

const helper = import.meta.glob<string>(
  '../../../sdks/plugin-python/src/sheetbase_plugin/*.{py,json}',
  { query: '?raw', import: 'default', eager: true },
)

const screenTool = import.meta.glob<string>(
  [
    '../../../sdks/plugin-ui/{build.mjs,package.json,README.md,sheetbase-ui.js,sheetbase-ui.d.ts}',
    '../../../sdks/plugin-ui/bin/*.mjs',
  ],
  { query: '?raw', import: 'default', eager: true },
)

const docs = import.meta.glob<string>(
  [
    '../../../docs/api/plugins-api.md',
    '../../../docs/development/build-a-plugin.md',
    '../../../docs/development/plugins-any-language.md',
  ],
  { query: '?raw', import: 'default', eager: true },
)

export const KIT_FILENAME = 'sheetbase-plugin-kit.zip'

const README = `# Sheetbase plugin kit

Everything to write, check and pack a plugin on your own machine. It needs
Python 3.10 or newer; screens written in TypeScript also need Node.

\`\`\`sh
./sheetbase-plugin init my-plugin --kind block   # a starter; see every kind with: ./sheetbase-plugin init --list
./sheetbase-plugin dev my-plugin                 # checks on every save
./sheetbase-plugin pack my-plugin                # makes the .sbplugin to upload
\`\`\`

On Windows, use \`py -m sheetbase_plugin\` from this folder in place of \`./sheetbase-plugin\`.
Upload the file under Settings > Workspace > Plugins.

- \`sheetbase_plugin/\`: the helper (\`PluginError\`, \`host_call\`, \`ui\`) and the command. No install needed.
- \`sheetbase_plugin/plugin.schema.json\`: a JSON Schema for plugin.json. Editors use it for completion and errors.
- \`plugin-ui/\`: the screen build tool and the TypeScript types for \`sheetbase\`. A screen starter's
  \`ui-src/\` points at it; run \`npm install && npm run build\` there.
- \`docs/\`: the reference (points, permissions, tools), how plugins work, and a walk-through.
`

const LAUNCHER = `#!/bin/sh
# Runs the helper that sits next to this file; no install needed.
here="$(cd "$(dirname "$0")" && pwd)"
PYTHONPATH="$here\${PYTHONPATH:+:$PYTHONPATH}" exec python3 -m sheetbase_plugin "$@"
`

const FIXED_TIME = new Date('2026-01-01T00:00:00Z').getTime()

function name(path: string): string {
  return path.split('/').slice(-1)[0]
}

/** The files of the kit, by path inside the zip. */
export async function kitFiles(): Promise<Map<string, string>> {
  const files = new Map([
    ['README.md', README],
    ['sheetbase-plugin', LAUNCHER],
  ])

  for (const [path, text] of Object.entries(helper))
    files.set(`sheetbase_plugin/${name(path)}`, text)

  for (const [path, text] of Object.entries(screenTool))
    files.set(
      path.includes('/bin/')
        ? `plugin-ui/bin/${name(path)}`
        : `plugin-ui/${name(path)}`,
      text,
    )

  for (const [path, text] of Object.entries(docs))
    files.set(`docs/${name(path)}`, text)

  // Written when the kit is downloaded, from this app's own tools, so the table
  // of which permission each tool needs is never older than the app (and is not
  // a committed file that every new tool would have to regenerate).
  files.set('docs/plugin-reference.md', await renderKitReference())

  return files
}

export async function buildKit(): Promise<Uint8Array> {
  return zipSync(
    Object.fromEntries(
      [...(await kitFiles())].map(([path, text]) => [
        path,
        [
          strToU8(text),
          {
            mtime: FIXED_TIME,
            os: 3,
            attrs: (path === 'sheetbase-plugin' ? 0o100755 : 0o100644) << 16,
          },
        ],
      ]),
    ),
  )
}

export interface PluginKitDeps {
  getSession: (headers: Headers) => Promise<{ user: { id: string } } | null>
}

export async function handlePluginKit(
  request: Request,
  deps: PluginKitDeps = { getSession: getAppSession },
): Promise<Response> {
  if (request.method !== 'GET')
    return requestErrorResponse(405, 'method_not_allowed', 'Use GET.')

  if (!(await deps.getSession(request.headers)))
    return requestErrorResponse(401, 'unauthenticated', 'Sign in first.')

  return new Response(Buffer.from(await buildKit()), {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${KIT_FILENAME}"`,
      'cache-control': 'no-store',
    },
  })
}
