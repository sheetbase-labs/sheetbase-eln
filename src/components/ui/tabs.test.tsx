/**
 * The tab contract (see the module comment in `tabs.tsx`).
 *
 * One component, two modes, and the announcement each mode owes:
 *
 * - `mode="state"` is a tablist: one tab stop, ArrowLeft/ArrowRight and
 *   ArrowUp/ArrowDown, Home/End, `aria-selected`, and activation that follows
 *   focus.
 * - `mode="url"` is a nav of links: Tab reaches each one, the current tab
 *   carries `aria-current="page"`, and nothing announces itself as a tab that
 *   cannot be arrowed to.
 *
 * `Link` is mocked because the real one needs a router above it; the assertions
 * are on the props and attributes the strip gives it.
 */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { phoneTabsThatFit } from './phone-tabs'
import { Tabs } from './tabs'
import type * as router from '@tanstack/react-router'

afterEach(() => {
  cleanup()
})

/** The props the strip hands each link, recorded for the assertions below. */
interface RecordedLinkProps {
  className?: string
  'aria-current'?: 'page'
  ariaCurrent?: 'page'
  activeOptions?: unknown
  to?: unknown
  search?: unknown
  params?: unknown
}

const lastLinks = vi.hoisted(() => {
  const props: RecordedLinkProps[] = []

  return { props }
})

// oxlint-disable-next-line anti-slop/no-module-mocking -- The real `Link` reads the router's context and matches the generated route tree, neither of which exists in this unit render; the mock records and exposes exactly the props the strip gives each link, which is what these assertions read.
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof router>()

  return {
    ...actual,
    Link: ({
      children,
      className,
      'aria-current': ariaCurrent,
      ...rest
    }: RecordedLinkProps & { children?: React.ReactNode }) => {
      lastLinks.props.push({ ...rest, className, ariaCurrent })

      return (
        <a href="#" className={className} aria-current={ariaCurrent}>
          {children}
        </a>
      )
    },
  }
})

const MODES = [
  { key: 'chart', label: 'Chart builder' },
  { key: 'analyse', label: 'Analyse', count: 2 },
  { key: 'compare', label: 'Compare' },
]

function StateStrip({
  onValueChange = () => {},
  value = 'chart',
}: {
  onValueChange?: (key: string) => void
  value?: string
}) {
  return (
    <Tabs
      mode="state"
      label="Studio mode"
      value={value}
      onValueChange={onValueChange}
      items={MODES}
    />
  )
}

function ControlledStrip() {
  const [value, setValue] = useState('chart')

  return <StateStrip value={value} onValueChange={setValue} />
}

const tabs = () => screen.getAllByRole<HTMLButtonElement>('tab')
const tabIndexes = () => tabs().map((tab) => tab.getAttribute('tabindex'))
const selected = () => tabs().map((tab) => tab.getAttribute('aria-selected'))

describe('Tabs — state mode is a tablist', () => {
  it('keeps one tab stop, moves selection with arrows and wraps at the ends', async () => {
    const user = userEvent.setup()
    render(<ControlledStrip />)

    expect(screen.getByRole('tablist').getAttribute('aria-label')).toBe(
      'Studio mode',
    )
    expect(tabIndexes()).toEqual(['0', '-1', '-1'])
    expect(selected()).toEqual(['true', 'false', 'false'])

    tabs()[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs()[1])
    expect(selected()).toEqual(['false', 'true', 'false'])
    expect(tabIndexes()).toEqual(['-1', '0', '-1'])

    // Ends: End jumps to the last tab, ArrowRight wraps to the first, Home
    // returns.
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(tabs()[2])
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs()[0])
    expect(selected()).toEqual(['true', 'false', 'false'])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(tabs()[0])
  })

  it('renders the count beside the label and none when there is no count', () => {
    render(<StateStrip />)
    expect(tabs()[1].textContent).toBe('Analyse 2')
    expect(tabs()[0].textContent).toBe('Chart builder')
  })

  it('pushes only the first far-end tab to the end, so several sit together', () => {
    render(
      <Tabs
        mode="state"
        label="Plate views"
        value="runs"
        onValueChange={() => {}}
        items={[
          { key: 'runs', label: 'Runs' },
          { key: 'potency', label: 'Potency', end: true },
          { key: 'quality', label: 'Quality', end: true },
        ]}
      />,
    )

    const pushed = tabs().map((tab) => tab.className.includes('md:ml-auto'))

    expect(pushed).toEqual([false, true, false])
  })

  it('hands the new key to the caller, and only when it changes', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    const { rerender } = render(<StateStrip onValueChange={onValueChange} />)
    await user.click(tabs()[1])
    expect(onValueChange).toHaveBeenCalledWith('analyse')

    // The current tab is not re-committed.
    onValueChange.mockClear()
    rerender(<StateStrip onValueChange={onValueChange} value="analyse" />)
    await user.click(tabs()[1])
    expect(onValueChange).not.toHaveBeenCalled()
  })
})

