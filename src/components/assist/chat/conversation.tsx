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

interface ConversationContextValue {
  /** Whether the "jump to latest" control should show. */
  away: boolean
  scrollToBottom: () => void
  attach: (
    scroller: HTMLDivElement | null,
    content: HTMLDivElement | null,
  ) => void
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

function jump(el: HTMLElement, smooth: boolean) {
  el.scrollTo({
    top: el.scrollHeight,
    behavior:
      smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'smooth'
        : 'instant',
  })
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
  const contentRef = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const intent = useRef(false)
  const [away, setAway] = useState(false)

  const follow = useCallback(() => {
    const scroller = scrollerRef.current

    if (scroller && pinned.current) jump(scroller, false)
  }, [])

  const scrollToBottom = useCallback(() => {
    const scroller = scrollerRef.current
    pinned.current = true
    setAway(false)

    if (scroller) jump(scroller, true)
  }, [])

  const attach = useCallback(
    (scroller: HTMLDivElement | null, content: HTMLDivElement | null) => {
      scrollerRef.current = scroller
      contentRef.current = content
    },
    [],
  )

  // Content or viewport changed size: stay on the end while pinned.
  useEffect(() => {
    const scroller = scrollerRef.current
    const content = contentRef.current

    if (!scroller || !content) return

    const observer = new ResizeObserver(follow)
    observer.observe(content)
    observer.observe(scroller)

    return () => observer.disconnect()
  }, [follow])

  // The person scrolling on purpose is the only thing that lets go.
  useEffect(() => {
    const scroller = scrollerRef.current

    if (!scroller) return

    const release = () => {
      pinned.current = false
    }

    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) release()
    }

    const onKey = (event: KeyboardEvent) => {
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) release()
    }

    const hold = () => {
      intent.current = true
    }

    const letGo = () => {
      intent.current = false
    }

    const onScroll = () => {
      const distance = distanceFromBottom(scroller)

      if (distance <= AT_BOTTOM_PX) {
        pinned.current = true
        setAway(false)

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
  }, [])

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
    () => ({ away, scrollToBottom, attach }),
    [away, scrollToBottom, attach],
  )

  return (
    <ConversationContext value={value}>
      <div
        className={cn('relative min-h-0 flex-1 overflow-hidden', className)}
        role="log"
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
  const { attach } = useConversationContext()
  const scroller = useRef<HTMLDivElement | null>(null)
  const content = useRef<HTMLDivElement | null>(null)

  // Hand the elements up before the parent's effects look for them, and start
  // on the newest message.
  useLayoutEffect(() => {
    attach(scroller.current, content.current)

    if (scroller.current) jump(scroller.current, false)

    return () => attach(null, null)
  }, [attach])

  return (
    <div
      ref={scroller}
      className="h-full w-full overflow-y-auto overscroll-contain [scroll-behavior:auto]"
    >
      <div
        ref={content}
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
