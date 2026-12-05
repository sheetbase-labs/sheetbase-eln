import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { LocationPath } from '#/components/ui/location-path'

const meta = {
  title: 'UI/LocationPath',
  component: LocationPath,
  tags: ['autodocs'],
} satisfies Meta<typeof LocationPath>

export default meta

type Story = StoryObj<typeof meta>

const FULL =
  'Cambridge site / Cold room 1 / Freezer FZ-80-01 / Shelf 2 / Rack 3 / BX-LVV-07 / A2'

export const LongPath: Story = { args: { path: FULL } }

export const ShortLocation: Story = { args: { path: '-80 °C' } }

export const TwoPlaces: Story = { args: { path: FULL, keep: 2 } }

export const InATableRow: Story = {
  args: { path: FULL },
  render: (args) => (
    <table className="text-body">
      <tbody>
        <tr>
          <td className="pr-6 font-mono">SMP-2025-0021</td>
          <td className="pr-6">LVV-CAR-T stability pull</td>
          <td className="pr-6">
            <LocationPath {...args} />
          </td>
          <td>Stored</td>
        </tr>
      </tbody>
    </table>
  ),
}