describe('Tabs — url mode is a nav of links', () => {
  const items: Extract<
    React.ComponentProps<typeof Tabs>,
    { mode: 'url' }
  >['items'] = [
    {
      key: 'all',
      label: 'All',
      count: 4,
      link: { to: '/datasets', search: { tab: undefined } },
    },
    {
      key: 'mine',
      label: 'Mine',
      count: 1,
      link: { to: '/datasets', search: { tab: 'mine' } },
    },
    {
      key: 'locked',
      label: 'Locked',
      link: { to: '/datasets', search: { tab: 'locked' } },
    },
  ]

  it('marks the named key current, once, and announces no tabs', () => {
    lastLinks.props.length = 0
    render(<Tabs mode="url" label="Dataset lists" value="mine" items={items} />)

    const nav = screen.getByRole('navigation', { name: 'Dataset lists' })
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      'All 4',
      'Mine 1',
      'Locked',
    ])
    expect(
      links.map((link) => link.getAttribute('aria-current') ?? null),
    ).toEqual([null, 'page', null])
    expect(screen.queryAllByRole('tab')).toEqual([])
    expect(nav.contains(links[0])).toBe(true)

    // A link that also repeats the full URL is the one the router marks
    // active, so the router and the key cannot disagree about which is current.
    expect(lastLinks.props.map((props) => props.activeOptions)).toEqual([
      { exact: true, includeSearch: true },
      { exact: true, includeSearch: true },
      { exact: true, includeSearch: true },
    ])
  })

  it('tucks the tabs past phoneKeep into a More menu, keeping the current one in the row', () => {
    render(
      <Tabs
        mode="url"
        label="Dataset lists"
        value="locked"
        phoneKeep={1}
        items={items}
      />,
    )

    // Every link stays in the page for a wide screen; on a phone the CSS hides
    // the tucked ones, and the current tab is never one of them.
    const hiddenOnPhone = screen
      .getAllByRole('link')
      .filter((link) => link.className.includes('max-md:hidden'))
      .map((link) => link.textContent)

    expect(hiddenOnPhone).toEqual(['Mine 1'])

    expect(screen.getByRole('button', { name: 'More tabs' })).toBeTruthy()
  })

  it('shows no More menu when every tab is kept', () => {
    render(
      <Tabs
        mode="url"
        label="Dataset lists"
        value="all"
        phoneKeep={3}
        items={items}
      />,
    )

    expect(screen.queryByRole('button', { name: 'More tabs' })).toBeNull()
  })

  it('styles the current tab from aria-current, so it beats the resting tokens', () => {
    render(<Tabs mode="url" label="Dataset lists" value="mine" items={items} />)

    // An unprefixed `border-fg` loses to the item's own `border-transparent`
    // (Tailwind orders same-property utilities, not the class attribute), and
    // the strip showed no current tab on the experiment page. The variant
    // always wins, and it follows whichever tab the router or key marks.
    for (const link of screen.getAllByRole('link')) {
      const classes = link.className.split(/\s+/)
      expect(classes).toContain('aria-[current=page]:border-fg')
      expect(classes).toContain('aria-[current=page]:text-fg')
      expect(classes).not.toContain('border-fg')
    }
  })

  it('leaves the current tab to the router when the caller names no key', () => {
    lastLinks.props.length = 0
    render(
      <Tabs
        mode="url"
        label="Model sections"
        items={[
          {
            label: 'Fields',
            link: {
              to: '/models/$modelId/fields',
              params: { modelId: 'm-1' },
            },
          },
          {
            label: 'Versions',
            link: {
              to: '/models/$modelId/versions',
              params: { modelId: 'm-1' },
            },
          },
        ]}
      />,
    )
    expect(screen.queryAllByRole('tab')).toEqual([])
    // No key: the strip does not claim a current tab, and a search parameter
    // (a filter, say) must not unhighlight the section you are standing in.
    expect(
      screen
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-current') ?? null),
    ).toEqual([null, null])
    expect(lastLinks.props.map((props) => props.activeOptions)).toEqual([
      { exact: false, includeSearch: false },
      { exact: false, includeSearch: false },
    ])
  })
})

describe('phoneTabsThatFit — a list header keeps its views on one phone row', () => {
  it('keeps every tab when they all fit', () => {
    expect(
      phoneTabsThatFit(
        [
          { label: 'All', count: 3 },
          { label: 'Active', count: 3 },
        ],
        345,
      ),
    ).toBeUndefined()
  })

  it('keeps as many as fit beside More', () => {
    const items = [
      { label: 'In stock', count: 34 },
      { label: 'Expiring soon', count: 2 },
      { label: 'Quarantine', count: 2 },
      { label: 'Expired', count: 2 },
      { label: 'Archived', count: 0 },
    ]

    expect(phoneTabsThatFit(items, 345)).toBe(2)
  })

  it('always keeps the first tab', () => {
    expect(
      phoneTabsThatFit(
        [{ label: 'A very long first view name indeed' }, { label: 'Other' }],
        200,
      ),
    ).toBe(1)
  })
})
