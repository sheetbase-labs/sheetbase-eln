/**
 * Unit test environment setup (vitest.config.ts `setupFiles`).
 *
 * Node ≥ 26 ships an experimental global `localStorage` that is inert unless
 * Node runs with `--localstorage-file`. Its presence on the global object
 * makes vitest's jsdom environment skip installing jsdom's own storage
 * bindings, so every test sees a broken `localStorage`
 * (`Cannot read properties of undefined (reading 'getItem')`). This setup
 * restores a functional web-storage implementation on any Node so the suites
 * are runtime-independent.
 *
 * It also provides the polyfills jsdom lacks and every screen shares:
 * `ResizeObserver` (Base UI, cmdk and the chart renderer read it on mount) and
 * `matchMedia` (the theme provider resolves the system theme through it).
 *
 * `@tanstack/react-virtual` is replaced with a synchronous window that renders
 * every row. jsdom has no layout, so the real virtualizer measures a zero-height
 * scroll viewport and returns no items at all; without this stub every grid
 * screen (the shared registry grid on the registry and detail screens) renders
 * an empty body in unit tests, and assertions on row content cannot run. The
 * stub preserves the window contract the grid reads (`getVirtualItems`,
 * `getTotalSize`, `measureElement`, `scrollToIndex`, `measure`, `scrollToOffset`)
 * while deliberately ignoring layout. Browser specs still exercise the real
 * virtualizer.
 */
import { afterAll, afterEach, vi } from 'vitest'
import type * as ChartRendererImplModule from '#/components/viz/chart-renderer-impl'
import type * as ChartSpecModule from '#/lib/chart-spec'

type ChartRendererImpl = typeof ChartRendererImplModule
type ChartSpec = typeof ChartSpecModule

// The chart renderer is a lazy wrapper (src/components/viz/chart-renderer.tsx)
// that loads its implementation on first use. Tests render charts inside
// editors and documents and assert on what they draw; the lazy step would race
// those assertions on a cold run. Tests therefore get the implementation
// directly; chart-renderer-lazy.test.tsx covers the wrapper itself.
vi.mock('#/components/viz/chart-renderer', async () => {
  const impl = await vi.importActual<ChartRendererImpl>(
    '#/components/viz/chart-renderer-impl',
  )
  const spec = await vi.importActual<ChartSpec>('#/lib/chart-spec')
  return {
    ChartRenderer: impl.ChartRenderer,
    CHART_PALETTE: spec.CHART_PALETTE,
  }
})

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: {
    count: number
    estimateSize?: (index: number) => number
    getItemKey?: (index: number) => string | number
  }) => {
    const estimate = (index: number) => options.estimateSize?.(index) ?? 33
    let offset = 0
    const items = Array.from({ length: options.count }, (_, index) => {
      const size = estimate(index)
      const start = offset
      offset += size
      return {
        index,
        key: options.getItemKey?.(index) ?? index,
        start,
        end: offset,
        size,
        lane: 0,
      }
    })
    return {
      getVirtualItems: () => items,
      getTotalSize: () => offset,
      getOffsetForIndex: () => [0, 'start'] as const,
      measure: () => {},
      measureElement: () => {},
      scrollToIndex: () => {},
      scrollToOffset: () => {},
    }
  },
}))

function isFunctionalStorage(candidate: unknown): candidate is Storage {
  if (typeof candidate !== 'object' || candidate === null) return false
  // Method presence is verified dynamically below; the try/catch treats any
  // missing member as "not functional".
  const storage = candidate as Storage
  try {
    const probe = '__sheetbase_storage_probe__'
    storage.setItem(probe, '1')
    const ok = storage.getItem(probe) === '1'
    storage.removeItem(probe)
    return ok && typeof storage.clear === 'function'
  } catch {
    return false
  }
}

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, String(value)),
  }
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  if (!isFunctionalStorage(globalThis[name])) {
    Object.defineProperty(globalThis, name, {
      value: memoryStorage(),
      configurable: true,
      writable: true,
    })
  }
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

// jsdom has no ResizeObserver. Base UI, cmdk and the chart renderer read it on
// mount; tests used to install their own no-op copy file by file, which leaked
// one environment per worker. It belongs here, once.
if (typeof globalThis.ResizeObserver !== 'function') {
  class ResizeObserverPolyfill implements ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: ResizeObserverPolyfill,
  })
}

// jsdom has no Web Animations API. Base UI's ScrollArea asks a viewport for its
// running animations on a timer, which throws after a test has moved on.
if (
  typeof Element !== 'undefined' &&
  typeof Element.prototype.getAnimations !== 'function'
) {
  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    writable: true,
    value: (): Animation[] => [],
  })
}

// jsdom does not lay text out; CodeMirror asks for text rectangles when it measures.
if (typeof Range !== 'undefined') {
  const empty = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {},
  })

  Range.prototype.getClientRects ||= empty as never
  Range.prototype.getBoundingClientRect ||= (() => new DOMRect()) as never
}

// Test files share one environment per worker (`isolate: false` in
// vitest.config.ts), so each file must leave nothing behind for the next. These
// resets run after every file; a test that changes other shared state cleans
// up after itself (see "Unit test isolation" in AGENTS.md).
afterEach(async () => {
  const { cleanup } = await import('@testing-library/react')

  cleanup()
  // The data client shares identical reads for a second (SHARED_READ_MS), so a
  // test reading the same URL straight after another would get its rows.
  const dataClient: { dropSharedReads?: () => void } =
    await import('#/lib/data-client')

  // A file that replaces the module with vi.mock may not provide it, and a
  // mock throws on reading an export it lacks, so ask before reading.
  if ('dropSharedReads' in dataClient) dataClient.dropSharedReads?.()
})

// The runtime's own fetch, kept from the first file a worker runs. Some suites
// assign globalThis.fetch before their imports (vi.stubGlobal cannot run that
// early), which vi.unstubAllGlobals does not undo.
const ORIGINAL_FETCH = Symbol.for('sheetbase.test.originalFetch')
const globals = globalThis as typeof globalThis & {
  [ORIGINAL_FETCH]?: typeof fetch
}

globals[ORIGINAL_FETCH] ??= globalThis.fetch

afterAll(async () => {
  const original = globals[ORIGINAL_FETCH]

  if (original) globalThis.fetch = original
  // React Query's managers are module singletons in node_modules, which
  // vi.resetModules does not reach: a file that went offline would pause
  // every query in the files after it.
  const { focusManager, onlineManager } = await import('@tanstack/react-query')

  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  vi.resetModules()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  if (typeof localStorage !== 'undefined') localStorage.clear()
  if (typeof sessionStorage !== 'undefined') sessionStorage.clear()
  if (typeof document !== 'undefined') {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
  }
})
