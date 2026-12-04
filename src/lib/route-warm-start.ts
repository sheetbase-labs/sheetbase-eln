import { z } from 'zod'

import { observeReads, primeRead } from './data-client'
import type { ReadSpec } from './data-client'

export const STORAGE_KEY = 'sheetbase.warm-start.v1'

const LEARN_WINDOW_MS = 6000

const MAX_READS_PER_PAGE = 120
const MAX_PAGES = 40

export const UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export const IDENTIFIER = /^[A-Z]{2,6}-\d{1,8}$/

const readSpec = z.object({
  method: z.enum(['GET', 'POST']),
  path: z.string(),
  headers: z.record(z.string(), z.string()),
  body: z.string().optional(),
})

const storedState = z.object({
  templates: z.record(z.string(), z.array(readSpec)),
  aliases: z.record(z.string(), z.string()),
})

type State = z.infer<typeof storedState>

export interface PagePattern {
  pattern: string
  subjects: string[]
}

export function pagePattern(pathname: string): PagePattern {
  const subjects: string[] = []

  const pattern = pathname
    .split('/')
    .map((segment) => {
      const whole = UUID.exec(segment)

      if (
        (whole && whole[0].length === segment.length) ||
        IDENTIFIER.test(segment)
      ) {
        subjects.push(segment)

        return ':id'
      }

      return segment
    })
    .join('/')

  return { pattern, subjects }
}

const mark = (index: number) => `\u0001${index}\u0001`

function templateOf(read: ReadSpec, subjects: string[]): ReadSpec | null {
  if (subjects.length === 0) return read

  const blank = (text: string) =>
    subjects.reduce(
      (out, subject, index) => out.split(subject).join(mark(index)),
      text,
    )

  const path = blank(read.path)
  const body = read.body === undefined ? undefined : blank(read.body)

  if (UUID.test(path) || (body !== undefined && UUID.test(body))) return null

  return { ...read, path, body }
}

function fill(template: ReadSpec, subjects: string[]): ReadSpec | null {
  const fillIn = (text: string) =>
    subjects.reduce(
      (out, subject, index) => out.split(mark(index)).join(subject),
      text,
    )

  const path = fillIn(template.path)
  const body = template.body === undefined ? undefined : fillIn(template.body)

  if (path.includes('\u0001') || body?.includes('\u0001') === true) return null

  return { ...template, path, body }
}

export interface WarmStartDeps {
  observe: (listener: (read: ReadSpec) => void) => void

  prime: (read: ReadSpec) => void
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
}

export interface WarmStartRouter {
  subscribe: (
    type: 'onBeforeNavigate' | 'onResolved',
    listener: (event: {
      toLocation: { pathname: string }
      pathChanged: boolean
    }) => void,
  ) => () => void
}

interface Learning extends PagePattern {
  reads: Map<string, ReadSpec>
  timer: ReturnType<typeof setTimeout>
}

export function createWarmStart(deps: WarmStartDeps) {
  let state: State | null = null
  let learning: Learning | null = null
  let requestedPattern: string | null = null

  function load(): State {
    if (state) return state

    try {
      const stored = deps.storage?.getItem(STORAGE_KEY)
      const parsed = storedState.safeParse(stored ? JSON.parse(stored) : null)

      state = parsed.success ? parsed.data : { templates: {}, aliases: {} }
    } catch {
      state = { templates: {}, aliases: {} }
    }

    return state
  }

  function save(): void {
    try {
      deps.storage?.setItem(STORAGE_KEY, JSON.stringify(load()))
    } catch {
      // Not saving only means the next visit starts from nothing.
    }
  }

  function finishLearning(): void {
    if (!learning) return
    clearTimeout(learning.timer)
    const { pattern, reads } = learning

    learning = null

    if (reads.size === 0) return
    const store = load()

    store.templates[pattern] = [...reads.values()].slice(0, MAX_READS_PER_PAGE)
    const known = Object.keys(store.templates)

    for (const old of known.slice(0, Math.max(0, known.length - MAX_PAGES)))
      delete store.templates[old]
    save()
  }

  function noteRead(read: ReadSpec): void {
    if (!learning || learning.reads.size >= MAX_READS_PER_PAGE) return
    const template = templateOf(read, learning.subjects)

    if (!template) return
    learning.reads.set(
      `${template.method} ${template.path}\n${template.body ?? ''}\n${template.headers.prefer}\n${template.headers.range}`,
      template,
    )
  }

  function warmPage(pathname: string): number {
    const { pattern, subjects } = pagePattern(pathname)
    const store = load()
    const templates = store.templates[store.aliases[pattern] ?? pattern] ?? []
    let started = 0

    for (const template of templates) {
      const read = fill(template, subjects)

      if (!read) continue
      deps.prime(read)
      started += 1
    }

    return started
  }

  function startLearning(pathname: string): void {
    finishLearning()
    const page = pagePattern(pathname)

    learning = {
      ...page,
      reads: new Map(),
      timer: setTimeout(finishLearning, LEARN_WINDOW_MS),
    }
  }

  function install(router: WarmStartRouter, firstPathname: string): void {
    deps.observe(noteRead)
    warmPage(firstPathname)

    startLearning(firstPathname)

    router.subscribe('onBeforeNavigate', (event) => {
      if (!event.pathChanged) return
      requestedPattern = pagePattern(event.toLocation.pathname).pattern
      warmPage(event.toLocation.pathname)
    })

    router.subscribe('onResolved', (event) => {
      const { pattern } = pagePattern(event.toLocation.pathname)

      if (requestedPattern && requestedPattern !== pattern) {
        load().aliases[requestedPattern] = pattern
        save()
      }

      requestedPattern = null
      startLearning(event.toLocation.pathname)
    })
  }

  return { warmStart: warmPage, install, finishLearning }
}

function browserStorage(): WarmStartDeps['storage'] {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

let app: ReturnType<typeof createWarmStart> | null = null

function appWarmStart() {
  app ??= createWarmStart({
    observe: (listener) => observeReads(listener),
    prime: primeRead,
    storage: browserStorage(),
  })

  return app
}

export function warmStart(pathname: string): number {
  return appWarmStart().warmStart(pathname)
}

export function installWarmStart(
  router: WarmStartRouter,
  firstPathname: string,
): void {
  const warm = appWarmStart()

  warm.install(router, firstPathname)
  window.addEventListener('pagehide', warm.finishLearning)
  warmOnRest(document, (pathname) => warm.warmStart(pathname))
}

export const REST_MS = 150

const REWARM_MS = 10_000

export function warmOnRest(
  root: Pick<EventTarget, 'addEventListener'>,
  warm: (pathname: string) => void,
  now: () => number = Date.now,
): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const warmed = new Map<string, number>()

  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }

  root.addEventListener(
    'pointerover',
    (event) => {
      cancel()

      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null

      if (!link || link.origin !== window.location.origin) return
      const { pathname } = link

      if (
        pathname === window.location.pathname ||
        pagePattern(pathname).subjects.length === 0
      )
        return

      timer = setTimeout(() => {
        timer = null
        const last = warmed.get(pathname)

        if (last !== undefined && now() - last < REWARM_MS) return
        warmed.set(pathname, now())
        warm(pathname)
      }, REST_MS)
    },
    { passive: true },
  )
  root.addEventListener('pointerout', cancel, { passive: true })
}
