import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { KindBadge } from '#/components/review/revision-diff-review'
import { Badge } from '#/components/ui/badge'

const meta = {
  title: 'Review/Kind badge',
  component: KindBadge,
  tags: ['autodocs'],
  args: { kind: 'modified' },
} satisfies Meta<typeof KindBadge>

export default meta

type Story = StoryObj<typeof meta>

export const Modified: Story = {}

export const AllKinds: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <KindBadge kind="added" />
      <KindBadge kind="removed" />
      <KindBadge kind="modified" />
      <KindBadge kind="moved" />
      <Badge variant="kind">unchanged</Badge>
    </div>
  ),
}
