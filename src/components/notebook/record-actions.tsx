import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { t } from '#/copy'

import type { IconName } from '#/components/icons'

export interface RecordAction {
  id: string
  label: string
  icon: IconName

  href?: string

  to?: string
  onSelect?: () => void

  /** Already a button in the header on a wide screen, so only a phone lists it. */
  phoneOnly?: boolean
}

interface RecordActionsValue {
  actions: readonly RecordAction[]
  setActions: (actions: readonly RecordAction[]) => void

  slot: HTMLElement | null
  setSlot: (slot: HTMLElement | null) => void

  hosted: boolean
  setHosted: (hosted: boolean) => void

  submitVariant: 'primary' | 'secondary'

  /** Another main button is in the header, so a phone has no room for Submit. */
  submitInPhoneMenu: boolean

  underReview: boolean
}

const RecordActionsContext = createContext<RecordActionsValue | null>(null)

export function RecordActionsProvider({
  children,
  submitVariant = 'primary',
  submitInPhoneMenu = false,
  underReview = false,
}: {
  children: ReactNode
  submitVariant?: 'primary' | 'secondary'
  submitInPhoneMenu?: boolean
  underReview?: boolean
}) {
  const [actions, setActions] = useState<readonly RecordAction[]>([])
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [hosted, setHosted] = useState(false)

  const value = useMemo(
    () => ({
      actions,
      setActions,
      slot,
      setSlot,
      hosted,
      setHosted,
      submitVariant,
      submitInPhoneMenu,
      underReview,
    }),
    [actions, slot, hosted, submitVariant, submitInPhoneMenu, underReview],
  )

  return (
    <RecordActionsContext.Provider value={value}>
      {children}
    </RecordActionsContext.Provider>
  )
}

export function useOfferedRecordActions(): readonly RecordAction[] {
  return useContext(RecordActionsContext)?.actions ?? []
}

export function useOfferRecordActions(
  actions: readonly RecordAction[],
  enabled: boolean,
): boolean {
  const context = useContext(RecordActionsContext)
  const setActions = context?.setActions
  const committedActions = useRef(actions)
  useLayoutEffect(() => {
    committedActions.current = actions
  }, [actions])

  const key = actions
    .map((a) => `${a.id}:${a.label}:${a.icon}:${a.href ?? ''}:${a.to ?? ''}`)
    .join('|')

  useEffect(() => {
    if (!setActions || !enabled) return
    setActions(
      committedActions.current.map((action) => ({
        ...action,
        onSelect: () =>
          committedActions.current
            .find((current) => current.id === action.id)
            ?.onSelect?.(),
      })),
    )

    return () => setActions([])
  }, [setActions, enabled, key])

  return Boolean(context) && enabled
}

export function RecordMainActionsSlot() {
  const setSlot = useContext(RecordActionsContext)?.setSlot

  return <span ref={setSlot} className="contents" data-record-main-actions />
}

/** The page's own line already says the notebook is read-only for a review. */
export function useRecordUnderReview(): boolean {
  return useContext(RecordActionsContext)?.underReview ?? false
}

export function useRecordSubmitVariant(): 'primary' | 'secondary' {
  return useContext(RecordActionsContext)?.submitVariant ?? 'primary'
}

export function useSubmitInPhoneMenu(): boolean {
  return useContext(RecordActionsContext)?.submitInPhoneMenu ?? false
}

export function useRecordMainActionsHosted(): boolean {
  return useContext(RecordActionsContext)?.hosted ?? false
}

export function RecordMainActions({
  children,
  enabled,
}: {
  children: ReactNode
  enabled: boolean
}) {
  const context = useContext(RecordActionsContext)
  const setHosted = context?.setHosted
  const hosting = Boolean(setHosted) && enabled
  useEffect(() => {
    if (!setHosted || !hosting) return
    setHosted(true)

    return () => setHosted(false)
  }, [setHosted, hosting])

  if (!context || !enabled) return <>{children}</>

  return context.slot ? createPortal(children, context.slot) : null
}

export function RecordActionItems({
  actions,
}: {
  actions: readonly RecordAction[]
}) {
  const navigate = useNavigate()

  return (
    <>
      {actions.map((action) =>
        action.href ? (
          <DropdownMenuLinkItem
            key={action.id}
            icon={action.icon}
            render={<a href={action.href} aria-label={action.label} />}
          >
            {action.label}
          </DropdownMenuLinkItem>
        ) : (
          <DropdownMenuItem
            key={action.id}
            icon={action.icon}
            className={action.phoneOnly ? 'md:hidden' : undefined}
            onClick={() =>
              action.to ? void navigate({ to: action.to }) : action.onSelect?.()
            }
          >
            {action.label}
          </DropdownMenuItem>
        ),
      )}
    </>
  )
}

export function RecordActionsMenu({
  actions,
}: {
  actions: readonly RecordAction[]
}) {
  if (actions.length === 0) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('notebook.notebookPage.moreRecordActionsAriaLabel')}
            data-print-hide
          >
            <Icon name="more" size={14} />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <RecordActionItems actions={actions} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
