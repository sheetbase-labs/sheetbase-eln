import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { ReactNode } from 'react'

import { Button } from '#/components/ui/button'
import { DialogTrigger } from '#/components/ui/dialog'

import type { PrimaryKind } from './primary-create'

interface PageCreateRegistry {
  register: (kind: PrimaryKind, run: () => void) => () => void

  run: (kind: PrimaryKind) => boolean

  has: (kind: PrimaryKind) => boolean
  subscribe: (listener: () => void) => () => void
}

const PageCreateContext = createContext<PageCreateRegistry | null>(null)

export function PageCreateProvider({ children }: { children: ReactNode }) {
  const handlers = useRef(new Map<PrimaryKind, (() => void)[]>())
  const listeners = useRef(new Set<() => void>())

  const registry = useMemo<PageCreateRegistry>(
    () => ({
      register(kind, run) {
        const list = handlers.current.get(kind) ?? []
        handlers.current.set(kind, [...list, run])
        listeners.current.forEach((listener) => listener())

        return () => {
          handlers.current.set(
            kind,
            (handlers.current.get(kind) ?? []).filter((item) => item !== run),
          )
          listeners.current.forEach((listener) => listener())
        }
      },
      has: (kind) => (handlers.current.get(kind)?.length ?? 0) > 0,
      subscribe(listener) {
        listeners.current.add(listener)

        return () => listeners.current.delete(listener)
      },
      run(kind) {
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

export function useHasPageCreate(kind: PrimaryKind) {
  const registry = useContext(PageCreateContext)

  return useSyncExternalStore(
    (listener) => registry?.subscribe(listener) ?? (() => {}),
    () => registry?.has(kind) ?? false,
    () => false,
  )
}

export function useRunPageCreate() {
  return useContext(PageCreateContext)?.run
}

export function usePageCreate(
  kind: PrimaryKind,
  onCreate: (() => void) | null,
  allowed = true,
) {
  const registry = useContext(PageCreateContext)
  const latest = useRef(onCreate)
  const offered = onCreate !== null && allowed

  useEffect(() => {
    latest.current = onCreate
  })

  useEffect(() => {
    if (!registry || !offered) return

    return registry.register(kind, () => latest.current?.())
  }, [registry, kind, offered])
}

export function useAutoOpenDialog(
  kind: PrimaryKind,
  autoOpen: boolean,
  onAutoOpened?: () => void,
  allowed = true,
) {
  const [open, setOpen] = useState(autoOpen)
  const [prevAutoOpen, setPrevAutoOpen] = useState(autoOpen)

  if (autoOpen !== prevAutoOpen) {
    setPrevAutoOpen(autoOpen)

    if (autoOpen) setOpen(true)
  }

  usePageCreate(kind, () => setOpen(true), allowed)

  useEffect(() => {
    if (autoOpen) onAutoOpened?.()
  }, [autoOpen, onAutoOpened])

  return [open, setOpen] as const
}

export function CreateTrigger({
  show,
  children,
}: {
  show: boolean
  children: ReactNode
}) {
  if (!show) return null

  return (
    <DialogTrigger render={<Button variant="primary" icon="plus" />}>
      {children}
    </DialogTrigger>
  )
}
