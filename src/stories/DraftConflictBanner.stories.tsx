import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { DraftConflictBanner } from '#/components/models/draft-conflict-banner'
import type { DraftConflict } from '#/lib/dataset-schema-draft'

const conflict = (theirs: string[], overlap: boolean): DraftConflict => ({
  serverRows: [],
  serverRevision: 3,
  theirs: new Set(theirs),
  mine: new Set(['viability']),
  overlap,
})

const meta = {
  title: 'Models/Draft conflict banner',
  component: DraftConflictBanner,
  decorators: [
    (Story) => (
      <div className="w-[880px] max-w-full">
        <Story />
      </div>
    ),
  ],
  args: { onReload: () => {}, onMerge: () => {}, onKeepMine: () => {} },
} satisfies Meta<typeof DraftConflictBanner>

export default meta

type Story = StoryObj<typeof meta>

export const Overlap: Story = {
  args: { conflict: conflict(['cell_line', 'passage'], true) },
}

export const NoOverlap: Story = {
  args: { conflict: conflict(['viability'], false) },
}

export const Saving: Story = {
  args: { conflict: conflict(['cell_line', 'passage'], true), busy: true },
}
