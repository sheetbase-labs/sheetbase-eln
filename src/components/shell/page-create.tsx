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

interface Offer {
  run: () => void
  label?: string
}

interface PageCreateRegistry {
  register: (kind: PrimaryKind, run: () => void, label?: string) => () => void

  run: (kind: PrimaryKind) => boolean

  has: (kind: PrimaryKind) => boolean
  label: (kind: PrimaryKind) => string | undefined
  subscribe: (listener: () => void) => () => void
}

const PageCreateContext = createContext<PageCreateRegistry | null>(null)

const RepeatedActionsContext = createContext(false)

/**
 * Around actions that are already on the page and are repeated in a menu, so
 * only the first ones answer the top bar and open their form from a link.
 */
export function RepeatedActions({ children }: { children: ReactNode }) {
  return <RepeatedActionsContext value>{children}</RepeatedActionsContext>
}

export function PageCreateProvider({ children }: { children: ReactNode }) {
  const handlers = useRef(new Map<PrimaryKind, Offer[]>())
  const listeners = useRef(new Set<() => void>())

  const registry = useMemo<PageCreateRegistry>(
    () => ({
      register(kind, run, label) {
        const offer = { run, label }
        const list = handlers.current.get(kind) ?? []
        handlers.current.set(kind, [...list, offer])
        listeners.current.forEach((listener) => listener())

        return () => {
          handlers.current.set(
            kind,
            (handlers.current.get(kind) ?? []).filter((item) => item !== offer),
          )
          listeners.current.forEach((listener) => listener())
        }
      },
      has: (kind) => (handlers.current.get(kind)?.length ?? 0) > 0,
      label: (kind) => handlers.current.get(kind)?.at(-1)?.label,
      subscribe(listener) {
        listeners.current.add(listener)

        return () => listeners.current.delete(listener)
      },
      run(kind) {
        const offer = handlers.current.get(kind)?.at(-1)

        if (!offer) return false
        offer.run()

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

/** What the open settings page adds, in its own words, if it adds anything. */
export function useSettingsAddLabel() {
  const registry = useContext(PageCreateContext)

  return useSyncExternalStore(
    (listener) => registry?.subscribe(listener) ?? (() => {}),
    () => registry?.label('setting'),
    () => undefined,
  )
}

/**
 * The one way a settings page offers a new item: the top bar's button, in the
 * page's words, as on every list. Outside the shell it draws its own button.
 */
export function SettingsAdd({
  label,
  onAdd,
}: {
  label: string
  onAdd: () => void
}) {
  const registry = useContext(PageCreateContext)
  const latest = useRef(onAdd)

  useEffect(() => {
    latest.current = onAdd
  })

  useEffect(
    () => registry?.register('setting', () => latest.current(), label),
    [registry, label],
  )

  if (registry) return null

  return (
    <div>
      <Button variant="primary" icon="plus" onClick={onAdd}>
        {label}
      </Button>
    </div>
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
  const repeated = useContext(RepeatedActionsContext)
  const latest = useRef(onCreate)
  const offered = onCreate !== null && allowed && !repeated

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
  asked: boolean,
  onAutoOpened?: () => void,
  allowed = true,
) {
  const autoOpen = !useContext(RepeatedActionsContext) && asked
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
