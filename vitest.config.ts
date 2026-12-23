import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  // The @sheetbase-labs packages can be linked from a checkout with its own
  // node_modules, which loads a second copy of React ("Invalid hook call").
  resolve: { tsconfigPaths: true, dedupe: ['react', 'react-dom'] },
  test: {
    // Server code logs structured lines on expected error paths, which buried
    // the results. Keep console output only for tests that fail; pass
    // --silent=false to see everything.
    silent: 'passed-only',
    // Run linked component packages and their React-using dependencies through
    // Vite so the React dedupe above reaches them.
    server: {
      deps: {
        inline: [
          /sheetbase-components\//,
          /@tanstack\/react-virtual/,
          // A module-level singleton: inlined, vi.resetModules resets it
          // between files instead of leaving it unmounted for the next.
          /@tanstack\/(react-)?devtools/,
        ],
      },
    },
    environment: 'jsdom',
    // A component test pays for its lazy imports (chart library, pickers) on
    // first render, and CI runs four shards at once: that passed in 2.6s
    // locally and hit the 5s default twice on main.
    testTimeout: 20_000,
    // Files share one environment per worker instead of starting a fresh one
    // each: about three times faster. tests/unit/setup.ts resets shared state
    // after every file, and the random order flushes out any test that still
    // depends on another's leftovers. A failure prints its seed; rerun it with
    // --sequence.seed=<seed>.
    isolate: false,
    sequence: { shuffle: true },
    // Restores web storage (and matchMedia) that Node ≥ 26's experimental
    // globals shadow inside the jsdom environment; see tests/unit/setup.ts.
    setupFiles: ['tests/unit/setup.ts'],
    // Generates the uncommitted route tree and API contract when missing.
    globalSetup: ['tests/global-generate.ts'],
    exclude: [
      ...configDefaults.exclude,
      // Disposable comparison copies are evidence, not maintained test suites.
      '.amp/in/**',
      // Database, API and browser layers need the local service stack and
      // their own configs; see docs/development/testing.md.
      'tests/db/**',
      'tests/api/**',
      'tests/browser/**',
      'tests/sso/**',
      'tests/visual/**',
    ],
  },
})
