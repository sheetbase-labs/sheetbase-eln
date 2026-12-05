import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableStateRow,
} from '#/components/ui/table'

const meta = {
  title: 'UI/Table',
  component: Table,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Table>

export default meta

type Story = StoryObj<typeof meta>

const ROWS = [
  [
    'PL-0007',
    'Extraction and clarification',
    'Virus recovery v4',
    '12',
    'Valid',
  ],
  ['PL-0008', 'Purification train', 'Chromatography v2', '9', 'Valid'],
  [
    'PL-0009',
    'Formulation and fill',
    'Buffer exchange v1',
    '6',
    'Needs review',
  ],
]

const Body = ({ rows = ROWS }: { rows?: string[][] }) => (
  <>
    <TableHeader>
      <TableRow>
        <TableHead>Pipeline</TableHead>
        <TableHead>Step</TableHead>
        <TableHead>Model</TableHead>
        <TableHead align="right">Runs</TableHead>
        <TableHead>Validation</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {rows.map((row) => (
        <TableRow key={row[0]}>
          <TableCell className="font-mono text-label">{row[0]}</TableCell>
          <TableCell>{row[1]}</TableCell>
          <TableCell>{row[2]}</TableCell>
          <TableCell align="right">{row[3]}</TableCell>
          <TableCell>{row[4]}</TableCell>
        </TableRow>
      ))}
    </TableBody>
  </>
)

export const Default: Story = {
  render: () => (
    <TableBox className="w-[720px]">
      <Table caption="Pipelines">
        <Body />
      </Table>
    </TableBox>
  ),
}

export const WithSelectedRow: Story = {
  render: () => (
    <TableBox className="w-[720px]">
      <Table caption="Pipelines">
        <TableHeader>
          <TableRow>
            <TableHead>Pipeline</TableHead>
            <TableHead>Step</TableHead>
            <TableHead>Model</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow selected>
            <TableCell className="font-mono text-label">PL-0007</TableCell>
            <TableCell>Extraction and clarification</TableCell>
            <TableCell>Virus recovery v4</TableCell>
          </TableRow>
          <TableRow>
            <TableCell className="font-mono text-label">PL-0008</TableCell>
            <TableCell>Purification train</TableCell>
            <TableCell>Chromatography v2</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableBox>
  ),
}

export const Loading: Story = {
  render: () => (
    <TableBox className="w-[720px]">
      <Table caption="Pipelines">
        <TableHeader>
          <TableRow>
            <TableHead>Pipeline</TableHead>
            <TableHead>Step</TableHead>
            <TableHead>Model</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody loading colSpan={3} />
      </Table>
    </TableBox>
  ),
}

export const Empty: Story = {
  render: () => (
    <TableBox className="w-[720px]">
      <Table caption="Pipelines">
        <TableHeader>
          <TableRow>
            <TableHead>Pipeline</TableHead>
            <TableHead>Step</TableHead>
            <TableHead>Model</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody colSpan={3} empty="No pipelines in this project yet." />
      </Table>
    </TableBox>
  ),
}

export const StateRowAlone: Story = {
  render: () => (
    <TableBox className="w-[720px]">
      <Table caption="Pipelines">
        <TableBody>
          <TableStateRow colSpan={3}>
            The validation service did not respond.
          </TableStateRow>
        </TableBody>
      </Table>
    </TableBox>
  ),
}
