import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import type { GroupNode } from '@sheetbase-labs/sheetbase-shared'

import {
  ListQuickFilters,
  useQuickPills,
} from '#/components/inventory/list-quick-filters'
import { useFilterPopover } from '#/components/inventory/list-filter'
import { choiceFilter } from '#/components/inventory/list-filter-fields'

const FIELDS = [
  choiceFilter('status', 'Status', [
    { value: 'stored', label: 'Stored' },
    { value: 'reserved', label: 'Reserved' },
  ]),
  choiceFilter('owner', 'Owner', [
    { value: 'gp', label: 'Gareth P.' },
    { value: 'ml', label: 'Mei L.' },
  ]),
]

function Example() {
  const [tree, setTree] = useState<GroupNode>()
  const popover = useFilterPopover()

  const filter = { fields: FIELDS, tree, onChange: setTree }

  return (
    <ListQuickFilters
      pills={useQuickPills(filter)}
      filter={filter}
      popover={popover}
    />
  )
}

const meta = {
  title: 'Inventory/ListQuickFilters',
  component: Example,
} satisfies Meta<typeof Example>

export default meta

export const Default: StoryObj<typeof meta> = {}
