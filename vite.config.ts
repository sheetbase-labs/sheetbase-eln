import type { Server } from 'node:http'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

import { createCollabHost } from './scripts/lib/collab-host.mjs'
import { copySplit } from './scripts/lib/copy-split.mjs'
import { generateFeatures } from './scripts/generate-features.mjs'

// The feature indexes are not committed (src/features/*.gen.ts): write them
// before anything imports them, for the dev server and the build alike.
generateFeatures()

/**
 * The pinned clock, exposed to the browser bundle so client-rendered,
 * time-dependent surfaces (hold banners, relative dates) agree with the server.
 * Only development and test pin it; deployed builds get an empty string and the
 * client falls back to real time. See src/lib/clock.ts.
 */
const pinnedNow =
  process.env.SHEETBASE_ENV === 'development' ||
  process.env.SHEETBASE_ENV === 'test'
    ? (process.env.SHEETBASE_NOW ?? '')
    : ''

/** The dev server's collaboration host, kept on `globalThis` for a person to reach while running it. */
type CollabDevGlobal = typeof globalThis & {
  __sheetbaseCollab?: ReturnType<typeof createCollabHost>
}

/**
 * src/lib/request-log.ts reads the current request through nitro/context, which
 * only exists on the server. The browser bundle still reaches it through shared
 * modules, so give the client an inert stand-in instead of Nitro's runtime.
 */
const clientRequestStub = {
  name: 'sheetbase:client-request-context-stub',
  enforce: 'pre' as const,
  resolveId(this: { environment?: { name: string } }, id: string) {
    if (id === 'nitro/context' && this.environment?.name === 'client') {
      return '\0nitro-context-client-stub'
    }

    return null
  },
  load(id: string) {
    return id === '\0nitro-context-client-stub'
      ? 'export const useRequest = () => { throw new Error("No request on the client") }'
      : null
  },
}

/**
 * Live co-editing in development: the same bundled WebSocket server production
 * runs, attached to Vite's HTTP server. Vite's own HMR socket keeps its
 * upgrades; only the collaboration path is handled here.
 */
const collabDevServer = {
  name: 'sheetbase:collab-dev-server',
  apply: 'serve' as const,
  configureServer(server: { httpServer: Server | null }) {
    if (!server.httpServer) return

    const collab = createCollabHost({
      fetchApp: (request) => fetch(request),
      log: (level, message, fields) => {
        if (level !== 'info') console.warn(`[collab] ${message}`, fields ?? '')
      },
    })

    // SAFETY: `globalThis` is the one process object Node runs; the key is this dev-server module's own, so the host stored under it is the one just created.
    const devServer = globalThis as CollabDevGlobal

    devServer.__sheetbaseCollab = collab
    server.httpServer.on('upgrade', (request, socket, head) => {
      collab.handleUpgrade(request, socket, head)
    })
    server.httpServer.on('close', () => collab.close())
  },
}

const DECLARATIONS_GROUP = {
  // What the API, MCP, webhooks, pipelines and the assistant are
  // generated from: every feature's operations, tables and events,
  // the event catalogue and the operation registry. Only the
  // screens that edit those need them; the pages everyone opens
  // read the short lists written from them (event-names.gen.ts,
  // pipelines/actions-core.gen.ts). Left to the shared chunk they
  // were a few hundred KB every page downloaded. Only the
  // declarations go in: what they import stays where it is, so no
  // shared chunk has to import this one back.
  name: 'declarations',
  test: /\/src\/(features\/([^/]+\/(feature|operations|api-tables|events|exemptions|not-exposed)|(pipeline-connections|pipeline-remote|projects|workspace)\/cards|collect|index\.gen)|lib\/(operations\/(declarations|registry)|event-catalogue|lab-api-(surface|samples|instruments)|agent-tool-catalogue))/,
  priority: 28,
  includeDependenciesRecursively: false,
}

/**
 * Code only some screens use, kept out of the shared `common` chunk so a first
 * visit to Home does not download it: the import flow, plate runs and charts. Only the screens' own files go in (never a helper
 * that shared code imports, or the shared chunk would import the group back
 * and every page would load it again); check Home's preloads after adding one.
 * Browser build only, like the declarations chunk.
 */
const LAZY_GROUPS = [
  {
    // Route definitions (not the `-` pages they load lazily): about 180 tiny
    // files that every first visit downloaded one by one, because the route
    // tree imports them all. One file instead.
    name: 'routes',
    test: /\/src\/routes\/(?!foundations|analysis)(?:[^/]+\/)*(?!-)[^/]+\.tsx?$/,
    priority: 26,
  },
  {
    name: 'area-import',
    test: /\/src\/components\/import\/(?!import-search)|virtual:sheetbase-copy\/data\.importFlow/,
    priority: 27,
  },
  {
    name: 'area-plates',
    test: /\/src\/(components\/plates|lib\/plate-(designer|assay-setup))/,
    priority: 27,
  },
  {
    // The notebook calculation engine. Left alone, the bundler puts it in the
    // shared chunk every first visit loads, and the spreadsheet library with it.
    name: 'area-workbook',
    test: /\/src\/lib\/scientific-workbook\.ts$/,
    priority: 27,
  },
  {
    // TanStack DB and the shared save path (src/lib/instant). Once a dozen
    // screens saved through it, the bundler moved it into the shared chunk
    // every first visit loads (about 55 KB). Only screens that save load it.
    name: 'area-instant',
    test: /\/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?@tanstack\/(db|react-db|db-ivm|pacer-lite)\/|\/src\/lib\/instant\//,
    priority: 27,
  },
  {
    name: 'area-viz',
    test: /\/src\/(components\/viz)|virtual:sheetbase-copy\/data\.analysisPanel/,
    priority: 27,
  },
  {
    // What writing on a page needs besides the editor itself. Once reports
    // wrote on the page too, the bundler moved it into the shared chunk every
    // first visit loads, and the whole editor with it (about 135 KB).
    name: 'area-writing',
    test: /\/src\/lib\/(collaboration\/(provider|room-hooks)|blocks\/rich-text-markdown|use-anchored-placement)\.ts$|\/node_modules\/.*y-protocols\//,
    priority: 27,
  },
  {
    // The catalogue of everything a pipeline step can do (250 KB of source)
    // and the check of a pipeline against it. Only pipeline screens read it.
    name: 'area-pipeline-config',
    test: /\/src\/lib\/pipelines\/(config|actions|actions-core\.gen)\.ts$/,
    priority: 27,
  },
].map((g) => ({ ...g, includeDependenciesRecursively: false }))

