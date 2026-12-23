import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  frozenFitDefinition,
  frozenFitEvidence,
} from '#/components/review/frozen-fit-fixture'
import { FrozenSheetAnalysis } from '#/components/review/frozen-sheet-analysis'

const meta = {
  title: 'Review/Frozen sheet analysis',
  component: FrozenSheetAnalysis,
  args: { settings: frozenFitDefinition, evidence: frozenFitEvidence },
} satisfies Meta<typeof FrozenSheetAnalysis>

export default meta

type Story = StoryObj<typeof meta>

export const MichaelisMentenFit: Story = {}
