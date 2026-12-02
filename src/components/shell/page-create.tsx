import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'

import type { PrimaryKind } from './primary-create'

interface PageCreateRegistry {
  register: (kind: PrimaryKind, run: () => void) => () => void
  /** Run the open page's own create step; false when no page offers one. */
  run: (kind: PrimaryKind) => boolean
}

const PageCreateContext = createContext<PageCreateRegistry | null>(null)

/**
 * Where a page hands the shell the way it makes its own item (a dialog it
 * opens, a form it shows), so the top bar's New button does it in place
 * instead of the page carrying a second New button of its own.
 */
export function PageCreateProvider({ children }: { children: ReactNode }) {
  const handlers = useRef(new Map<PrimaryKind, (() => void)[]>())

  const registry = useMemo<PageCreateRegistry>(
    () => ({
      register(kind, run) {
        const list = handlers.current.get(kind) ?? []
        handlers.current.set(kind, [...list, run])

        return () => {
          handlers.current.set(
            kind,
            (handlers.current.get(kind) ?? []).filter((item) => item !== run),
          )
        }
      },
      run(kind) {
        // With two panes of one kind open, the one mounted last is the one
        // the person just opened.
        const run = handlers.current.get(kind)?.at(-1)

        if (!run) return false
        run()

        return true
      },
    }),
    [],
  )

  return <PageCreateContext value={registry}>{children}</PageCreateContext>
}

/** The shell's side: run the open page's create step, if it has one. */
export function useRunPageCreate() {
  return useContext(PageCreateContext)?.run
}

/**
 * A page offers its create step to the top bar's New button. Pass null when
 * the person may not create here; the button then opens its menu instead.
 */
export function usePageCreate(
  kind: PrimaryKind,
  onCreate: (() => void) | null,
) {
  const registry = useContext(PageCreateContext)
  const latest = useRef(onCreate)
  const offered = onCreate !== null

  useEffect(() => {
    latest.current = onCreate
  })

  useEffect(() => {
    if (!registry || !offered) return

    return registry.register(kind, () => latest.current?.())
  }, [registry, kind, offered])
}