/**
 * The browser build's `declarations` chunk (see its comment). Only the browser
 * build gets it: in the server build the declarations and what imports them
 * evaluate in a different order, and a feature list was read before it was
 * built.
 */
const declarationsChunk = {
  name: 'declarations-chunk',
  configEnvironment(name: string) {
    if (name !== 'client') return undefined

    return {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: { groups: [DECLARATIONS_GROUP, ...LAZY_GROUPS] },
          },
        },
      },
    }
  },
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  define: {
    __SHEETBASE_NOW__: JSON.stringify(pinnedNow),
  },
  plugins: [
    // Vite already forwards browser logs. Replaying them through TanStack's
    // server-to-browser pipe creates a feedback loop and exhausts Node's heap.
    devtools({ consolePiping: { enabled: false } }),
    tailwindcss(),
    clientRequestStub,
    copySplit(),
    declarationsChunk,
    collabDevServer,
    tanstackStart(),
    nitro(),
    viteReact(),
  ],
  // A native module that only the server loads; the dev scan can't read it.
  optimizeDeps: { exclude: ['@napi-rs/canvas'] },
  server: {
    // Browser journeys set this: a transient server error (a request aborted
    // while the cold dev server compiles) otherwise draws a full-page overlay
    // that intercepts every click for the rest of the test.
    hmr: process.env.SHEETBASE_NO_ERROR_OVERLAY
      ? { overlay: false }
      : undefined,
    // The Amp orb exposes the dev server through portal hostnames
    // (*.onamp.dev and the e2b.app sandbox host). Allow them so the
    // portal URL can reach Vite without a "Blocked request" error.
    // *.trycloudflare.com is used for throwaway Cloud Agent quick tunnels.
    allowedHosts: [
      '.onamp.dev',
      '.e2b.app',
      '.sheetbase.co.uk',
      '.trycloudflare.com',
      // The optional Collabora container calls the app's WOPI endpoints by
      // this name when the dev server runs on the host (compose.yaml).
      'host.docker.internal',
    ],
  },
  build: {
    rolldownOptions: {
      output: {
        // Split heavy vendor libraries into separate cacheable chunks.
        // These are loaded lazily by the routes that need them, but
        // without explicit chunks the bundler may merge them into the
        // main entry when a non-code-split route transitively imports
        // them. Explicit chunks keep each vendor lib in its own file
        // so it can be cached independently and loaded on demand.
        codeSplitting: {
          groups: [
            {
              // React is shared by every chunk. Without its own chunk the
              // bundler parks it inside whichever chunk loads first
              // (it was `tiptap`), which drags the editor into the first load.
              name: 'react',
              test: /\/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?(react|react-dom|scheduler|use-sync-external-store)\//,
              priority: 40,
            },
            {
              name: 'tiptap',
              test: /\/node_modules\/.*(@tiptap\/|prosemirror)/,
              priority: 30,
            },
            {
              // The component packages (installed from the registry, or linked
              // from a sheetbase-components checkout). Shared by many screens,
              // they fell into `common` and loaded on every page. A group takes
              // the dependencies of what it matches, so the packages the charts
              // depend on are claimed first, at a higher priority: otherwise the
              // small shared helpers that search uses on every page would sit in
              // the charts chunk and pull it in everywhere.
              name: 'sheetbase-shared',
              test: /(@sheetbase-labs\/sheetbase-shared|sheetbase-components\/packages\/shared)\//,
              priority: 32,
            },
            {
              name: 'sheet-grid',
              test: /(@sheetbase-labs\/sheetbase-table|sheetbase-components\/packages\/table)\//,
              priority: 31,
            },
            {
              name: 'explorer',
              test: /(@sheetbase-labs\/sheetbase-explorer|sheetbase-components\/packages\/explorer)\//,
              priority: 30,
            },
            {
              // Left alone, every distinct set of screens that shares a
              // module gets its own file, and a cold notebook open fetched
              // more than 200 of them. Modules used by twelve or more
              // chunks are what nearly every screen needs, so they travel
              // together. Lower numbers fold in code that fewer screens
              // use and make the first load of Home heavier; higher
              // numbers bring the file count back up.
              name: 'common',
              minShareCount: 12,
              priority: 10,
            },
          ],
        },
      },
    },
  },
})

export default config
