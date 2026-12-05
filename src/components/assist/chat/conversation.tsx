import { Icon } from '#/components/icons'
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ComponentProps } from 'react'

import { t } from '#/copy'
import { cn } from '#/lib/utils'

const AT_BOTTOM_PX = 24

const DOWN_INTENT_MS = 1500

interface ConversationContextValue {
  away: boolean
  scrollToBottom: () => void
  bindScroller: (element: HTMLDivElement | null) => void
  bindContent: (element: HTMLDivElement | null) => void
}

const ConversationContext = createContext<ConversationContextValue | null>(null)

function useConversationContext() {
  const value = use(ConversationContext)

  if (!value)
    throw new Error('Conversation parts must sit inside <Conversation>')

  return value
}

function distanceFromBottom(el: HTMLElement) {
  return el.scrollHeight - el.scrollTop - el.clientHeight
}

function jump(el: HTMLElement) {
  const before = el.scrollTop
  el.scrollTo({ top: el.scrollHeight, behavior: 'instant' })

  return el.scrollTop !== before
}

export function Conversation({
  className,
  children,
  pinKey,
  ...props
}: ComponentProps<'div'> & { pinKey?: unknown }) {
  const scrollerRef = useRef<HTMLDivElement | null>(null)

  const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null)
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const intent = useRef(false)

  const echo = useRef(false)

  const lastTop = useRef(0)

  const downAt = useRef(Number.NEGATIVE_INFINITY)
  const [away, setAway] = useState(false)

  const [following, setFollowing] = useState(true)

  const follow = useCallback(() => {
    const scroller = scrollerRef.current

    if (scroller && pinned.current && jump(scroller)) echo.current = true
  }, [])

  const scrollToBottom = useCallback(() => {
    const scroller = scrollerRef.current
    pinned.current = true
    setAway(false)
    setFollowing(true)

    if (scroller && jump(scroller)) echo.current = true
  }, [])

  const bindScroller = useCallback((element: HTMLDivElement | null) => {
    scrollerRef.current = element
    setScrollerEl(element)
  }, [])

  useEffect(() => {
    if (!scrollerEl || !contentEl) return

    const observer = new ResizeObserver(follow)
    observer.observe(contentEl)
    observer.observe(scrollerEl)

    const mutations = new MutationObserver(follow)
    mutations.observe(contentEl, {
      childList: true,
      subtree: true,
      characterData: true,
    })

    follow()

    return () => {
      observer.disconnect()
      mutations.disconnect()
    }
  }, [follow, scrollerEl, contentEl])

  useEffect(() => {
    const scroller = scrollerEl

    if (!scroller) return

    const release = () => {
      pinned.current = false
      setFollowing(false)
    }

    const wentDown = () => {
      downAt.current = performance.now()
    }

    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) release()
      else wentDown()
    }

    const onKey = (event: KeyboardEvent) => {
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) release()
      else if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key))
        wentDown()
    }

    const hold = () => {
      intent.current = true
      wentDown()
    }

    const letGo = () => {
      intent.current = false
    }

    const onScroll = () => {
      const distance = distanceFromBottom(scroller)
      const ownJump = echo.current
      const before = lastTop.current
      const movedUp = scroller.scrollTop < before
      echo.current = false
      lastTop.current = scroller.scrollTop

      if (ownJump && !pinned.current && distance <= AT_BOTTOM_PX) return

      if (movedUp && !pinned.current && distance <= AT_BOTTOM_PX) return

      if (
        !pinned.current &&
        !intent.current &&
        distance <= AT_BOTTOM_PX &&
        scroller.scrollTop > before &&
        performance.now() - downAt.current > DOWN_INTENT_MS
      ) {
        scroller.scrollTop = before
        lastTop.current = before
        setAway(true)

        return
      }

      if (distance <= AT_BOTTOM_PX) {
        pinned.current = true
        setAway(false)
        setFollowing(true)

        return
      }

      if (pinned.current && !intent.current) {
        if (jump(scroller)) echo.current = true

        return
      }

      if (intent.current) release()
      setAway(!pinned.current)
    }

    scroller.addEventListener('wheel', onWheel, { passive: true })
    scroller.addEventListener('keydown', onKey)
    scroller.addEventListener('touchstart', hold, { passive: true })
    scroller.addEventListener('pointerdown', hold, { passive: true })
    window.addEventListener('touchend', letGo)
    window.addEventListener('touchcancel', letGo)
    window.addEventListener('pointerup', letGo)
    scroller.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      scroller.removeEventListener('wheel', onWheel)
      scroller.removeEventListener('keydown', onKey)
      scroller.removeEventListener('touchstart', hold)
      scroller.removeEventListener('pointerdown', hold)
      window.removeEventListener('touchend', letGo)
      window.removeEventListener('touchcancel', letGo)
      window.removeEventListener('pointerup', letGo)
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [scrollerEl])

  const lastPinKey = useRef(pinKey)
  useLayoutEffect(() => {
    if (lastPinKey.current === pinKey) return
    lastPinKey.current = pinKey

    pinned.current = true
    follow()
  }, [pinKey, follow])

  const value = useMemo(
    () => ({ away, scrollToBottom, bindScroller, bindContent: setContentEl }),
    [away, scrollToBottom, bindScroller],
  )

  return (
    <ConversationContext value={value}>
      <div
        className={cn('relative min-h-0 flex-1 overflow-hidden', className)}
        role="log"
        data-testid="conversation"
        data-following={following}
        {...props}
      >
        {children}
      </div>
    </ConversationContext>
  )
}

export function ConversationContent({
  className,
  ...props
}: ComponentProps<'div'>) {
  const { bindScroller, bindContent } = useConversationContext()

  return (
    <div
      ref={bindScroller}
      className="h-full w-full overflow-y-auto overscroll-contain [scroll-behavior:auto]"
    >
      <div
        ref={bindContent}
        className={cn('flex flex-col gap-5 px-4 py-4', className)}
        {...props}
      />
    </div>
  )
}

export function ConversationScrollButton() {
  const { away, scrollToBottom } = useConversationContext()

  if (!away) return null

  return (
    <button
      type="button"
      onClick={scrollToBottom}
      aria-label={t('notebook.assistantPanel.scrollToLatest')}
      data-testid="assistant-scroll-latest"
      className="absolute bottom-3 left-1/2 inline-flex size-8 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-fg shadow-sm hover:bg-surface-hover"
    >
      <Icon name="arrowDown" size={14} />
    </button>
  )
}
