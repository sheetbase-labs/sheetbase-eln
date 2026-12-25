import { workspaceHref } from '#/lib/workspace-state'
import type { FrozenState } from '#/lib/workspace-state'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'

export interface WorkspaceOpenOptions {
  beside?: boolean
  below?: boolean
  title?: string
  identifier?: string

  duplicate?: boolean

  before?: boolean
}

export interface WorkspaceNavigation {
  open: (href: string, options?: WorkspaceOpenOptions) => void
}

export const WorkspaceNavigationContext =
  createContext<WorkspaceNavigation | null>(null)

export function useWorkspaceNavigation() {
  return useContext(WorkspaceNavigationContext)
}

type ClickLike = Pick<
  MouseEvent,
  'button' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
>

export function isBrowserClick(
  event: Omit<ClickLike, 'altKey'> & { altKey?: boolean },
) {
  return (
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    (event.shiftKey && !event.altKey)
  )
}

// A plain click on a link that moves a pane keeps the page; a modified one is
// left to the browser, which opens the href in a new tab or window.
export function followInPane(
  event: ClickLike & { defaultPrevented: boolean; preventDefault: () => void },
  go: () => void,
) {
  if (event.defaultPrevented || event.altKey || isBrowserClick(event)) return
  event.preventDefault()
  go()
}

export function openBesideOnAlt(
  workspace: WorkspaceNavigation | null,
  href: string,
  event: (ClickLike & { preventDefault: () => void }) | undefined,
  title?: string,
) {
  if (!workspace || !event?.altKey || isBrowserClick(event)) return false
  event.preventDefault()
  const options: WorkspaceOpenOptions = { beside: true, title }

  if (event.shiftKey) options.below = true

  workspace.open(href, options)

  return true
}

export function useOpenRow<T>(
  navigate: (options: { href: string }) => void,
  hrefFor: (row: T) => string | null,
  titleFor: (row: T) => string,
) {
  const workspace = useWorkspaceNavigation()

  const latest = useRef({ hrefFor, titleFor })

  useEffect(() => {
    latest.current = { hrefFor, titleFor }
  }, [hrefFor, titleFor])

  return useCallback(
    (row: T, event?: ReactMouseEvent) => {
      event?.stopPropagation()

      if (event && isBrowserClick(event)) return
      const href = latest.current.hrefFor(row)

      if (!href) return

      if (openBesideOnAlt(workspace, href, event, latest.current.titleFor(row)))
        return

      if (!event) navigate({ href })
    },
    [workspace, navigate],
  )
}

export interface PaneContextValue {
  paneId: string | null
  readOnly: boolean

  reportNewer: (revision: string | undefined) => void

  reportFrozen: (frozen: FrozenState) => void

  reportMissing?: (missing: boolean) => void

  reportSelection: (rowId: string | undefined) => void

  makePrimary?: () => void

  followedSelection?: string

  editingPane?: { identifier?: string; sameRecord: boolean }

  /** The page is shown inside another page, so it leaves the pane's bar alone. */
  embedded?: boolean
}

const standalone: PaneContextValue = {
  paneId: null,
  readOnly: false,
  reportNewer: () => {},
  reportFrozen: () => {},
  reportSelection: () => {},
}

export const PaneContext = createContext<PaneContextValue>(standalone)

export function usePaneContext() {
  return useContext(PaneContext)
}

export function useReportFrozen(frozen: FrozenState, skip = false) {
  const { reportFrozen } = useContext(PaneContext)
  useEffect(() => {
    if (skip) return
    reportFrozen(frozen)
  }, [reportFrozen, frozen, skip])
}

export function useReportMissing(missing: boolean) {
  const { reportMissing } = useContext(PaneContext)
  useEffect(() => {
    reportMissing?.(missing)

    return () => reportMissing?.(false)
  }, [reportMissing, missing])
}

export function usePaneReadOnly() {
  return useContext(PaneContext).readOnly
}

export function openAnchorBesideOnAlt(
  event: ClickLike & {
    currentTarget: Element
    preventDefault: () => void
  },
) {
  if (!event.altKey || isBrowserClick(event)) return
  const anchor = event.currentTarget.closest('a[href]')

  if (!(anchor instanceof HTMLAnchorElement)) return
  const href = workspaceHref(anchor.href, location.origin)

  if (!href) return
  event.preventDefault()
  requestOpenBeside(href, undefined, event.shiftKey)
}

const BESIDE_EVENT = 'sheetbase:workspace-open-beside'

export function requestOpenBeside(
  href: string,
  title?: string,
  below?: boolean,
) {
  window.dispatchEvent(
    new CustomEvent(BESIDE_EVENT, { detail: { href, title, below } }),
  )
}

export function registerOpenBeside(
  open: (href: string, title?: string, below?: boolean) => void,
) {
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return

    // SAFETY: `openBesideInPane` above is the only dispatcher of

    const { href, title, below } = event.detail as {
      href: string
      title?: string
      below?: boolean
    }

    open(href, title, below)
  }

  window.addEventListener(BESIDE_EVENT, listener)

  return () => window.removeEventListener(BESIDE_EVENT, listener)
}

const LEAVE_EVENT = 'sheetbase:workspace-leave'

export async function requestWorkspaceLeave(): Promise<boolean> {
  const approvals: Promise<boolean>[] = []
  window.dispatchEvent(
    new CustomEvent<(approval: Promise<boolean>) => void>(LEAVE_EVENT, {
      detail: (approval) => approvals.push(approval),
    }),
  )

  return (await Promise.all(approvals)).every(Boolean)
}

export function registerWorkspaceLeave(approve: () => Promise<boolean>) {
  const listener = (event: Event) => {
    if (event instanceof CustomEvent) event.detail(approve())
  }

  window.addEventListener(LEAVE_EVENT, listener)

  return () => window.removeEventListener(LEAVE_EVENT, listener)
}
