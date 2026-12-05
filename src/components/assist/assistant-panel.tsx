import { t } from '#/copy'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { z } from 'zod'

import { useKeyboardInset } from '#/lib/use-keyboard-inset'
import { usePageAi } from '#/lib/use-page-ai'
import { Skeleton } from '#/components/ui/skeleton'
import { Sheet, SheetContent } from '#/components/ui/sheet'
import {
  OPEN_ASSISTANT_EVENT,
  contextFromPathname,
} from '#/lib/assistant-context'
import { pageFromPathname } from './assistant-page'

const AssistantChat = lazy(() => import('./assistant-chat'))

const openAssistantDetail = z.looseObject({ prompt: z.string().optional() })

export function AssistantPanel({
  workspaceId,
  role,
}: {
  workspaceId: string | null
  role: string | null
}) {
  const [open, setOpen] = useState(false)

  const { available } = usePageAi()
  const availableRef = useRef(available)

  useEffect(() => {
    availableRef.current = available
  }, [available])

  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null)

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  const searchStr = useRouterState({
    select: (state) => state.location.searchStr,
  })

  const context = useMemo(() => contextFromPathname(pathname), [pathname])

  const page = useMemo(
    () => pageFromPathname(pathname, searchStr),
    [pathname, searchStr],
  )

  useKeyboardInset(open)

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail =
        event instanceof CustomEvent
          ? openAssistantDetail.safeParse(event.detail)
          : null

      if (detail?.success && detail.data.prompt) {
        setPendingPrompt(detail.data.prompt)
      }

      setOpen(true)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'j' &&
        availableRef.current
      ) {
        event.preventDefault()
        setOpen((current) => !current)
      }
    }

    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen)
    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        {open ? (
          <SheetContent
            side="auto"
            title={t('notebook.assistantPanel.title')}
            className="h-[85dvh] max-lg:bottom-[var(--kb-inset,0px)] max-lg:h-[min(85dvh,var(--vv-height,85dvh))] lg:h-dvh lg:w-[440px]"
            data-testid="assistant-panel"
          >
            <Suspense
              fallback={
                <div className="flex flex-col gap-2 p-4">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-16 w-full" />
                </div>
              }
            >
              <AssistantChat
                workspaceId={workspaceId}
                role={role}
                context={context}
                page={page}
                initialPrompt={pendingPrompt}
                onInitialPromptSent={() => setPendingPrompt(null)}
              />
            </Suspense>
          </SheetContent>
        ) : null}
      </Sheet>
    </>
  )
}
