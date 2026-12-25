import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  GroupNode,
  SheetbaseField,
} from '@sheetbase-labs/sheetbase-shared'

import { pillRule } from '#/lib/quick-filter'
import { choiceFilter } from './list-filter-fields'
import { ListQuickFilters, useQuickPills } from './list-quick-filters'

afterEach(cleanup)

const option = (value: string) => ({ value, label: `${value} label` })

function List({
  fields,
  onTree,
  onMore = () => {},
}: {
  fields: readonly SheetbaseField[]
  onTree?: (tree: GroupNode | undefined) => void
  onMore?: (open: boolean) => void
}) {
  const [tree, setTree] = useState<GroupNode>()

  const filter = {
    fields,
    tree,
    onChange: (next: GroupNode | undefined) => {
      setTree(next)
      onTree?.(next)
    },
  }

  return (
    <ListQuickFilters
      pills={useQuickPills(filter)}
      filter={filter}
      popover={{
        open: false,
        focusId: undefined,
        setOpen: onMore,
        edit: () => {},
      }}
    />
  )
}

function show(ui: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  )
}

describe('ListQuickFilters', () => {
  it('sets and clears a rule', async () => {
    const onTree = vi.fn()
    const fields = [choiceFilter('status', 'Status', ['a', 'b'].map(option))]

    show(<List fields={fields} onTree={onTree} />)
    await userEvent.click(screen.getByRole('button', { name: 'Status' }))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'b label' }),
    )
    expect(pillRule(onTree.mock.lastCall?.[0], 'status')?.value).toBe('b')

    await userEvent.click(
      await screen.findByRole('button', { name: 'Status: b label' }),
    )
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Any' }))
    expect(onTree).toHaveBeenLastCalledWith(undefined)
  })

  it("never offers one list's choices on another", async () => {
    show(
      <>
        <List
          fields={[choiceFilter('status', 'One', ['a', 'b'].map(option))]}
        />
        <List
          fields={[choiceFilter('status', 'Two', ['c', 'd'].map(option))]}
        />
      </>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Two' }))
    expect(
      await screen.findByRole('menuitem', { name: 'c label' }),
    ).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'a label' })).toBeNull()
  })

  it('leaves out a field with a single choice', async () => {
    show(<List fields={[choiceFilter('status', 'Status', [option('a')])]} />)
    await vi.waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Status' })).toBeNull(),
    )
  })

  it('sends a long list of choices on to Filter', async () => {
    const onMore = vi.fn()
    const many = Array.from({ length: 25 }, (_, i) => option(`p${i}`))

    show(
      <List
        fields={[choiceFilter('project', 'Project', many)]}
        onMore={onMore}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Project' }))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'More in Filter…' }),
    )
    expect(onMore).toHaveBeenCalledWith(true)
  })
})
