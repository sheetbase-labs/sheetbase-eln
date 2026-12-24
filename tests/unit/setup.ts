import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import type * as ChartRendererImplModule from '#/components/viz/chart-renderer-impl'
import type * as ChartSpecModule from '#/lib/chart-spec'

type ChartRendererImpl = typeof ChartRendererImplModule
type ChartSpec = typeof ChartSpecModule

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

if (typeof Range !== 'undefined') {
  const empty = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {},
  })

  Range.prototype.getClientRects ||= empty as never
  Range.prototype.getBoundingClientRect ||= (() => new DOMRect()) as never
}

// findBy*/waitFor give up after one second by default. A component test pays
// for its lazy imports on first render, and CI runs four shards at once, so
// the grid sometimes takes longer than that to appear. A test that finds what
// it waits for still returns at once; only a real failure waits the longer.
beforeAll(async () => {
  const { configure } = await import('@testing-library/react')

  configure({ asyncUtilTimeout: 10_000 })
})

afterEach(async () => {
  const { cleanup } = await import('@testing-library/react')

  cleanup()

  const dataClient: { dropSharedReads?: () => void } =
    await import('#/lib/data-client')

  if ('dropSharedReads' in dataClient) dataClient.dropSharedReads?.()
})

const ORIGINAL_FETCH = Symbol.for('sheetbase.test.originalFetch')
const globals = globalThis as typeof globalThis & {
  [ORIGINAL_FETCH]?: typeof fetch
}

globals[ORIGINAL_FETCH] ??= globalThis.fetch

afterAll(async () => {
  const original = globals[ORIGINAL_FETCH]

  if (original) globalThis.fetch = original

  const { focusManager, onlineManager } = await import('@tanstack/react-query')

  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  vi.resetModules()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  // TanStack Query hands its notifications to a zero-delay timer. One still
  // pending when the file ends would run after jsdom is gone and throw
  // "window is not defined", which fails the whole shard. Let it run first.
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  if (typeof localStorage !== 'undefined') localStorage.clear()
  if (typeof sessionStorage !== 'undefined') sessionStorage.clear()
  if (typeof document !== 'undefined') {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
  }
})
