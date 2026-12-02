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

/** Within this many pixels of the end counts as "at the bottom". */
const AT_BOTTOM_PX = 24

/** A scroll down this soon after the person asked to go down is theirs. */
const DOWN_INTENT_MS = 1500

interface ConversationContextValue {
  /** Whether the "jump to latest" control should show. */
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

/**
 * Scroll to the end. Returns whether the list actually moved: a move queues a
 * scroll event that the list itself caused, which must not be mistaken for the
 * person's.
 */
function jump(el: HTMLElement) {
  const before = el.scrollTop
  el.scrollTo({ top: el.scrollHeight, behavior: 'instant' })

  return el.scrollTop !== before
}

/**
 * The scrolling message list. It stays on the newest text while an answer
 * streams and while cards and plan steps grow, stops following only when the
 * person scrolls away on purpose (wheel, touch, keys or the scrollbar), and
 * offers a way back down.
 *
 * Following is a plain flag, not a guess from scroll positions: the content
 * growing, shrinking or being clamped by the browser never un-pins it, so a
 * card that animates open cannot leave the list stranded above the end.
 *
 * `pinKey` re-pins whenever it changes (pass the number of questions asked, so
 * sending a question brings the list back to the end).
 */
export function Conversation({
  className,
  children,
  pinKey,
  ...props
}: ComponentProps<'div'> & { pinKey?: unknown }) {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  // The elements are state so that a list that is rebuilt (a boundary
  // remounting it) is picked up again, listeners and all.
  const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null)
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const intent = useRef(false)
  // Our own jump to the end has queued a scroll event that has not fired yet.
  const echo = useRef(false)
  // Where the list was at the last scroll event, to tell which way it moved.
  const lastTop = useRef(0)
  // When the person last asked to go down (wheel, key, finger or scrollbar).
  const downAt = useRef(Number.NEGATIVE_INFINITY)
  const [away, setAway] = useState(false)
  // Whether the list is following the newest message (for tests and styling).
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

  // Content or viewport changed size: stay on the end while pinned.
  useEffect(() => {
    if (!scrollerEl || !contentEl) return

    const observer = new ResizeObserver(follow)
    observer.observe(contentEl)
    observer.observe(scrollerEl)
    // Text and cards arriving can change the list without a resize event
    // reaching us first; follow those too.
    const mutations = new MutationObserver(follow)
    mutations.observe(contentEl, {
      childList: true,
      subtree: true,
      characterData: true,
    })
    // Start on the newest message.
    follow()

    return () => {
      observer.disconnect()
      mutations.disconnect()
    }
  }, [follow, scrollerEl, contentEl])

  // The person scrolling on purpose is the only thing that lets go.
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

      // The event of our own jump to the end can arrive after the person has
      // already started scrolling up (their wheel released the list, but the
      // browser has not moved it yet). It says the list is at the end, which
      // is no longer where they are headed, so it must not pin the list again.
      if (ownJump && !pinned.current && distance <= AT_BOTTOM_PX) return

      // The first frames of a wheel scroll up are still within a few pixels of
      // the end. The person is leaving it, so that is not "back at the end".
      if (movedUp && !pinned.current && distance <= AT_BOTTOM_PX) return

      // Something else put the list at the end while the person was reading
      // above it: the router putting back a position it remembered after the
      // page reloaded its data, say. Only the person going down brings the list
      // back to the end, so put it where they left it.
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

      // Something other than the person moved the list off the end (the
      // browser keeping a position as content above changes): go back.
      if (pinned.current && !intent.current) {
        if (jump(scroller)) echo.current = true

        return
      }

      // Moving while a finger or the scrollbar is held is the person's doing.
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

  // Asking something brings the list back to the end.
  const lastPinKey = useRef(pinKey)
  useLayoutEffect(() => {
    if (lastPinKey.current === pinKey) return
    lastPinKey.current = pinKey
    // The jump fires a scroll event, which clears the way-back button.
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
