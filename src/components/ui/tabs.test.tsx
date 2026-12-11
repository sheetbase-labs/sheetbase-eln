import { cleanup, render, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { phoneTabsThatFit } from './phone-tabs'
import { Tabs } from './tabs'

async function renderTabs(ui: React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  return render(<RouterProvider router={router} />)
}

afterEach(() => {
  cleanup()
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
    await renderTabs(<ControlledStrip />)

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

    await user.keyboard('{End}')
    expect(document.activeElement).toBe(tabs()[2])
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs()[0])
    expect(selected()).toEqual(['true', 'false', 'false'])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(tabs()[0])
  })

  it('renders the count beside the label and none when there is no count', async () => {
    await renderTabs(<StateStrip />)
    expect(tabs()[1].textContent).toBe('Analyse 2')
    expect(tabs()[0].textContent).toBe('Chart builder')
  })

  it('pushes only the first far-end tab to the end, so several sit together', async () => {
    await renderTabs(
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

    const { rerender } = await renderTabs(
      <StateStrip onValueChange={onValueChange} />,
    )

    await user.click(tabs()[1])
    expect(onValueChange).toHaveBeenCalledWith('analyse')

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

  it('marks the named key current, once, and announces no tabs', async () => {
    await renderTabs(
      <Tabs mode="url" label="Dataset lists" value="mine" items={items} />,
    )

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
  })

  it('tucks the tabs past phoneKeep into a More menu, keeping the current one in the row', async () => {
    await renderTabs(
      <Tabs
        mode="url"
        label="Dataset lists"
        value="locked"
        phoneKeep={1}
        items={items}
      />,
    )

    const hiddenOnPhone = screen
      .getAllByRole('link')
      .filter((link) => link.className.includes('max-md:hidden'))
      .map((link) => link.textContent)

    expect(hiddenOnPhone).toEqual(['Mine 1'])

    expect(screen.getByRole('button', { name: 'More tabs' })).toBeTruthy()
  })

  it('shows no More menu when every tab is kept', async () => {
    await renderTabs(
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

  it('styles the current tab from aria-current, so it beats the resting tokens', async () => {
    await renderTabs(
      <Tabs mode="url" label="Dataset lists" value="mine" items={items} />,
    )

    for (const link of screen.getAllByRole('link')) {
      const classes = link.className.split(/\s+/)
      expect(classes).toContain('aria-[current=page]:border-fg')
      expect(classes).toContain('aria-[current=page]:text-fg')
      expect(classes).not.toContain('border-fg')
    }
  })

  it('leaves the current tab to the router when the caller names no key', async () => {
    await renderTabs(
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

    expect(
      screen
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-current') ?? null),
    ).toEqual([null, null])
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

  it('reserves room for the open tab, so it is never pushed out of the row', () => {
    const items = [
      { label: 'Notebook' },
      { label: 'Summary' },
      { label: 'Samples', count: 12 },
      { label: 'Data', count: 6 },
      { label: 'Review' },
      { label: 'History' },
    ]

    const keep = phoneTabsThatFit(items, 345, 5)

    expect(keep).toBeDefined()
    // First tabs plus History plus More fit in 345px.
    const width = (n: number) => n * 7.6 + 22
    const kept = (keep ?? 0) - 1
    expect(
      items.slice(0, kept).reduce((sum, i) => sum + width(i.label.length), 0) +
        width('History'.length) +
        72,
    ).toBeLessThanOrEqual(345 + 20)
  })
})
