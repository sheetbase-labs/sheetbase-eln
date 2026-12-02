import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from './conversation'

const HEIGHT = 3000
const VIEW = 800

/** A list whose size and scroll position the test controls, like a browser. */
function renderList() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )

  let top = 0

  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get: () => HEIGHT,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => VIEW,
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = value
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    value: (options: ScrollToOptions) => {
      top = options.top ?? 0
    },
  })

  render(
    <Conversation>
      <ConversationContent data-testid="content">
        <p>first</p>
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>,
  )

  const list = screen.getByTestId('conversation')
  const scroller = list.querySelector<HTMLElement>(':scope > div')

  if (!scroller) throw new Error('The list has no scroller')

  return {
    list,
    scroller,
    scrollTop: () => top,
    setTop: (value: number) => {
      top = value
    },
  }
}

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTop')
})

describe('conversation following', () => {
  it('does not pin again on the echo of its own jump after the person scrolled up', async () => {
    const { list, scroller, scrollTop, setTop } = renderList()

    // New text arrives and the list follows it to the end, queueing a scroll
    // event that has not fired yet.
    await act(async () => {
      screen.getByTestId('content').append(document.createElement('p'))
      await Promise.resolve()
    })
    expect(scrollTop()).toBe(HEIGHT)

    // The person's wheel releases the list before the browser moves it.
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -800 }))
    })
    expect(list.getAttribute('data-following')).toBe('false')

    // The echo of our jump arrives: the list is still at the end.
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(list.getAttribute('data-following')).toBe('false')

    // Then the browser applies the wheel. The list must stay where it was put.
    setTop(HEIGHT - VIEW - 800)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(scrollTop()).toBe(HEIGHT - VIEW - 800)
    expect(list.getAttribute('data-following')).toBe('false')
    expect(screen.queryByTestId('assistant-scroll-latest')).not.toBeNull()
  })

  it('pins again when the person scrolls back to the end', async () => {
    const { list, scroller, setTop } = renderList()

    await act(async () => {
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -800 }))
    })
    setTop(1000)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(list.getAttribute('data-following')).toBe('false')

    await act(async () => {
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: 800 }))
    })
    setTop(HEIGHT - VIEW)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(list.getAttribute('data-following')).toBe('true')
    expect(screen.queryByTestId('assistant-scroll-latest')).toBeNull()
  })

  it('stays where the person is reading when something else moves the list to the end', async () => {
    const { list, scroller, scrollTop, setTop } = renderList()

    setTop(HEIGHT - VIEW)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -800 }))
    })
    setTop(1000)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })

    // The router restores the position it remembered, after the person has
    // been reading for a while.
    vi.spyOn(performance, 'now').mockReturnValue(10_000)
    setTop(HEIGHT - VIEW)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(scrollTop()).toBe(1000)
    expect(list.getAttribute('data-following')).toBe('false')
    expect(screen.queryByTestId('assistant-scroll-latest')).not.toBeNull()
  })

  it('does not pin again on the first frames of a scroll up, which are still near the end', async () => {
    const { list, scroller, scrollTop, setTop } = renderList()

    // The list sits at the end, as it does while following.
    setTop(HEIGHT - VIEW)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })

    await act(async () => {
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -800 }))
    })

    // A smooth wheel scroll moves a few pixels in its first frame...
    setTop(HEIGHT - VIEW - 10)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(list.getAttribute('data-following')).toBe('false')

    // ...and carries on. The list must not be pulled back to the end.
    setTop(HEIGHT - VIEW - 400)
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(scrollTop()).toBe(HEIGHT - VIEW - 400)
    expect(screen.queryByTestId('assistant-scroll-latest')).not.toBeNull()
  })
})
