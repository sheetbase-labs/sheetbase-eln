import * as React from 'react'

import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Icon } from '#/components/icons'
import {
  Sortable,
  SortableItem,
  SortableItemHandle,
} from '#/components/reui/sortable'

const ITEMS = ['Objective', 'Method', 'Observation', 'Conclusion']

const meta = {
  title: 'UI/ReUI sortable',
  component: Sortable,
  tags: ['autodocs'],

  args: {
    value: [],
    onValueChange: () => {},
    getItemValue: () => '',
    children: null,
  },
  decorators: [
    (Story) => (
      <div className="bg-background p-6 text-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Sortable>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => {
    const List = () => {
      const [items, setItems] = React.useState(ITEMS)

      return (
        <Sortable
          value={items}
          onValueChange={setItems}
          getItemValue={(item: string) => item}
          strategy="vertical"
          className="mx-auto flex max-w-md flex-col gap-1"
        >
          {items.map((item) => (
            <SortableItem
              key={item}
              value={item}
              render={<div />}
              role="group"
              tabIndex={0}
              aria-label={`${item} — a row, not a button`}
              className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SortableItemHandle
                render={<button type="button" />}
                aria-label={`Reorder ${item}`}
                className="rounded p-0.5 text-fg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="move" size={14} />
              </SortableItemHandle>
              <span className="text-body">{item}</span>
            </SortableItem>
          ))}
        </Sortable>
      )
    }

    return <List />
  },
}
