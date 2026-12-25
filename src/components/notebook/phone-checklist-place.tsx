import * as React from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { z } from 'zod'

import type { TabItem } from '#/components/ui/tabs'
import {
  fetchBlocksForRecord,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { NOTEBOOK_TEXT_SEARCH, notebookSections } from '#/lib/notebook-sections'
import { stepProgress } from '#/lib/step-status'
import { usePhone } from '#/lib/use-phone'
import { cn } from '#/lib/utils'

const notebookSearch = z.object({
  view: z.string().optional().catch(undefined),
  revision: z.string().optional().catch(undefined),
})

const NOTEBOOK_PATH = /^\/experiments\/([^/]+)\/notebook(?:\/\d+)?\/?$/

const BLOCK_HASH = /^(?:block|section)-/

type View = 'list' | 'text' | 'text-by-link' | 'elsewhere'

function useNotebookView(recordId: string): View {
  return useRouterState({
    select: ({ location }): View => {
      const on = NOTEBOOK_PATH.exec(location.pathname)?.[1]
      const search = notebookSearch.safeParse(location.search).data

      if (on !== recordId || search?.revision) return 'elsewhere'

      if (search?.view === NOTEBOOK_TEXT_SEARCH.view) return 'text'

      return BLOCK_HASH.test(location.hash) ? 'text-by-link' : 'list'
    },
  })
}

export interface PhoneChecklist {
  /** The steps and sections stand in for the notebook's text. */
  open: boolean

  /** The text is showing, with the steps a tap back. */
  behindText: boolean
  done: number
  total: number
}

/**
 * On a phone an experiment opens as a checklist of its steps with its sections
 * under them. A notebook with neither has nothing to list, so its text shows.
 */
export function usePhoneChecklistState(recordId: string): PhoneChecklist {
  const phone = usePhone()
  const view = useNotebookView(recordId)
  const navigate = useNavigate()
  const here = phone && view !== 'elsewhere'

  const blocks = useQuery({
    queryKey: notebookQueryKeys.blocks(recordId),
    queryFn: () => fetchBlocksForRecord(notebookDataClient, recordId),
    enabled: here,
  })

  const counts = React.useMemo(() => {
    const steps = stepProgress(blocks.data ?? [])

    return {
      total: steps.length,
      done: steps.filter((step) => step.status === 'done').length,
      listed:
        steps.length > 0 || notebookSections(blocks.data ?? []).length > 1,
    }
  }, [blocks.data])

  // A link to one block opens the text. It is kept in the address, so the text
  // stays when the block is no longer selected.
  React.useEffect(() => {
    if (!here || view !== 'text-by-link') return
    void navigate({
      to: '.',
      // SAFETY: the notebook route declares no search schema
      search: NOTEBOOK_TEXT_SEARCH as never,
      hash: true,
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false,
      ignoreBlocker: true,
    })
  }, [here, view, navigate])

  const listed = here && (blocks.data ? counts.listed : !blocks.isError)

  return {
    open: listed && view === 'list',
    behindText: listed && view !== 'list',
    done: counts.done,
    total: counts.total,
  }
}

interface ChecklistPlace extends PhoneChecklist {
  /** Start and Sign come before the steps, Submit and Finish after them. */
  actionsFirst: boolean

  /** The experiment's other pages, listed under its sections. */
  pages: readonly TabItem[]
  slot: HTMLElement | null
  setSlot: (slot: HTMLElement | null) => void
}

const ChecklistContext = React.createContext<ChecklistPlace | null>(null)

export function PhoneChecklistProvider({
  checklist,
  actionsFirst,
  pages,
  children,
}: {
  checklist: PhoneChecklist
  actionsFirst: boolean
  pages: readonly TabItem[]
  children: React.ReactNode
}) {
  const [slot, setSlot] = React.useState<HTMLElement | null>(null)

  const { open, behindText, done, total } = checklist

  const place = React.useMemo(
    () => ({
      open,
      behindText,
      done,
      total,
      actionsFirst,
      pages,
      slot,
      setSlot,
    }),
    [open, behindText, done, total, actionsFirst, pages, slot],
  )

  return <ChecklistContext value={place}>{children}</ChecklistContext>
}

export function usePhoneChecklist(): ChecklistPlace | null {
  return React.use(ChecklistContext)
}

/** Steps are left, so submitting is offered quietly, not as the next thing. */
export function useStepsLeft(): boolean {
  const checklist = usePhoneChecklist()

  return Boolean(checklist?.open && checklist.done < checklist.total)
}

/** The header's main buttons, which move under the steps while those show. */
export function MainActionsPlace({ children }: { children: React.ReactNode }) {
  const checklist = usePhoneChecklist()

  if (!checklist?.open) return <>{children}</>

  return checklist.slot ? createPortal(children, checklist.slot) : null
}

export function ChecklistActionsSlot({ first = false }: { first?: boolean }) {
  const checklist = usePhoneChecklist()

  if (!checklist || checklist.actionsFirst !== first) return null

  return (
    <div
      ref={checklist.setSlot}
      data-testid="checklist-actions"
      className={cn(
        'flex flex-wrap gap-2 px-4 [&:not(:has([data-slot=button]))]:hidden',
        '[&_[data-slot=button]]:h-11 [&_[data-slot=button]]:w-full [&_[data-slot=button]]:text-prose',
        '[&>*:not(.contents)]:flex-1 [&>.contents>*]:flex-1',
        first ? 'pb-4 pt-3' : 'pt-4',
      )}
    />
  )
}
