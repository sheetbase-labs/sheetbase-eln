import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Diff, Source } from '#/components/ui/source'

const meta = {
  title: 'UI/Source',
  component: Source,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { kind: 'dataset', children: 'Dataset · DS-0311' },
} satisfies Meta<typeof Source>

export default meta

type Story = StoryObj<typeof meta>

export const Kinds: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <Source kind="dataset">Dataset · DS-0311</Source>
      <Source kind="record">Record · EXP-0142</Source>
      <Source kind="calc">Calculated</Source>
      <Source kind="local">Local override</Source>
    </div>
  ),
}

export const InAHeader: Story = {
  render: () => (
    <table className="num w-[420px] text-body">
      <thead>
        <tr className="bg-surface-muted text-label text-fg-muted">
          <th className="px-3 py-1.5 text-left font-medium">
            <span className="block">Load</span>
            <Source kind="dataset">DS-0311</Source>
          </th>
          <th className="px-3 py-1.5 text-left font-medium">
            <span className="block">Step yield</span>
            <Source kind="calc">Calculated</Source>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="px-3 py-1">142</td>
          <td className="px-3 py-1">75.6 %</td>
        </tr>
      </tbody>
    </table>
  ),
}

export const DiffPair: Story = {
  render: () => (
    <div className="flex flex-col gap-2 text-body">
      <p>
        Titre <Diff before="412" after="418" />
      </p>
      <p>
        Viability <Diff before="96 %" after="97.4 %" />
      </p>
    </div>
  ),
}

export const AddedValue: Story = {
  render: () => (
    <p className="text-body">
      Note <Diff after="Reproduced 18 Oct" />
    </p>
  ),
}
