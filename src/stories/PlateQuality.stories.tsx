import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PlateQualityLine } from '#/components/plates/plate-quality'
import { analysePlate, defaultAssayConfig } from '#/lib/plate-assay'
import type { AssayWell } from '#/lib/plate-assay'

const wells: AssayWell[] = []
const readings: Record<string, number> = {}

'ABCDEFGH'.split('').forEach((row, index) => {
  for (const col of [1, 2]) {
    const wellCode = `${row}${col}`
    const concentration = 64 / 2 ** index

    wells.push({
      wellCode,
      role: 'standard',
      sampleLabel: null,
      concentration,
      concentrationUnit: 'ng/mL',
    })
    readings[wellCode] = 0.05 + 2.45 / (1 + (12 / concentration) ** 1.1)
  }
})

for (const [index, wellCode] of ['A3', 'B3', 'C3', 'D3'].entries()) {
  wells.push({ wellCode, role: 'blank', sampleLabel: null })
  readings[wellCode] = 0.05 + index * 0.002
}

const meta = {
  title: 'Plates/Quality',
  component: PlateQualityLine,
  tags: ['autodocs'],
  args: {
    analysis: analysePlate(wells, readings, {
      ...defaultAssayConfig(),
      method: 'quantify',
    }),
  },
} satisfies Meta<typeof PlateQualityLine>

export default meta

type Story = StoryObj<typeof meta>

export const StandardCurveAssay: Story = {}
