import * as React from 'react'

import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  NotebookBlockHandle,
  NotebookBlockList,
  NotebookBlockRow,
} from '#/components/notebook/notebook-block-reorder'
import { moveTargetIndex } from '#/components/notebook/block-reorder-targets'

const ROWS = [
  {
    id: 'objective',
    label: 'Objective',
    body: 'Evaluate the stability of concentrated lentiviral vector at 4 °C over 28 days.',
  },
  {
    id: 'method',
    label: 'Method',
    body: 'Samples were held at 4 °C and assayed at days 0, 7, 14 and 28 by gcPCR.',
  },
  {
    id: 'observation',
    label: 'Observation',
    body: 'Recovery fell below the 80 % threshold between day 14 and day 28.',
  },
  {
    id: 'conclusion',
    label: 'Conclusion',
    body: 'A 14-day hold at 4 °C is supported by this study.',
  },
]

function SortableRows({ enabled }: { enabled: boolean }) {
  const [order, setOrder] = React.useState(() => ROWS)

  function move(id: string, targetIndex: number) {
    setOrder((current) => {
      const without = current.filter((row) => row.id !== id)
      const moved = current.find((row) => row.id === id)

      if (!moved) return current
      const at = Math.max(0, Math.min(targetIndex, without.length))
      const next = [...without]
      next.splice(at, 0, moved)

      return next
    })
  }

  return (
    <div className="mx-auto max-w-3xl lg:pl-9">
      <NotebookBlockList ids={order.map((row) => row.id)} onMove={move}>
        {order.map((row) => (
          <NotebookBlockRow
            key={row.id}
            itemId={row.id}
            enabled={enabled}
            handle={enabled ? <NotebookBlockHandle /> : undefined}
            row={{
              className: 'w-full',
              role: enabled ? 'group' : undefined,
              tabIndex: enabled ? 0 : undefined,
              'aria-label': `${row.label} block${enabled ? ' — Alt+Arrow keys move; Ctrl+Arrow keys navigate' : ''}`,
              onKeyDown: (event) => {
                if (!enabled || !event.altKey) return

                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()

                const target = moveTargetIndex(
                  order.map((entry) => entry.id),
                  row.id,
                  event.key === 'ArrowUp' ? 'up' : 'down',
                )

                if (target !== null) move(row.id, target)
              },
            }}
            frame={{ label: row.label, title: row.label }}
          >
            <p className="text-sm leading-6">{row.body}</p>
          </NotebookBlockRow>
        ))}
      </NotebookBlockList>
    </div>
  )
}

const meta = {
  title: 'Notebook/Sortable list',
  component: NotebookBlockList,
  tags: ['autodocs'],

  args: { ids: [], onMove: () => {}, children: null },
  decorators: [
    (Story) => (
      <div className="bg-background p-6 text-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NotebookBlockList>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => <SortableRows enabled />,
}

export const Unavailable: Story = {
  render: () => <SortableRows enabled={false} />,
}
