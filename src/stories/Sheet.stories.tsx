import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from '#/components/ui/sheet'

const meta = {
  title: 'UI/Sheet',
  component: Sheet,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Sheet>

export default meta

type Story = StoryObj<typeof meta>

const Rows = ({ count = 4 }: { count?: number }) => (
  <dl className="num grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 p-4 text-body">
    {(
      [
        ['Status', 'In progress'],
        ['Material', 'Lentiviral vector'],
        ['Volume', '1.5 mL'],
        ['Owner', 'Gareth P.'],
        ['Created', '14 Oct 2026'],
      ] as const
    )
      .slice(0, count)
      .map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-fg-muted">{term}</dt>
          <dd className="m-0">{value}</dd>
        </div>
      ))}
  </dl>
)

export const Default: Story = {
  render: () => (
    <Sheet defaultOpen>
      <SheetTrigger render={<Button />}>Open inspector</SheetTrigger>
      <SheetContent title="Properties">
        <Rows />
      </SheetContent>
    </Sheet>
  ),
}

export const NavigationDrawer: Story = {
  render: () => (
    <Sheet defaultOpen>
      <SheetTrigger render={<Button icon="panelLeft" />} />
      <SheetContent side="left" title="Project">
        <nav aria-label="Project" className="flex flex-col gap-px p-2">
          {['Overview', 'Notebook', 'Experiments', 'Datasets', 'Samples'].map(
            (item, index) => (
              <button
                key={item}
                type="button"
                aria-current={index === 1 ? 'page' : undefined}
                className="h-7 cursor-pointer rounded-md border-0 bg-transparent px-2 text-left text-body text-fg aria-[current=page]:bg-selection aria-[current=page]:font-medium"
              >
                {item}
              </button>
            ),
          )}
        </nav>
      </SheetContent>
    </Sheet>
  ),
}

export const WithCloseControl: Story = {
  render: () => (
    <Sheet defaultOpen>
      <SheetTrigger render={<Button />}>Open</SheetTrigger>
      <SheetContent side="right" title="Run 148">
        <Rows count={3} />
        <div className="border-t border-border-subtle p-4">
          <SheetClose render={<Button variant="primary" />}>Done</SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  ),
}
